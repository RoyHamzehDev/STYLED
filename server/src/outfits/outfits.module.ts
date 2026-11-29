import { Module } from "@nestjs/common";
import { OutfitsController } from "./outfits.controller.js";
import { OutfitsResolver } from "./outfits.resolver.js";
import { OutfitsService } from "./outfits.service.js";

// One feature, two APIs: the REST controller and the GraphQL resolver share OutfitsService
@Module({
  controllers: [OutfitsController],
  providers: [OutfitsService, OutfitsResolver],
  exports: [OutfitsService], // WearsModule reuses its ownership check
})
export class OutfitsModule {}
