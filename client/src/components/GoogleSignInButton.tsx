import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, Info, LoaderCircle, RotateCw } from "lucide-react";
import { getErrorMessage, getErrorStatus } from "../api/errors";
import { useGoogleLoginMutation } from "../api/authApi";
import { loadGoogleIdentity, type GoogleCredentialResponse } from "../utils/googleIdentity";

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
const MAX_WIDTH = 400; // Google's button is 400 px wide at most
// How long after the user comes back to the page we wait for Google's answer before saying
// the popup was closed (the answer normally arrives before or right after the popup closes)
const POPUP_CLOSED_DELAY_MS = 1500;

type Status = "loading" | "ready" | "failed";

/**
 * 503 (not configured, or Google's keys unreachable) gets our own wording; for everything else
 * the server's message is already written for users: 401 invalid/expired token or unverified
 * email, 409 an account that can't be linked, 0 offline.
 */
function googleErrorMessage(error: unknown): string {
  if (getErrorStatus(error) === 503) return "Google sign-in isn't available right now. Please use your email and password.";
  return getErrorMessage(error);
}

/**
 * The official "Sign in with Google" button (rendered by Google, inside our layout).
 * 1. Google's script is loaded, then initialize() registers our callback.
 * 2. The user picks an account in Google's popup; Google calls the callback with an ID token.
 * 3. We send it to POST /api/auth/google (RTK Query). The server verifies it and answers with
 *    OUR token, stored by authSlice like a password login; GuestRoute then redirects.
 * Without VITE_GOOGLE_CLIENT_ID nothing is shown.
 *
 * @param context - "signin" on the login page, "signup" on the register page (only changes the wording)
 */
export function GoogleSignInButton({ context }: { context: "signin" | "signup" }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [attempt, setAttempt] = useState(0); // bumping it re-runs the loading effect ("Try again")
  const [popupClosed, setPopupClosed] = useState(false);
  const [googleLogin, result] = useGoogleLoginMutation();

  const resetResult = result.reset;
  // true between a click on Google's button and Google's answer (see onWindowFocus)
  const waitingForGoogle = useRef(false);

  useEffect(() => {
    if (!CLIENT_ID) return;
    let cancelled = false;
    loadGoogleIdentity()
      .then((googleId) => {
        const container = containerRef.current;
        if (cancelled || !container) return;
        googleId.initialize({
          client_id: CLIENT_ID,
          // Google calls this with the ID token once the user has chosen an account
          callback: (response: GoogleCredentialResponse) => {
            waitingForGoogle.current = false;
            setPopupClosed(false);
            void googleLogin({ credential: response.credential });
          },
          context,
          ux_mode: "popup",
          itp_support: true, // Safari/Firefox (Intelligent Tracking Prevention) get a compatible flow
        });
        container.replaceChildren(); // React StrictMode runs effects twice: never render two buttons
        googleId.renderButton(container, {
          type: "standard",
          theme: "outline",
          size: "large",
          text: context === "signup" ? "signup_with" : "signin_with",
          shape: "rectangular",
          logo_alignment: "center",
          width: Math.min(MAX_WIDTH, container.offsetWidth || MAX_WIDTH),
          locale: "en",
          click_listener: () => {
            waitingForGoogle.current = true;
            setPopupClosed(false);
            resetResult();
          },
        });
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("failed");
      });
    return () => {
      cancelled = true;
    };
    // googleLogin and resetResult are stable (RTK Query); `attempt` re-runs this after a failed download
  }, [context, attempt, googleLogin, resetResult]);

  // "Popup closed": GIS has no callback for it. When the window gets focus back after a click
  // and no credential arrived shortly after, the user closed Google's popup without choosing.
  const onWindowFocus = useCallback(() => {
    if (!waitingForGoogle.current) return;
    window.setTimeout(() => {
      if (waitingForGoogle.current) {
        waitingForGoogle.current = false;
        setPopupClosed(true);
      }
    }, POPUP_CLOSED_DELAY_MS);
  }, []);
  useEffect(() => {
    window.addEventListener("focus", onWindowFocus);
    return () => window.removeEventListener("focus", onWindowFocus);
  }, [onWindowFocus]);

  if (!CLIENT_ID) return null;

  return (
    <div>
      {/* Google draws its button inside this div. min-h keeps the layout still while it loads. */}
      <div className="relative flex min-h-11 justify-center">
        <div ref={containerRef} className="w-full max-w-[400px]" />
        {status === "loading" && (
          <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-ink-muted">
            <LoaderCircle className="size-4 animate-spin" strokeWidth={2} aria-hidden="true" />
            Loading Google sign-in...
          </p>
        )}
        {result.isLoading && (
          <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 rounded-control bg-background/90 text-sm font-medium text-ink">
            <LoaderCircle className="size-4 animate-spin text-accent-strong" strokeWidth={2} aria-hidden="true" />
            Signing you in...
          </p>
        )}
      </div>

      {status === "failed" && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-control bg-danger-soft px-3 py-2.5 text-sm text-danger">
          <span className="flex items-center gap-1.5">
            <CircleAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            Couldn't load Google sign-in. Check your connection or ad blocker.
          </span>
          <button
            type="button"
            onClick={() => {
              setStatus("loading");
              setAttempt((n) => n + 1);
            }}
            className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-control px-3 font-medium underline-offset-4 hover:underline"
          >
            <RotateCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
            Try again
          </button>
        </div>
      )}

      {result.error && (
        <p role="alert" className="mt-3 flex items-start gap-1.5 text-sm text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {googleErrorMessage(result.error)}
        </p>
      )}
      {popupClosed && !result.error && (
        <p role="status" className="mt-3 flex items-start gap-1.5 text-sm text-ink-muted">
          <Info className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          The Google window was closed before you chose an account. You can try again.
        </p>
      )}
    </div>
  );
}

/** "or" between the Google button and the email form */
export function AuthDivider() {
  if (!CLIENT_ID) return null;
  return (
    <div className="my-6 flex items-center gap-3 text-xs font-medium tracking-[0.2em] text-ink-muted uppercase" aria-hidden="true">
      <span className="h-px flex-1 bg-border" />
      or
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
