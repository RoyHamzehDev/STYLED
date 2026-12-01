// Same limits as the server (multer: jpeg/png/webp, 5 MB), checked in the browser so the user
// gets instant feedback instead of waiting for an upload to fail.
export const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_IMAGE_MB = 5;

/**
 * @param file - the picked file
 * @returns an error message, or null when the file can be uploaded
 */
export function validateImageFile(file: File): string | null {
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return "Please choose a JPEG, PNG or WebP image.";
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) return `The image must be ${MAX_IMAGE_MB}MB or smaller.`;
  return null;
}
