import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { GoogleConfiguredGuard, GoogleTokenVerifier } from "./google-token-verifier.js";

@Module({
  controllers: [AuthController],
  providers: [AuthService, GoogleTokenVerifier, GoogleConfiguredGuard],
})
export class AuthModule {}
