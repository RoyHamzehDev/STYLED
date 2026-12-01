/// <reference types="vite/client" />

// Typed access to import.meta.env
interface ImportMetaEnv {
  readonly VITE_API_URL: string;
  /** Optional: the Google OAuth client ID. Without it the "Sign in with Google" button is hidden. */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
