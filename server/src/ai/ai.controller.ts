import { Body, Controller, HttpCode, Post, UseGuards } from "@nestjs/common";
import { TagItemRequestSchema, type TagItemRequest } from "@styled/shared";
import { JwtAuthGuard } from "../auth/jwt-auth.guard.js";
import { UserId } from "../auth/user-id.decorator.js";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { AiConfiguredGuard, AiRateLimitGuard } from "./ai-rate-limit.js";
import { TaggingService } from "./tagging.service.js";

@Controller("api/ai")
export class AiController {
  constructor(private readonly tagging: TaggingService) {}

  // POST /api/ai/tag-item { imageUrl } → 200 { suggestion }
  // Guards in order: logged in → AI configured (503) → under the hourly limit (429)
  @Post("tag-item")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, AiConfiguredGuard, AiRateLimitGuard)
  async tagItem(@UserId() userId: number, @Body(new ZodValidationPipe(TagItemRequestSchema)) dto: TagItemRequest) {
    return { suggestion: await this.tagging.suggest(userId, dto.imageUrl) };
  }
}
