import {
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { env } from "../config/env.js";
import { AiService } from "./ai.service.js";

const WINDOW_MS = 60 * 60 * 1000; // 1 hour

/**
 * Per-user sliding-window counter: a user may make AI_RATE_LIMIT_PER_HOUR AI requests in any
 * 60 minutes. Each request stores its timestamp; timestamps older than an hour are dropped.
 *
 * Limits of this design: the counters live in this process's memory, so they reset when the
 * server restarts, and with several server instances each one counts separately (the real limit
 * becomes N × the configured one). A shared store such as Redis would fix both.
 */
@Injectable()
export class AiRateLimiter {
  private readonly hits = new Map<number, number[]>();

  /**
   * Records one request for the user if a slot is free.
   *
   * @param userId - the logged-in user
   * @returns `{ allowed: true }`, or `{ allowed: false, retryAfterSeconds }` when the limit is reached
   */
  take(userId: number): { allowed: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    const recent = (this.hits.get(userId) ?? []).filter((time) => now - time < WINDOW_MS);

    if (recent.length >= env.AI_RATE_LIMIT_PER_HOUR) {
      this.hits.set(userId, recent);
      // The oldest request in the window decides when the next slot frees up
      return { allowed: false, retryAfterSeconds: Math.ceil((recent[0]! + WINDOW_MS - now) / 1000) };
    }

    recent.push(now);
    this.hits.set(userId, recent);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

/** 503 when no API key is configured, before the request uses any rate-limit slot. */
@Injectable()
export class AiConfiguredGuard implements CanActivate {
  constructor(private readonly ai: AiService) {}

  /**
   * @returns true when the AI is configured
   * @throws ServiceUnavailableException "AI features are not configured"
   */
  canActivate(): boolean {
    if (!this.ai.isConfigured()) {
      throw new ServiceUnavailableException("AI features are not configured");
    }
    return true;
  }
}

/**
 * 429 when the user is over the AI limit. Must run after JwtAuthGuard (it needs req.userId).
 * Usage: @UseGuards(JwtAuthGuard, AiConfiguredGuard, AiRateLimitGuard)
 */
@Injectable()
export class AiRateLimitGuard implements CanActivate {
  constructor(private readonly limiter: AiRateLimiter) {}

  /**
   * @param context - the HTTP request
   * @returns true when a slot was free (and has now been used)
   * @throws HttpException 429 with a Retry-After header
   */
  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const { allowed, retryAfterSeconds } = this.limiter.take(http.getRequest<Request>().userId!);
    if (!allowed) {
      http.getResponse<Response>().setHeader("Retry-After", String(retryAfterSeconds));
      throw new HttpException("Too many AI requests, try again later", HttpStatus.TOO_MANY_REQUESTS);
    }
    return true;
  }
}
