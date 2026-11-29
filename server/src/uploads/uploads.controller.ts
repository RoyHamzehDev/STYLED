import { Controller, Post, UploadedFile, UseFilters, UseGuards, UseInterceptors } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { UserId } from "../auth/user-id.decorator.js";
import { imageUpload, missingImage } from "./image-upload.js";
import { UploadsService } from "./uploads.service.js";
import { UploadSizeFilter } from "./upload-size.filter.js";

@Controller("api/uploads")
@UseGuards(JwtAuthGuard)
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  // POST /api/uploads/image  (multipart/form-data, field name: "image")
  // Order: JwtAuthGuard → FileInterceptor (multer) → handler, like requireAuth → upload.single("image")
  @Post("image")
  @UseInterceptors(imageUpload("image"))
  @UseFilters(UploadSizeFilter)
  async uploadImage(@UserId() userId: number, @UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) {
      throw missingImage("image");
    }

    return { imageUrl: await this.uploads.uploadImage(file.buffer, userId) };
  }
}
