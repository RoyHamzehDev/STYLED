import { BadRequestException } from "@nestjs/common";
import sharp from "sharp";

// Claude works best with images up to about 1568 px on the long side; bigger ones are scaled
// down by the API anyway, so sending more pixels only costs upload time
const MAX_SIDE = 1568;

/**
 * Normalises a private photo (Daily Look selfie, outfit photo) before it goes to Claude or Cloudinary:
 * - decodes it: a file that only *claims* to be an image (fake mimetype) fails here
 * - applies the EXIF orientation, then drops ALL metadata (EXIF can contain GPS coordinates)
 * - resizes to at most 1568 px and re-encodes as JPEG
 *
 * @param buffer - the uploaded file (already limited to 5 MB and jpeg/png/webp by multer)
 * @returns a JPEG buffer
 * @throws BadRequestException when the file is not a readable image
 */
export async function preparePrivatePhoto(buffer: Buffer): Promise<Buffer> {
  try {
    return await sharp(buffer, { failOn: "error" })
      .rotate() // honour EXIF orientation before the metadata is dropped
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer(); // sharp keeps no metadata unless asked to
  } catch {
    throw new BadRequestException("This file is not a valid JPEG, PNG or WEBP image");
  }
}
