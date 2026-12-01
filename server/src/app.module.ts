import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";
import { GqlThrottlerGuard } from "./common/gql-throttler.guard.js";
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
    // Rate limiting: 100 requests per minute per IP for every route (REST and GraphQL).
    // Login, register and Google sign-in are stricter (@Throttle in AuthController).
    // In memory, like the AI limiter: resets on restart, counted per server instance.
    ThrottlerModule.forRoot({
      throttlers: [{ name: "default", ttl: 60_000, limit: 100 }],
      errorMessage: "Too many requests. Please wait a minute and try again.",
    }),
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
  // APP_GUARD = applied to every route of the app
  providers: [{ provide: APP_GUARD, useClass: GqlThrottlerGuard }],
})
export class AppModule {}
