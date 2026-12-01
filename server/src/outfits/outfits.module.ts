import { Module } from "@nestjs/common";
import { ItemsModule } from "../items/items.module.js";
import { UploadsModule } from "../uploads/uploads.module.js";
import { OutfitsController } from "./outfits.controller.js";
import { OutfitsResolver } from "./outfits.resolver.js";
import { OutfitsService } from "./outfits.service.js";

// One feature, two APIs: the REST controller and the GraphQL resolver share OutfitsService
@Module({
  // Uploads: private covers and Daily Look selfies; Items: photo-less items of outfit-from-photo
  imports: [UploadsModule, ItemsModule],
  controllers: [OutfitsController],
  providers: [OutfitsService, OutfitsResolver],
  exports: [OutfitsService], // WearsModule and DailyLooksModule reuse its ownership check
})
export class OutfitsModule {}
