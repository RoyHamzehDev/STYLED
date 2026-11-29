import { BadRequestException, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import {
  AiGarmentsAnswerSchema,
  AiMatchAnswerSchema,
  CATEGORIES,
  COLORS,
  GarmentsSchema,
  MatchSchema,
  type Garment,
  type UnmatchedGarment,
} from "@styled/shared";
import type { ClothingItem } from "../../generated/prisma/client.js";
import { AiService, type AiContent } from "../ai/ai.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { UploadsService } from "../uploads/uploads.service.js";
import { prepareLookPhoto } from "./look-photo.js";

const MAX_CANDIDATES = 20;
const THUMBNAIL_SIZE = 320; // px: enough to recognise an item, ~140 input tokens per image

const SYSTEM = `You are the AI stylist of STYLED, a wardrobe app. You look at a user's
outfit-of-the-day photo and help them record what they are wearing.`;

const GARMENTS_PROMPT = `Look at this photo.
- hasPerson: true only if a person wearing clothes is visible.
- garments: every clothing item, shoe and accessory the person is WEARING (not things lying around).
  For each: category (${CATEGORIES.join(", ")}), main colors (${COLORS.join(", ")}),
  and a short description such as "light blue denim jacket".`;

export interface LookAnalysis {
  matches: { item: ClothingItem; confidence: number }[];
  unmatched: UnmatchedGarment[];
}

/**
 * Daily Look analysis in two steps:
 * (a) Claude describes the garments in the selfie (category, colors, description);
 * (b) we pick likely candidates from the user's wardrobe and ask Claude which of them are worn.
 * Nothing is stored: the client shows the result and the user confirms before posting.
 */
@Injectable()
export class LookAnalysisService {
  constructor(
    private readonly ai: AiService,
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService
  ) {}

  /**
   * @param userId - the logged-in user
   * @param photo - the uploaded selfie
   * @returns matched wardrobe items with a confidence, and the garments not in the wardrobe
   * @throws BadRequestException when the photo shows no person or no clothing
   * @throws HttpException 502 when the AI gives no usable answer
   */
  async analyze(userId: number, photo: Buffer): Promise<LookAnalysis> {
    const jpeg = await prepareLookPhoto(photo);
    // Image as base64: the selfie is private and not stored anywhere, so there is no URL to send
    const selfie = {
      type: "image" as const,
      source: { type: "base64" as const, media_type: "image/jpeg" as const, data: jpeg.toString("base64") },
    };

    // (a) What is the person wearing?
    const garmentsAnswer = await this.ai.ask({
      task: "daily-look:garments",
      system: SYSTEM,
      content: [selfie, { type: "text", text: GARMENTS_PROMPT }],
      answerSchema: AiGarmentsAnswerSchema,
      effort: "low",
      maxTokens: 4000,
    });
    if (garmentsAnswer === null) {
      throw new HttpException("Couldn't analyse this photo, please pick your items manually", HttpStatus.BAD_GATEWAY);
    }
    const { hasPerson, garments } = GarmentsSchema.parse(garmentsAnswer);
    if (!hasPerson || garments.length === 0) {
      throw new BadRequestException("We couldn't see a person wearing clothes in this photo");
    }

    // Only wardrobe items that could be one of those garments go to step (b)
    const candidates = await this.pickCandidates(userId, garments);
    if (candidates.length === 0) {
      return { matches: [], unmatched: garments.map(({ category, description }) => ({ category, description })) };
    }

    // (b) Which candidates are worn? The selfie plus a small labelled thumbnail per candidate.
    const content: AiContent = [
      { type: "text", text: "Photo of the user wearing today's outfit:" },
      selfie,
      { type: "text", text: "Candidate items from the user's wardrobe, each labelled with its id:" },
    ];
    for (const item of candidates) {
      content.push(
        { type: "text", text: `Candidate id ${item.id}: ${item.category}, ${JSON.stringify(item.name)}` },
        { type: "image", source: { type: "url", url: this.uploads.resizedUrl(item.imageUrl, THUMBNAIL_SIZE) } }
      );
    }
    content.push({ type: "text", text: this.matchPrompt(garments) });

    const matchAnswer = await this.ai.ask({
      task: "daily-look:match",
      system: SYSTEM,
      content,
      answerSchema: AiMatchAnswerSchema,
      effort: "medium", // comparing photos needs more care than describing one
      maxTokens: 8000,
    });
    if (matchAnswer === null) {
      throw new HttpException("Couldn't analyse this photo, please pick your items manually", HttpStatus.BAD_GATEWAY);
    }

    // Keep only ids we actually offered (they are all this user's items), each once, best first
    const byId = new Map(candidates.map((item) => [item.id, item]));
    const seen = new Set<number>();
    const parsed = MatchSchema.parse(matchAnswer);
    const matches = parsed.matches
      .filter(({ itemId }) => byId.has(itemId) && !seen.has(itemId) && seen.add(itemId))
      .sort((a, b) => b.confidence - a.confidence)
      .map(({ itemId, confidence }) => ({ item: byId.get(itemId)!, confidence }));

    return { matches, unmatched: parsed.unmatched };
  }

  /**
   * Wardrobe items with the same category as a seen garment and at least one shared color
   * (garments without colors accept any item of their category), most overlapping colors first.
   * Only items whose photo is on our Cloudinary can be shown to Claude.
   */
  private async pickCandidates(userId: number, garments: Garment[]): Promise<ClothingItem[]> {
    const items = await this.prisma.clothingItem.findMany({
      where: { userId, category: { in: [...new Set(garments.map((g) => g.category))] } },
    });

    return items
      .filter((item) => this.uploads.isCloudinaryUrl(item.imageUrl))
      .map((item) => {
        const scores = garments
          .filter((garment) => garment.category === item.category)
          .map((garment) =>
            garment.colors.length === 0 ? 0.5 : garment.colors.filter((color) => item.colors.includes(color)).length
          );
        return { item, score: Math.max(0, ...scores) };
      })
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || b.item.wearCount - a.item.wearCount)
      .slice(0, MAX_CANDIDATES)
      .map(({ item }) => item);
  }

  private matchPrompt(garments: Garment[]): string {
    const seen = garments.map((g) => `- ${g.category}: ${g.description} (${g.colors.join(", ") || "color unclear"})`);
    return `Garments seen in the photo:
${seen.join("\n")}

Decide which candidate items the person is wearing.
- matches: candidates that are plausibly the SAME piece (type, color, pattern, details), not just similar.
  Use only ids from the candidate list. confidence 0 to 1.
- unmatched: garments from the photo that match no candidate (category and short description).`;
  }
}
