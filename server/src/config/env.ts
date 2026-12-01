import "dotenv/config";

// Fail fast: the app refuses to start if a required variable is missing.
function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is missing from .env`);
  }
  return value;
}

export const env = {
  PORT: Number(process.env.PORT) || 4000,
  DATABASE_URL: required("DATABASE_URL"),
  JWT_SECRET: required("JWT_SECRET"),
  CLOUDINARY_CLOUD_NAME: required("CLOUDINARY_CLOUD_NAME"),
  CLOUDINARY_API_KEY: required("CLOUDINARY_API_KEY"),
  CLOUDINARY_API_SECRET: required("CLOUDINARY_API_SECRET"),
  // Optional: the deployed frontend's URL (e.g. https://styled.vercel.app). Unset = allow any origin (local dev).
  // A trailing slash is removed because the browser's Origin header never has one.
  CLIENT_URL: process.env.CLIENT_URL?.replace(/\/+$/, "") || undefined,
  // Render (and most hosts) set NODE_ENV=production; locally it is usually unset
  IS_PRODUCTION: process.env.NODE_ENV === "production",
  // Optional: "true" turns on the Apollo Sandbox and introspection in production (always on in development)
  GRAPHQL_PLAYGROUND: process.env.GRAPHQL_PLAYGROUND === "true",
  // Optional: without a key the server still starts and the AI endpoints answer 503
  ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || undefined,
  AI_MODEL: process.env.AI_MODEL || "claude-sonnet-5-5",
  // Optional: AI requests allowed per user per hour (in-memory limiter, see AiRateLimiter)
  AI_RATE_LIMIT_PER_HOUR: Number(process.env.AI_RATE_LIMIT_PER_HOUR) || 20,
  // Optional: the OAuth client ID of the "Sign in with Google" web client (Google Cloud console →
  // Clients). Not a secret. Without it the server still starts and POST /api/auth/google answers 503.
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID?.trim() || undefined,
};
