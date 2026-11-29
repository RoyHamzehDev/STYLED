import { BadRequestException } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import multer from "multer";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

/**
 * FileInterceptor for one image field. Same rules everywhere: kept in memory (it goes straight to
 * Cloudinary or Claude), max 5 MB (too large → UploadSizeFilter's 400), and other file types are
 * silently skipped so the handler's missingImage() 400 explains what is expected.
 *
 * @param field - the multipart field name ("image", "photo")
 * @returns an interceptor for @UseInterceptors()
 */
export function imageUpload(field: string) {
  return FileInterceptor(field, {
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
    fileFilter: (_req, file, cb) => {
      cb(null, ALLOWED_TYPES.includes(file.mimetype));
    },
  });
}

/**
 * The 400 for a missing (or skipped, wrong-type) file.
 *
 * @param field - the multipart field name
 * @returns the exception to throw
 */
export function missingImage(field: string) {
  return new BadRequestException(`Attach a JPEG, PNG or WEBP image in the '${field}' field`);
}
