import { Module } from "@nestjs/common";
import { UploadsModule } from "../uploads/uploads.module.js";
import { OutfitsController } from "./outfits.controller.js";
import { OutfitsResolver } from "./outfits.resolver.js";
import { OutfitsService } from "./outfits.service.js";

// One feature, two APIs: the REST controller and the GraphQL resolver share OutfitsService
@Module({
  imports: [UploadsModule], // deleting an outfit also deletes its Daily Look selfies
  controllers: [OutfitsController],
  providers: [OutfitsService, OutfitsResolver],
  exports: [OutfitsService], // WearsModule and DailyLooksModule reuse its ownership check
})
export class OutfitsModule {}
