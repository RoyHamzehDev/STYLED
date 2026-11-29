import { HttpException, HttpStatus, Injectable, ServiceUnavailableException } from "@nestjs/common";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { env } from "../config/env.js";

export type AiContent = Anthropic.Beta.BetaContentBlockParam[];

export interface AiRequest {
  /** Short label for the logs, e.g. "tag-item" */
  task: string;
  system: string;
  /** The user turn: images and text */
  content: AiContent;
  /** STRICT schema: sent as the structured-output format, so the answer must match it */
  answerSchema: z.ZodType;
  /** How much the model thinks before answering (cost and latency vs. thoroughness) */
  effort: "low" | "medium" | "high";
  maxTokens: number;
}

// $ per million tokens (input, output), for the cost estimate in the logs
const PRICES: Record<string, [number, number]> = {
  "claude-sonnet-5-5": [2, 10],
  "claude-opus-5-5": [4, 20],
  "claude-haiku-5-5": [0.1, 0.5],
};

/**
 * The only place that talks to the Claude API, shared by auto-tagging and Daily Looks.
 * Rules: errors are logged here and replaced by generic messages; the API key, the raw AI
 * answer and provider error details never reach the client.
 */
@Injectable()
export class AiService {
  // Created only when a key is configured, so the server starts without one
  private readonly client = env.ANTHROPIC_API_KEY
    ? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 })
    : null;

  /** @returns true when ANTHROPIC_API_KEY is set */
  isConfigured(): boolean {
    return this.client !== null;
  }

  /**
   * Sends one request and returns Claude's JSON answer, NOT yet trusted: callers must validate
   * it with their lenient schema.
   *
   * Structured output: `output_config.format` carries the JSON Schema generated from
   * `answerSchema`, and the API constrains the generated answer to that schema (types, required
   * fields, enum values).
   *
   * @param request - task label, prompts, images, schema, effort and output budget
   * @returns the parsed JSON answer, or null when there is no usable answer (refusal, cut off)
   * @throws ServiceUnavailableException when not configured, overloaded or unreachable
   * @throws HttpException 502 for any other provider error (details only in the server log)
   */
  async ask({ task, system, content, answerSchema, effort, maxTokens }: AiRequest): Promise<unknown> {
    if (!this.client) {
      throw new ServiceUnavailableException("AI features are not configured");
    }

    const { type, schema } = betaZodOutputFormat(answerSchema);
    let response: Anthropic.Beta.BetaMessage;
    try {
      response = await this.client.beta.messages.create({
        model: env.AI_MODEL,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content }],
        output_config: { format: { type, schema }, effort },
        // If a safety classifier declines, the API retries on a fallback model by itself
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
    } catch (error) {
      throw this.toHttpError(task, error);
    }

    this.logUsage(task, response);

    if (response.stop_reason === "refusal") {
      console.warn(`[AI] ${task}: refused (${response.stop_details?.category ?? "no category"})`);
      return null;
    }
    if (response.stop_reason === "max_tokens") {
      console.warn(`[AI] ${task}: answer cut off at max_tokens=${maxTokens}`);
      return null;
    }

    const text = response.content.find((block) => block.type === "text");
    if (!text || text.type !== "text") return null;
    try {
      return JSON.parse(text.text);
    } catch {
      console.warn(`[AI] ${task}: answer was not valid JSON`);
      return null;
    }
  }

  // Provider errors → generic HTTP errors (the real error goes to the server log only)
  private toHttpError(task: string, error: unknown): HttpException {
    if (error instanceof Anthropic.APIError) {
      console.error(`[AI] ${task}: Claude API error ${error.status ?? "-"} ${error.name}: ${error.message}`);
    } else {
      console.error(`[AI] ${task}: unexpected error`, error);
    }

    const busy =
      error instanceof Anthropic.RateLimitError ||
      error instanceof Anthropic.InternalServerError ||
      error instanceof Anthropic.APIConnectionError || // also covers timeouts
      (error instanceof Anthropic.APIError && error.status === 529); // overloaded
    if (busy) {
      return new ServiceUnavailableException("The AI stylist is busy, please try again in a minute");
    }
    return new HttpException("The AI stylist could not process this request", HttpStatus.BAD_GATEWAY);
  }

  // Token usage and an estimated cost, for monitoring (and the cost report in ai-examples.md)
  private logUsage(task: string, response: Anthropic.Beta.BetaMessage) {
    const { input_tokens, output_tokens } = response.usage;
    const price = PRICES[response.model] ?? PRICES[env.AI_MODEL];
    const cost = price ? (input_tokens * price[0] + output_tokens * price[1]) / 1_000_000 : undefined;
    console.log(
      `[AI] ${task}: ${response.model} in=${input_tokens} out=${output_tokens}` +
        (cost !== undefined ? ` ≈ $${cost.toFixed(4)}` : "")
    );
  }
}
