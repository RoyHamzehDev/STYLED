import { Module } from "@nestjs/common";
import { PrismaModule } from "./prisma/prisma.module.js";
import { GraphqlModule } from "./graphql/graphql.config.js";
import { HealthModule } from "./health/health.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { ItemsModule } from "./items/items.module.js";
import { UploadsModule } from "./uploads/uploads.module.js";
import { OutfitsModule } from "./outfits/outfits.module.js";
import { WearsModule } from "./wears/wears.module.js";
import { InsightsModule } from "./insights/insights.module.js";
import { AiModule } from "./ai/ai.module.js";
import { DailyLooksModule } from "./daily-looks/daily-looks.module.js";

// The root module: Nest starts here and follows `imports` to build the whole app.
// GraphqlModule mounts /graphql and builds the schema from the resolvers found in the feature modules.
@Module({
  imports: [
    PrismaModule,
    GraphqlModule,
    HealthModule,
    AuthModule,
    ItemsModule,
    UploadsModule,
    OutfitsModule,
    WearsModule,
    InsightsModule,
    AiModule,
    DailyLooksModule,
  ],
})
export class AppModule {}
