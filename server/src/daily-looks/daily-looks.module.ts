import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module.js";
import { ItemsModule } from "../items/items.module.js";
import { UploadsModule } from "../uploads/uploads.module.js";
import { WearsModule } from "../wears/wears.module.js";
import { DailyLooksController } from "./daily-looks.controller.js";
import { DailyLooksResolver } from "./daily-looks.resolver.js";
import { DailyLooksService } from "./daily-looks.service.js";

// Daily Looks (outfit-of-the-day posts): REST for the two multipart endpoints (analyze, create),
// GraphQL for reading, editing and deleting. Reuses OutfitAnalysisService (+ limiter), ItemsService,
// UploadsService and WearsService.
@Module({
  imports: [AiModule, ItemsModule, UploadsModule, WearsModule],
  controllers: [DailyLooksController],
  providers: [DailyLooksService, DailyLooksResolver],
})
export class DailyLooksModule {}
