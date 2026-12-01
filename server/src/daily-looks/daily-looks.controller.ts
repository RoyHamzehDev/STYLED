import { Body, Controller, HttpCode, Post, UploadedFile, UseFilters, UseGuards, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { ApiErrors, ApiImageUpload } from "../common/swagger.js";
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
@ApiTags("Daily Looks")
@ApiBearerAuth()
@Controller("api/ai/daily-look")
@UseGuards(JwtAuthGuard)
export class DailyLooksController {
  constructor(
    private readonly analysis: OutfitAnalysisService,
    private readonly looks: DailyLooksService
  ) {}

  // POST /api/ai/daily-look/analyze (multipart "photo") → 200 { matches, unmatched }. Stores nothing.
  /**
   * Finds the user's wardrobe items in a selfie (person wearing clothes only). Stores nothing.
   * @param userId - the logged-in user (from the JWT)
   * @param photo - the selfie (multipart "photo")
   * @returns { matches, unmatched }
   * @throws BadRequestException (400) when the photo is missing or shows no person wearing clothes
   * @throws ServiceUnavailableException (503) when the AI is not configured
   * @throws HttpException (429) over the hourly AI limit
   */
  @Post("analyze")
  @ApiOperation({ summary: "AI: find my items in a selfie (nothing saved)" })
  @ApiImageUpload("photo")
  @ApiResponse({ status: 200, description: "{ matches, unmatched }" })
  @ApiErrors(400, 401, 429, 503)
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
  /**
   * Posts a Daily Look: stores the private selfie, reuses or creates the outfit, logs a wear.
   * @param dto - itemIds, confidences?, newItems?, caption?, wornOn?
   * @param photo - the selfie (multipart "photo")
   * @param userId - the logged-in user (from the JWT)
   * @returns { look }
   * @throws BadRequestException (400) for a missing photo or invalid items
   * @throws ConflictException (409) when a look already exists for that day
   */
  @Post()
  @ApiOperation({ summary: "Post today's Daily Look (private selfie + confirmed items; also logs a wear)" })
  @ApiImageUpload(
    "photo",
    {
      itemIds: { type: "string", description: "JSON array of item ids" },
      confidences: { type: "string", description: "JSON array, same order as itemIds" },
      newItems: { type: "string", description: "JSON array of `suggestion` objects" },
      caption: { type: "string" },
      wornOn: { type: "string", description: "YYYY-MM-DD, default today" },
    },
    ["itemIds"],
  )
  @ApiResponse({ status: 201, description: "{ look }" })
  @ApiErrors(400, 401, 409)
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
