import { Body, Controller, HttpCode, Post, UploadedFile, UseFilters, UseGuards, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { ApiErrors, ApiImageUpload, ApiZodBody } from "../common/swagger.js";
import { TagItemRequestSchema, type TagItemRequest } from "@styled/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { UserId } from "../auth/user-id.decorator.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { imageUpload, missingImage } from "../uploads/image-upload.js";
import { UploadSizeFilter } from "../uploads/upload-size.filter.js";
import { AiConfiguredGuard, AiRateLimitGuard } from "./ai-rate-limit.js";
import { OutfitAnalysisService } from "./outfit-analysis.service.js";
import { TaggingService } from "./tagging.service.js";

@ApiTags("AI Stylist")
@ApiBearerAuth()
@Controller("api/ai")
export class AiController {
  constructor(
    private readonly tagging: TaggingService,
    private readonly analysis: OutfitAnalysisService
  ) {}

  // POST /api/ai/tag-item { imageUrl } → 200 { suggestion }
  // Guards in order: logged in → AI configured (503) → under the hourly limit (429)
  @Post("tag-item")
  @ApiOperation({ summary: "AI auto-tagging: suggest name, category, colors... for an uploaded image (nothing saved)" })
  @ApiZodBody(TagItemRequestSchema)
  @ApiResponse({ status: 200, description: "{ suggestion }" })
  @ApiErrors(400, 401, 429, 503)
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, AiConfiguredGuard, AiRateLimitGuard)
  async tagItem(@UserId() userId: number, @Body(new ZodValidationPipe(TagItemRequestSchema)) dto: TagItemRequest) {
    return { suggestion: await this.tagging.suggest(userId, dto.imageUrl) };
  }

  // POST /api/ai/outfit-photo/analyze (multipart "photo") → 200 { matches, unmatched }. Stores nothing.
  // Same analysis as Daily Looks, but a flat-lay (pieces laid out, no person) is accepted too.
  // The client then calls POST /api/outfits/from-photo with the confirmed pieces.
  @Post("outfit-photo/analyze")
  @ApiOperation({ summary: "AI: match a photo (person or flat-lay) to my wardrobe (nothing saved)" })
  @ApiImageUpload("photo")
  @ApiResponse({ status: 200, description: "{ matches, unmatched }" })
  @ApiErrors(400, 401, 429, 503)
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, AiConfiguredGuard, AiRateLimitGuard)
  @UseInterceptors(imageUpload("photo"))
  @UseFilters(UploadSizeFilter)
  async analyzeOutfitPhoto(@UserId() userId: number, @UploadedFile() photo: Express.Multer.File | undefined) {
    if (!photo) throw missingImage("photo");
    return this.analysis.analyze(userId, photo.buffer, {
      task: "outfit-photo",
      accept: ["PERSON_WEARING", "FLAT_LAY"],
      rejectMessage: "We couldn't see an outfit or clothing pieces in this photo",
    });
  }
}
