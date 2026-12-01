import {
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  type CanActivate,
} from "@nestjs/common";
import { OAuth2Client } from "google-auth-library";
import { env } from "../config/env.js";

export const GOOGLE_NOT_CONFIGURED = "Google sign-in is not configured";
export const INVALID_GOOGLE_CREDENTIAL = "Google sign-in failed. Please try again.";
export const GOOGLE_EMAIL_NOT_VERIFIED = "Your Google account's email address is not verified";

/** What we keep from a verified Google ID token */
export type GoogleIdentity = {
  /** `sub`: the Google account's permanent id. Google says to identify users by this, never by email */
  googleId: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  /**
   * Google is the authority for this address: a @gmail.com address, or a Google Workspace
   * account (`hd` claim). For other addresses (e.g. a Google account created with an outlook.com
   * email) Google's guide says email_verified alone does not prove the person owns the inbox.
   */
  emailIsGoogleOwned: boolean;
};

/**
 * Verifies "Sign in with Google" ID tokens with google-auth-library.
 * verifyIdToken checks:
 * - the signature, with Google's public keys (downloaded and cached by the library)
 * - `iat` / `exp`: the token is not expired (5 minutes of clock skew allowed)
 * - `iss`: accounts.google.com or https://accounts.google.com
 * - `aud`: OUR client ID, so a token Google issued to another website is rejected
 * We then require `email_verified`.
 */
@Injectable()
export class GoogleTokenVerifier {
  // No client secret: verifying an ID token only needs Google's public keys and our client ID
  readonly client = new OAuth2Client();

  /** @returns true when GOOGLE_CLIENT_ID is set */
  isConfigured(): boolean {
    return Boolean(env.GOOGLE_CLIENT_ID);
  }

  /**
   * @param credential - the ID token the browser received from Google Identity Services
   * @returns the verified identity
   * @throws UnauthorizedException for an invalid, expired, tampered or foreign token, or an unverified email
   * @throws ServiceUnavailableException when Google's keys can't be downloaded
   */
  async verify(credential: string): Promise<GoogleIdentity> {
    // Never verify without an audience: google-auth-library SKIPS the aud check when it is
    // undefined, which would accept tokens Google issued to any other website
    const audience = env.GOOGLE_CLIENT_ID;
    if (!audience) throw new ServiceUnavailableException(GOOGLE_NOT_CONFIGURED);

    let payload;
    try {
      const ticket = await this.client.verifyIdToken({ idToken: credential, audience });
      payload = ticket.getPayload();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.startsWith("Failed to retrieve verification certificates")) {
        console.error("[google] could not download Google's public keys:", message);
        throw new ServiceUnavailableException("Google sign-in is not available right now");
      }
      // The library's messages often end with the token or its payload: log only the reason
      console.warn("[google] credential rejected:", message.split(":")[0]);
      throw new UnauthorizedException(INVALID_GOOGLE_CREDENTIAL);
    }

    if (!payload?.sub || !payload.email) throw new UnauthorizedException(INVALID_GOOGLE_CREDENTIAL);
    if (payload.email_verified !== true) throw new UnauthorizedException(GOOGLE_EMAIL_NOT_VERIFIED);

    const email = payload.email.toLowerCase();
    return {
      googleId: payload.sub,
      email,
      // Same limits as RegisterSchema's name (1 to 50 characters)
      name: (payload.name?.trim() || email.split("@")[0]!).slice(0, 50),
      avatarUrl: payload.picture ?? null,
      emailIsGoogleOwned: email.endsWith("@gmail.com") || Boolean(payload.hd),
    };
  }
}

/** 503 "Google sign-in is not configured" when GOOGLE_CLIENT_ID is missing (runs before validation) */
@Injectable()
export class GoogleConfiguredGuard implements CanActivate {
  constructor(private readonly google: GoogleTokenVerifier) {}

  /**
   * @returns true when Google sign-in is configured
   * @throws ServiceUnavailableException otherwise
   */
  canActivate(): boolean {
    if (!this.google.isConfigured()) throw new ServiceUnavailableException(GOOGLE_NOT_CONFIGURED);
    return true;
  }
}
