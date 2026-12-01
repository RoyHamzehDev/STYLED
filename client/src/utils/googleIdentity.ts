// Google Identity Services (GIS): Google's official "Sign in with Google" library.
// It is one script plus two calls (initialize + renderButton), so we load it ourselves instead of
// adding a React wrapper package. It is only loaded on the login and register pages, so the rest
// of the app never downloads a third-party script.
// Docs: https://developers.google.com/identity/gsi/web/reference/js-reference

/** What Google passes to our callback. `credential` is the ID token (a JWT signed by Google). */
export type GoogleCredentialResponse = { credential: string; select_by?: string };

/** The parts of google.accounts.id that we use */
export type GoogleAccountsId = {
  initialize(config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    context?: "signin" | "signup" | "use";
    ux_mode?: "popup" | "redirect";
    auto_select?: boolean;
    itp_support?: boolean;
  }): void;
  renderButton(
    parent: HTMLElement,
    options: {
      type?: "standard" | "icon";
      theme?: "outline" | "filled_blue" | "filled_black";
      size?: "large" | "medium" | "small";
      text?: "signin_with" | "signup_with" | "continue_with" | "signin";
      shape?: "rectangular" | "pill" | "circle" | "square";
      logo_alignment?: "left" | "center";
      width?: number;
      locale?: string;
      click_listener?: () => void;
    },
  ): void;
  disableAutoSelect(): void;
};

declare global {
  interface Window {
    google?: { accounts: { id: GoogleAccountsId } };
  }
}

const SCRIPT_URL = "https://accounts.google.com/gsi/client";
let loading: Promise<GoogleAccountsId> | null = null;

/**
 * Adds Google's script to the page once and resolves when `google.accounts.id` is ready.
 * If it fails (offline, blocked by an ad blocker), the next call tries again.
 *
 * @returns google.accounts.id
 */
export function loadGoogleIdentity(): Promise<GoogleAccountsId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (loading) return loading;

  loading = new Promise<GoogleAccountsId>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      if (window.google?.accounts?.id) resolve(window.google.accounts.id);
      else reject(new Error("Google Identity Services did not load"));
    };
    script.onerror = () => reject(new Error("Google Identity Services could not be downloaded"));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    // Remove the failed script and forget the promise, so "Try again" really retries
    document.querySelector(`script[src="${SCRIPT_URL}"]`)?.remove();
    loading = null;
    throw error;
  });
  return loading;
}

/**
 * On logout: tell Google not to sign this person in automatically next time (Google's
 * recommendation). Does nothing if the script was never loaded.
 */
export function disableGoogleAutoSelect(): void {
  if (typeof window === "undefined") return; // no browser (tests, server rendering)
  window.google?.accounts?.id?.disableAutoSelect();
}
