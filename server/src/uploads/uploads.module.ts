import { Module } from "@nestjs/common";
import { UploadsController } from "./uploads.controller.js";
import { UploadsService } from "./uploads.service.js";

@Module({
  controllers: [UploadsController],
  providers: [UploadsService],
  exports: [UploadsService], // Daily Looks (private selfies), AI tagging (image checks), outfit/wear cleanup
})
export class UploadsModule {}
