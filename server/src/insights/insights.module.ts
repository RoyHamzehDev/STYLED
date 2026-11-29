import { Module } from "@nestjs/common";
import { InsightsResolver } from "./insights.resolver.js";
import { InsightsService } from "./insights.service.js";

// Read-only statistics backed by the WardrobeStats and UnwornItems database views (GraphQL only)
@Module({
  providers: [InsightsService, InsightsResolver],
})
export class InsightsModule {}
