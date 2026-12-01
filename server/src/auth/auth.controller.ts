import { Body, Controller, Get, HttpCode, Patch, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import {
  GoogleAuthSchema,
  LoginSchema,
  RegisterSchema,
  UpdateProfileSchema,
  type GoogleAuthDto,
  type LoginDto,
  type RegisterDto,
  type UpdateProfileDto,
} from "@styled/shared";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe.js";
import { ApiErrors, ApiZodBody } from "../common/swagger.js";
import { AuthService } from "./auth.service.js";
import { GoogleConfiguredGuard } from "./google-token-verifier.js";
import { JwtAuthGuard } from "./jwt-auth.guard.js";
import { UserId } from "./user-id.decorator.js";

// Login, register and Google sign-in: 5 requests per minute per IP (password guessing)
const AUTH_LIMIT = { default: { limit: 5, ttl: 60_000 } };

@ApiTags("Auth")
@Controller("api/auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // POST /api/auth/register → 201 (Nest's default status for POST)
  /**
   * Creates an account with email and password.
   * @param dto - name, email, password (RegisterSchema)
   * @returns { user }
   * @throws ConflictException (409) when the email is taken
   */
  @Post("register")
  @Throttle(AUTH_LIMIT)
  @ApiOperation({ summary: "Create an account (email + password)" })
  @ApiZodBody(RegisterSchema)
  @ApiResponse({ status: 201, description: "{ user }" })
  @ApiErrors(400, 409, 429)
  async register(@Body(new ZodValidationPipe(RegisterSchema)) dto: RegisterDto) {
    return { user: await this.auth.register(dto) };
  }

  // POST /api/auth/login → 200 (@HttpCode overrides the POST default)
  /**
   * Email + password login.
   * @param dto - email, password (LoginSchema)
   * @returns { token, user }
   * @throws UnauthorizedException (401) for wrong credentials or a Google-only account
   */
  @Post("login")
  @Throttle(AUTH_LIMIT)
  @ApiOperation({ summary: "Log in with email + password → { token, user }" })
  @ApiZodBody(LoginSchema)
  @ApiResponse({ status: 200, description: "{ token, user }" })
  @ApiErrors(400, 401, 429)
  @HttpCode(200)
  login(@Body(new ZodValidationPipe(LoginSchema)) dto: LoginDto) {
    return this.auth.login(dto);
  }

  // POST /api/auth/google { credential } → 200 { token, user }, like /login.
  // The guard answers 503 when GOOGLE_CLIENT_ID is not set (before the body is validated).
  /**
   * Sign in with Google: verifies Google's ID token and returns our own JWT.
   * @param dto - { credential } = the ID token from Google Identity Services
   * @returns { token, user }
   * @throws UnauthorizedException (401) for an invalid/expired token or an unverified email
   * @throws ConflictException (409) when the email can't be linked safely
   * @throws ServiceUnavailableException (503) when GOOGLE_CLIENT_ID is not set
   */
  @Post("google")
  @Throttle(AUTH_LIMIT)
  @ApiOperation({ summary: "Sign in with Google: send the ID token, get our { token, user }" })
  @ApiZodBody(GoogleAuthSchema, "credential = the ID token from Google Identity Services")
  @ApiResponse({ status: 200, description: "{ token, user } (user created or linked if needed)" })
  @ApiErrors(400, 401, 409, 429, 503)
  @HttpCode(200)
  @UseGuards(GoogleConfiguredGuard)
  googleLogin(@Body(new ZodValidationPipe(GoogleAuthSchema)) dto: GoogleAuthDto) {
    return this.auth.googleLogin(dto.credential);
  }

  // GET /api/auth/me
  /**
   * The logged-in user.
   * @param userId - the logged-in user (from the JWT)
   * @returns { user }
   * @throws NotFoundException (404) when the user no longer exists
   */
  @Get("me")
  @ApiBearerAuth()
  @ApiOperation({ summary: "The logged-in user" })
  @ApiResponse({ status: 200, description: "{ user }" })
  @ApiErrors(401, 404)
  @UseGuards(JwtAuthGuard)
  async me(@UserId() userId: number) {
    return { user: await this.auth.getProfile(userId) };
  }

  // UPDATE PROFILE: PATCH /api/auth/me
  /**
   * Updates the profile (only the fields sent).
   * @param userId - the logged-in user (from the JWT)
   * @param dto - name?, preferredStyles?, favoriteColors?
   * @returns { user }
   */
  @Patch("me")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Update name, preferred styles, favorite colors" })
  @ApiZodBody(UpdateProfileSchema)
  @ApiResponse({ status: 200, description: "{ user }" })
  @ApiErrors(400, 401)
  @UseGuards(JwtAuthGuard)
  async updateMe(
    @UserId() userId: number,
    @Body(new ZodValidationPipe(UpdateProfileSchema)) dto: UpdateProfileDto
  ) {
    return { user: await this.auth.updateProfile(userId, dto) };
  }
}
