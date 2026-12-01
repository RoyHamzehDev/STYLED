import { z } from "zod";
import { STYLES, COLORS } from "./clothing.js";
import { email, text } from "./text.js";

export const RegisterSchema = z.object({
  name: text().trim().min(1, "Name is required").max(50),
  email: email("Invalid email"),
  password: text()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must be at most 72 characters"),
});

export const LoginSchema = z.object({
  email: email("Invalid email"),
  password: text().min(1, "Password is required"),
});

// POST /api/auth/google: the ID token (a JWT) that Google Identity Services gave the browser.
// Real tokens are about 1 to 1.5 KB; the limit only stops absurd payloads.
export const GoogleAuthSchema = z.object({
  credential: text().trim().min(1, "Google credential is required").max(4096, "Invalid Google credential"),
});

export type RegisterDto = z.infer<typeof RegisterSchema>; //hover over RegisterDto to see the type definition
export type LoginDto = z.infer<typeof LoginSchema>;
export type GoogleAuthDto = z.infer<typeof GoogleAuthSchema>;

export const UpdateProfileSchema = z.object({
  name: text().trim().min(1, "Name is required").max(50).optional(),
  preferredStyles: z
    .array(z.enum(STYLES))
    .transform((styles) => [...new Set(styles)])
    .optional(),
  favoriteColors: z
    .array(z.enum(COLORS))
    .transform((colors) => [...new Set(colors)])
    .optional(),
});

export type UpdateProfileDto = z.infer<typeof UpdateProfileSchema>;