import { Module } from "@nestjs/common";
import { UploadsModule } from "../uploads/uploads.module.js";
import { AiConfiguredGuard, AiRateLimiter, AiRateLimitGuard } from "./ai-rate-limit.js";
import { AiController } from "./ai.controller.js";
import { AiService } from "./ai.service.js";
import { TaggingService } from "./tagging.service.js";

// "AI Stylist": the Claude API wrapper (AiService), the limiter, and feature 1 (auto-tagging).
// AiService and the guards are exported for DailyLooksModule (feature 2). AiRateLimiter is a
// single shared instance, so both features count against the same per-user limit.
@Module({
  imports: [UploadsModule],
  controllers: [AiController],
  providers: [AiService, AiRateLimiter, AiConfiguredGuard, AiRateLimitGuard, TaggingService],
  exports: [AiService, AiRateLimiter, AiConfiguredGuard, AiRateLimitGuard],
})
export class AiModule {}
