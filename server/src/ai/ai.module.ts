import { Module } from "@nestjs/common";
import { UploadsModule } from "../uploads/uploads.module.js";
import { AiConfiguredGuard, AiRateLimiter, AiRateLimitGuard } from "./ai-rate-limit.js";
import { AiController } from "./ai.controller.js";
import { AiService } from "./ai.service.js";
import { OutfitAnalysisService } from "./outfit-analysis.service.js";
import { TaggingService } from "./tagging.service.js";

// "AI Stylist": the Claude API wrapper (AiService), the limiter, auto-tagging, and the outfit photo
// analysis shared by Daily Looks and "outfit from photo". The analysis service and the guards are
// exported for DailyLooksModule. AiRateLimiter is a single shared instance, so every AI endpoint
// counts against the same per-user limit.
@Module({
  imports: [UploadsModule],
  controllers: [AiController],
  providers: [AiService, AiRateLimiter, AiConfiguredGuard, AiRateLimitGuard, TaggingService, OutfitAnalysisService],
  exports: [AiService, AiRateLimiter, AiConfiguredGuard, AiRateLimitGuard, OutfitAnalysisService],
})
export class AiModule {}
