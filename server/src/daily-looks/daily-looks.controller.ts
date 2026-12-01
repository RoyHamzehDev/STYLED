import { Body, Controller, HttpCode, Post, UploadedFile, UseFilters, UseGuards, UseInterceptors } from "@nestjs/common";
import { CreateDailyLookSchema, type CreateDailyLookDto } from "@styled/shared";
import { AiConfiguredGuard, AiRateLimitGuard } from "../ai/ai-rate-limit.js";
import { OutfitAnalysisService } from "../ai/outfit-analysis.service.js";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { UserId } from "../auth/user-id.decorator.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { imageUpload, missingImage } from "../uploads/image-upload.js";
import { UploadSizeFilter } from "../uploads/upload-size.filter.js";
import { DailyLooksService } from "./daily-looks.service.js";

// REST, because both endpoints receive a file (multipart). Reading, editing and deleting looks is GraphQL.
@Controller("api/ai/daily-look")
@UseGuards(JwtAuthGuard)
export class DailyLooksController {
  constructor(
    private readonly analysis: OutfitAnalysisService,
    private readonly looks: DailyLooksService
  ) {}

  // POST /api/ai/daily-look/analyze (multipart "photo") → 200 { matches, unmatched }. Stores nothing.
  @Post("analyze")
  @HttpCode(200)
  @UseGuards(AiConfiguredGuard, AiRateLimitGuard)
  @UseInterceptors(imageUpload("photo"))
  @UseFilters(UploadSizeFilter)
  async analyze(@UserId() userId: number, @UploadedFile() photo: Express.Multer.File | undefined) {
    if (!photo) throw missingImage("photo");
    // A Daily Look is a photo of the user wearing the outfit: a flat-lay is not accepted here
    return this.analysis.analyze(userId, photo.buffer, {
      task: "daily-look",
      accept: ["PERSON_WEARING"],
      rejectMessage: "We couldn't see a person wearing clothes in this photo",
    });
  }

  // POST /api/ai/daily-look (multipart "photo" + itemIds, confidences?, newItems?, caption?, wornOn?) → 201 { look }
  // No AI call here (the user already confirmed the items), so no AI guards: it works without a key.
  @Post()
  @UseInterceptors(imageUpload("photo"))
  @UseFilters(UploadSizeFilter)
  async create(
    @Body(new ZodValidationPipe(CreateDailyLookSchema)) dto: CreateDailyLookDto,
    @UploadedFile() photo: Express.Multer.File | undefined,
    @UserId() userId: number
  ) {
    if (!photo) throw missingImage("photo");
    return { look: await this.looks.create(userId, photo.buffer, dto) };
  }
}
