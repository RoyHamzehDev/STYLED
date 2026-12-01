import { Controller, Get, Res } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";
import type { Response } from "express";
import { PrismaService } from "../prisma/prisma.service.js";

// A controller only handles HTTP: the path comes from the decorators, the return value becomes the JSON body
// Health checks are called by the host (Render) all the time: not rate limited
@ApiTags("Health")
@SkipThrottle()
@Controller("api")
export class HealthController {
  // Dependency injection: Nest sees PrismaService in the constructor and passes in the shared instance
  constructor(private readonly prisma: PrismaService) {}

  // GET /api/health
  /**
   * Liveness check (used by the host).
   * @returns { status: "ok" }
   */
  @Get("health")
  @ApiOperation({ summary: "Liveness check" })
  @ApiResponse({ status: 200, description: '{ status: "ok" }' })
  health() {
    return { status: "ok" };
  }

  // GET /api/db-check
  // passthrough: we may set the status code ourselves but still just return the body
  /**
   * Database connectivity check.
   * @param res - the response (status set to 500 on failure)
   * @returns { database: "connected", users } or { database: "error" }
   */
  @Get("db-check")
  @ApiOperation({ summary: "Database connectivity check" })
  @ApiResponse({ status: 200, description: '{ database: "connected", users }' })
  @ApiResponse({ status: 500, description: '{ database: "error" }' })
  async dbCheck(@Res({ passthrough: true }) res: Response) {
    try {
      const userCount = await this.prisma.user.count();
      return { database: "connected", users: userCount };
    } catch (error) {
      console.error(error);
      res.status(500);
      return { database: "error" };
    }
  }
}
