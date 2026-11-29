import { Module } from "@nestjs/common";
import { OutfitsModule } from "../outfits/outfits.module.js";
import { UploadsModule } from "../uploads/uploads.module.js";
import { WearsResolver } from "./wears.resolver.js";
import { WearsService } from "./wears.service.js";

// Wear tracking (GraphQL only). Imports OutfitsModule for its exported OutfitsService (ownership check).
@Module({
  imports: [OutfitsModule, UploadsModule],
  providers: [WearsService, WearsResolver],
  exports: [WearsService], // DailyLooksModule logs the wear of a new Daily Look
})
export class WearsModule {}
