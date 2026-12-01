import { Controller, Post, UploadedFile, UseFilters, UseGuards, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { ApiErrors, ApiImageUpload } from "../common/swagger.js";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { UserId } from "../auth/user-id.decorator.js";
import { imageUpload, missingImage } from "./image-upload.js";
import { UploadsService } from "./uploads.service.js";
import { UploadSizeFilter } from "./upload-size.filter.js";

@ApiTags("Uploads")
@ApiBearerAuth()
@Controller("api/uploads")
@UseGuards(JwtAuthGuard)
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  // POST /api/uploads/image  (multipart/form-data, field name: "image")
  // Order: JwtAuthGuard → FileInterceptor (multer) → handler, like requireAuth → upload.single("image")
  /**
   * Uploads a clothing photo to Cloudinary.
   * @param userId - the logged-in user (from the JWT)
   * @param file - the image (multipart "image", jpeg/png/webp, max 5 MB)
   * @returns { imageUrl }
   * @throws BadRequestException (400) when the file is missing, too big or not an image
   */
  @Post("image")
  @ApiOperation({ summary: "Upload a clothing photo to Cloudinary → { imageUrl }" })
  @ApiImageUpload("image")
  @ApiResponse({ status: 201, description: "{ imageUrl }" })
  @ApiErrors(400, 401)
  @UseInterceptors(imageUpload("image"))
  @UseFilters(UploadSizeFilter)
  async uploadImage(@UserId() userId: number, @UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) {
      throw missingImage("image");
    }

    return { imageUrl: await this.uploads.uploadImage(file.buffer, userId) };
  }
}
