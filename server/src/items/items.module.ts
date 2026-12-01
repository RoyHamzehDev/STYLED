import { Module } from "@nestjs/common";
import { ItemsController } from "./items.controller.js";
import { ClothingItemResolver } from "./clothing-item.resolver.js";
import { ItemsService } from "./items.service.js";

@Module({
  controllers: [ItemsController],
  providers: [ItemsService, ClothingItemResolver],
  exports: [ItemsService], // Daily Looks and outfit-from-photo create photo-less items with it
})
export class ItemsModule {}
