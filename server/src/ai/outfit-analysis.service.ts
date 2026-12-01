import { BadRequestException, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import {
  AiGarmentsAnswerSchema,
  AiMatchAnswerSchema,
  CATEGORIES,
  COLORS,
  GarmentsSchema,
  MatchSchema,
  SEASONS,
  STYLES,
  type Category,
  type Garment,
  type ItemSuggestion,
  type PhotoType,
} from "@styled/shared";
import type { ClothingItem } from "../../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { preparePrivatePhoto } from "../uploads/private-photo.js";
import { UploadsService } from "../uploads/uploads.service.js";
import { AiService, type AiContent } from "./ai.service.js";

const MAX_CANDIDATES = 20;
const THUMBNAIL_SIZE = 320; // px: enough to recognise an item, ~140 input tokens per image

const SYSTEM = `You are the AI stylist of STYLED, a wardrobe app. You look at a photo of an outfit
and help the user record which pieces it is made of.`;

// One prompt for both features: a person wearing the outfit OR the pieces laid out (flat-lay)
const GARMENTS_PROMPT = `Look at this photo.
- photoType: PERSON_WEARING if a person wearing clothes is visible, FLAT_LAY if clothing pieces are
  laid out or displayed without a person, OTHER for anything else.
- garments: for PERSON_WEARING, every clothing item, shoe and accessory the person is WEARING (not things
  lying around); for FLAT_LAY, every clothing item, shoe and accessory shown; for OTHER, none.
  Describe each piece as an item for the user's wardrobe:
  - name: 2 to 4 words a person would use, e.g. "Light blue denim jacket".
  - category: one of ${CATEGORIES.join(", ")}.
  - colors: main colors, most dominant first, from ${COLORS.join(", ")}.
  - styles: from ${STYLES.join(", ")}, only those that clearly fit (can be empty).
  - seasons: from ${SEASONS.join(", ")}, only if clearly identifiable (can be empty).
  - description: one short sentence with type, color, pattern and notable details.
  - confidence: 0 to 1, how sure you are about the category and colors.`;

/** What a feature accepts: Daily Looks need a person wearing the outfit, an outfit photo may be a flat-lay */
export interface AnalysisOptions {
  task: "daily-look" | "outfit-photo";
  accept: PhotoType[];
  /** 400 message when the photo type is not accepted or no piece was found */
  rejectMessage: string;
}

export interface UnmatchedPiece {
  category: Category;
  description: string;
  /** Ready to create: send it back unchanged in `newItems` */
  suggestion: ItemSuggestion;
}

export interface OutfitAnalysis {
  matches: { item: ClothingItem; confidence: number }[];
  unmatched: UnmatchedPiece[];
}

/**
 * Two-step outfit photo analysis, shared by Daily Looks and "create an outfit from a photo":
 * (a) Claude describes the pieces in the photo, each as a ready-to-create wardrobe item;
 * (b) we pick likely candidates from the user's wardrobe and ask Claude which of them appear,
 *     and which pieces of step (a) match none of them.
 * Nothing is stored: the client shows the result and the user confirms before saving.
 */
@Injectable()
export class OutfitAnalysisService {
  constructor(
    private readonly ai: AiService,
    private readonly prisma: PrismaService,
    private readonly uploads: UploadsService
  ) {}

  /**
   * @param userId - the logged-in user
   * @param photo - the uploaded photo
   * @param options - which photo types the feature accepts, and its rejection message
   * @returns matched wardrobe items with a confidence, and the pieces not in the wardrobe as suggestions
   * @throws BadRequestException when the photo type is not accepted or shows no clothing
   * @throws HttpException 502 when the AI gives no usable answer
   */
  async analyze(userId: number, photo: Buffer, options: AnalysisOptions): Promise<OutfitAnalysis> {
    const jpeg = await preparePrivatePhoto(photo);
    // Image as base64: the photo is private and not stored anywhere yet, so there is no URL to send
    const image = {
      type: "image" as const,
      source: { type: "base64" as const, media_type: "image/jpeg" as const, data: jpeg.toString("base64") },
    };

    // (a) What does the photo show?
    const garmentsAnswer = await this.ai.ask({
      task: `${options.task}:garments`,
      system: SYSTEM,
      content: [image, { type: "text", text: GARMENTS_PROMPT }],
      answerSchema: AiGarmentsAnswerSchema,
      effort: "low",
      maxTokens: 4000,
    });
    if (garmentsAnswer === null) throw this.noAnswer();

    const { photoType, garments } = GarmentsSchema.parse(garmentsAnswer);
    if (!options.accept.includes(photoType) || garments.length === 0) {
      throw new BadRequestException(options.rejectMessage);
    }

    // Only wardrobe items that could be one of those pieces go to step (b)
    const candidates = await this.pickCandidates(userId, garments);
    if (candidates.length === 0) {
      return { matches: [], unmatched: this.toUnmatched(garments, garments.map((_, i) => i + 1)) };
    }

    // (b) Which candidates appear? The photo, then each candidate: a labelled thumbnail when the
    // item has a photo, or a text-only description when it has none (so it can still be matched)
    const content: AiContent = [{ type: "text", text: "The outfit photo:" }, image, { type: "text", text: "Candidate items from the user's wardrobe:" }];
    for (const item of candidates) {
      const label = `Candidate id ${item.id}: ${item.category}, ${JSON.stringify(item.name)}, colors ${item.colors.join("/")}`;
      if (this.uploads.isCloudinaryUrl(item.imageUrl)) {
        content.push(
          { type: "text", text: label },
          { type: "image", source: { type: "url", url: this.uploads.resizedUrl(item.imageUrl, THUMBNAIL_SIZE) } }
        );
      } else {
        content.push({ type: "text", text: `${label} (no photo: judge from this description only)` });
      }
    }
    content.push({ type: "text", text: this.matchPrompt(garments) });

    const matchAnswer = await this.ai.ask({
      task: `${options.task}:match`,
      system: SYSTEM,
      content,
      answerSchema: AiMatchAnswerSchema,
      effort: "medium", // comparing photos needs more care than describing one
      maxTokens: 8000,
    });
    if (matchAnswer === null) throw this.noAnswer();

    // Keep only ids we actually offered (they are all this user's items), each once, best first
    const byId = new Map(candidates.map((item) => [item.id, item]));
    const seen = new Set<number>();
    const parsed = MatchSchema.parse(matchAnswer);
    const matches = parsed.matches
      .filter(({ itemId }) => byId.has(itemId) && !seen.has(itemId) && seen.add(itemId))
      .sort((a, b) => b.confidence - a.confidence)
      .map(({ itemId, confidence }) => ({ item: byId.get(itemId)!, confidence }));

    return { matches, unmatched: this.toUnmatched(garments, parsed.unmatchedGarments) };
  }

  /**
   * Wardrobe items with the same category as a seen piece and at least one shared color
   * (pieces without colors accept any item of their category), most overlapping colors first.
   * Items without a usable photo are kept too: they become text-only candidates.
   */
  private async pickCandidates(userId: number, garments: Garment[]): Promise<ClothingItem[]> {
    const items = await this.prisma.clothingItem.findMany({
      where: { userId, category: { in: [...new Set(garments.map((g) => g.category))] } },
    });

    return items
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
    const seen = garments.map(
      (g, i) => `${i + 1}. ${g.category}: ${g.description} (${g.colors.join(", ") || "color unclear"})`
    );
    return `Pieces seen in the photo, numbered:
${seen.join("\n")}

Decide which candidate items appear in the photo.
- matches: candidates that are plausibly the SAME piece (type, color, pattern, details), not just similar.
  Use only ids from the candidate list. confidence 0 to 1. A candidate without a photo can only be judged
  from its name, category and colors: match it only if they clearly fit, with a lower confidence.
- unmatchedGarments: the numbers of the pieces above that match NO candidate.`;
  }

  /**
   * Turns the garment numbers (1-based) from step (b) into ready-to-create suggestions. A piece
   * without any valid color cannot be created (an item needs at least one color), so it is left out.
   */
  private toUnmatched(garments: Garment[], numbers: number[]): UnmatchedPiece[] {
    return numbers.flatMap((n) => {
      const garment = garments[n - 1];
      if (!garment || garment.colors.length === 0) return [];
      const { name, category, colors, styles, seasons, confidence, description } = garment;
      return [{ category, description, suggestion: { name, category, colors, styles, seasons, confidence } }];
    });
  }

  private noAnswer() {
    return new HttpException("Couldn't analyse this photo, please pick your items manually", HttpStatus.BAD_GATEWAY);
  }
}
