import { Module } from "@nestjs/common";
import { OutfitsModule } from "../outfits/outfits.module.js";
import { WearsResolver } from "./wears.resolver.js";
import { WearsService } from "./wears.service.js";

// Wear tracking (GraphQL only). Imports OutfitsModule for its exported OutfitsService (ownership check).
@Module({
  imports: [OutfitsModule],
  providers: [WearsService, WearsResolver],
})
export class WearsModule {}
