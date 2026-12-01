import { env } from "./config/env.js"; // stays first: loads .env and validates it

import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter.js";

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // In production only the deployed client may call the API; locally (no CLIENT_URL) any origin can.
    cors: env.CLIENT_URL ? { origin: env.CLIENT_URL } : true,
    // Nest parses JSON and urlencoded bodies by default; the Express version only parsed JSON
    bodyParser: false,
  });

  app.useBodyParser("json");

  // Render (and most hosts) put a proxy in front of the app: without this every request would
  // seem to come from the proxy's IP and all users would share one rate limit
  app.set("trust proxy", 1);

  // helmet: secure HTTP headers (no X-Powered-By, nosniff, HSTS, frame protection, CSP...).
  // Swagger UI (/api/docs) and Apollo Sandbox (/graphql) are HTML pages that load inline/CDN
  // scripts, so they get the same headers WITHOUT the Content-Security-Policy. Every other route
  // only returns JSON. (Google sign-in runs in the client app, not on these API pages.)
  const strictHeaders = helmet();
  const docsHeaders = helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false });
  app.use((req: { path: string }, res: unknown, next: () => void) => {
    const isDocsPage = req.path.startsWith("/api/docs") || req.path === "/graphql";
    (isDocsPage ? docsHeaders : strictHeaders)(req as never, res as never, next);
  });
  // No app.setGlobalPrefix("api"): Nest's 404 handler would then only cover /api/*, and other
  // URLs would get Express's HTML page. Controllers include "api/" in their own path instead.
  app.useGlobalFilters(new AllExceptionsFilter());
  // Lets PrismaService.onModuleDestroy run on Ctrl+C / Render shutdown
  app.enableShutdownHooks();

  // Swagger UI at /api/docs (OpenAPI JSON at /api/docs-json). "Authorize" takes the JWT from login.
  const swaggerConfig = new DocumentBuilder()
    .setTitle("Styled API")
    .setDescription(
      "REST API of STYLED, a smart wardrobe app: authentication (email/password and Google), " +
        "clothing items, outfits, image uploads and the AI Stylist.\n\n" +
        "Log in with POST /api/auth/login (or /api/auth/google), copy the token and click Authorize.\n\n" +
        "12 more operations are in GraphQL at /graphql (7 queries: outfits, outfit, wearHistory, " +
        "wardrobeStats, unwornItems, myDailyLooks, dailyLook; 5 mutations: setFavorite, logWear, " +
        "removeWear, updateDailyLook, deleteDailyLook), with the same Bearer token.\n\n" +
        "Rate limits: 100 requests per minute per IP; 5 per minute on login, register and Google sign-in; " +
        "AI analysis endpoints also have a per-user hourly limit.",
    )
    .setVersion("1.0")
    .addBearerAuth()
    .build();
  SwaggerModule.setup("api/docs", app, SwaggerModule.createDocument(app, swaggerConfig), {
    swaggerOptions: { persistAuthorization: true },
  });

  await app.listen(env.PORT);
  console.log(`API running on http://localhost:${env.PORT}`);
}

void bootstrap();
