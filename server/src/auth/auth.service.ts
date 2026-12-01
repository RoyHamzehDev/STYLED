import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { LoginDto, RegisterDto, UpdateProfileDto } from "@styled/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { env } from "../config/env.js";
import { GoogleTokenVerifier, type GoogleIdentity } from "./google-token-verifier.js";

// Every user query selects these fields only, so passwordHash never leaves the server.
// googleId is selected only to compute `googleLinked` (see toPublicUser).
const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  preferredStyles: true,
  favoriteColors: true,
  avatarUrl: true,
  googleId: true,
  createdAt: true,
} as const;

type SelectedUser = Prisma.UserGetPayload<{ select: typeof publicUserSelect }>;

/**
 * The user as the API returns it: googleId is replaced by a boolean (the client only needs
 * to know the account is linked, e.g. for "Signed in with Google" on the profile).
 */
function toPublicUser({ googleId, ...user }: SelectedUser) {
  return { ...user, googleLinked: googleId !== null };
}

export const GOOGLE_ONLY_ACCOUNT = "This account uses Google sign-in";

// The service holds the business logic; it throws Nest exceptions and the global filter turns them into JSON
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly google: GoogleTokenVerifier,
  ) {}

  /**
   * @param dto - name, email, password
   * @returns the new user
   * @throws ConflictException when the email is taken (also by a Google account)
   */
  async register({ name, email, password }: RegisterDto) {
    // 1. Make sure the email isn't taken
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException("Email is already registered");
    }

    // 2. Hash the password and save the user
    const passwordHash = await bcrypt.hash(password, 10);

    const user = await this.prisma.user.create({
      data: { name, email, passwordHash },
      select: publicUserSelect,
    });
    return toPublicUser(user);
  }

  /**
   * Email + password login.
   *
   * @param dto - email, password
   * @returns our JWT and the user
   * @throws UnauthorizedException "Invalid email or password", or "This account uses Google sign-in"
   *   for an account created with Google that has no password
   */
  async login({ email, password }: LoginDto) {
    // 1. Find the user and check the password
    const user = await this.prisma.user.findUnique({ where: { email }, select: { ...publicUserSelect, passwordHash: true } });

    // A Google-only account has no password to compare. Say so (and nothing more), so the
    // person knows to use the Google button instead of resetting a password they never had.
    if (user && user.passwordHash === null) {
      throw new UnauthorizedException(GOOGLE_ONLY_ACCOUNT);
    }

    const passwordMatches = user?.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!user || !passwordMatches) {
      throw new UnauthorizedException("Invalid email or password");
    }

    // 2. Return our token and the user (without the hash)
    const { passwordHash: _passwordHash, ...safeUser } = user;
    return this.session(safeUser);
  }

  /**
   * "Sign in with Google": verify Google's ID token, find or create the user, and log them in
   * with OUR OWN JWT (the same { token, user } as /login, so guards, GraphQL and AI don't change).
   * 1. A user with this googleId exists → log in.
   * 2. Else a user with this email exists → link the Google account to it, then log in. Only when
   *    Google is the authority for the address (see GoogleIdentity.emailIsGoogleOwned); otherwise
   *    a Google account created with someone else's address could take over their account.
   * 3. Else → create the user (no password), then log in.
   *
   * @param credential - the ID token from Google Identity Services
   * @returns our JWT and the user
   * @throws UnauthorizedException for a token that fails verification or an unverified email
   * @throws ConflictException when the email belongs to an account that can't be linked safely
   */
  async googleLogin(credential: string) {
    const google = await this.google.verify(credential);
    try {
      return this.session(await this.findOrCreateGoogleUser(google));
    } catch (error) {
      // Two sign-ins for the same new account at the same moment: the second create hits the
      // unique googleId/email index. The first one created the user, so just look again.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return this.session(await this.findOrCreateGoogleUser(google));
      }
      throw error;
    }
  }

  private async findOrCreateGoogleUser(google: GoogleIdentity): Promise<SelectedUser> {
    // 1. Already linked: log in (and keep the profile picture current)
    const linked = await this.prisma.user.findUnique({ where: { googleId: google.googleId }, select: publicUserSelect });
    if (linked) {
      if (google.avatarUrl && linked.avatarUrl !== google.avatarUrl) {
        return this.prisma.user.update({ where: { id: linked.id }, data: { avatarUrl: google.avatarUrl }, select: publicUserSelect });
      }
      return linked;
    }

    // 2. Same email, not linked yet
    const byEmail = await this.prisma.user.findUnique({ where: { email: google.email }, select: publicUserSelect });
    if (byEmail) {
      if (byEmail.googleId !== null) {
        throw new ConflictException("This email is already linked to a different Google account");
      }
      if (!google.emailIsGoogleOwned) {
        throw new ConflictException(
          "An account with this email already exists. Log in with your password to use it.",
        );
      }
      return this.prisma.user.update({
        where: { id: byEmail.id },
        // Keep an avatar the user already has
        data: { googleId: google.googleId, avatarUrl: byEmail.avatarUrl ?? google.avatarUrl },
        select: publicUserSelect,
      });
    }

    // 3. New user, without a password (the database CHECK requires a password or a googleId)
    return this.prisma.user.create({
      data: { name: google.name, email: google.email, googleId: google.googleId, avatarUrl: google.avatarUrl },
      select: publicUserSelect,
    });
  }

  /** Our own JWT (7 days), the same for password and Google logins */
  private session(user: SelectedUser) {
    const token = jwt.sign({ sub: String(user.id) }, env.JWT_SECRET, { expiresIn: "7d" });
    return { token, user: toPublicUser(user) };
  }

  /**
   * @param userId - the logged-in user
   * @returns the user
   * @throws NotFoundException when the user no longer exists
   */
  async getProfile(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: publicUserSelect,
    });

    if (!user) {
      throw new NotFoundException("User not found");
    }

    return toPublicUser(user);
  }

  /**
   * @param userId - the logged-in user
   * @param dto - the fields to change
   * @returns the updated user
   */
  async updateProfile(userId: number, { name, preferredStyles, favoriteColors }: UpdateProfileDto) {
    // Only include the fields that were actually sent
    const data: Prisma.UserUpdateInput = {};
    if (name !== undefined) data.name = name;
    if (preferredStyles !== undefined) data.preferredStyles = preferredStyles;
    if (favoriteColors !== undefined) data.favoriteColors = favoriteColors;

    const user = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: publicUserSelect,
    });
    return toPublicUser(user);
  }
}
