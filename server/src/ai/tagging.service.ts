import { BadRequestException, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import {
  AiTagAnswerSchema,
  CATEGORIES,
  COLORS,
  SEASONS,
  STYLES,
  TagSuggestionSchema,
  type TagSuggestion,
} from "@styled/shared";
import { UploadsService } from "../uploads/uploads.service.js";
import { AiService } from "./ai.service.js";

const SYSTEM = `You label clothing photos for STYLED, a wardrobe app. You look at one photo of a single
clothing item, shoe or accessory and describe it with the app's fixed vocabulary.`;

// The allowed values are listed in the prompt AND enforced by the structured-output schema
const PROMPT = `Describe the item in this photo for the user's wardrobe.

- name: 2 to 4 words a person would use, e.g. "White linen shirt", "Black leather boots".
- category: one of ${CATEGORIES.join(", ")}.
- styles: any of ${STYLES.join(", ")} that clearly fit (can be empty).
- colors: the main visible colors, most dominant first, from ${COLORS.join(", ")}.
  Use MULTICOLOR only for patterns with many colors.
- seasons: when it is typically worn, from ${SEASONS.join(", ")}. All four for year-round basics.
- confidence: 0 to 1, how sure you are about the category and colors.
- isClothing: false if the photo does not show a clothing item, shoe or accessory.`;

const FAILED = "Couldn't analyse this image, please fill the details in manually";

@Injectable()
export class TaggingService {
  constructor(
    private readonly ai: AiService,
    private readonly uploads: UploadsService
  ) {}

  /**
   * Suggests the details of a clothing item from its photo. Nothing is saved: the client uses
   * the suggestion to pre-fill the "add item" form.
   *
   * @param userId - the logged-in user (the image must be in their Cloudinary folder)
   * @param imageUrl - URL returned by POST /api/uploads/image
   * @returns name, category, styles, colors, seasons and confidence
   * @throws BadRequestException for an image that is not ours
   * @throws HttpException 502 when two attempts give nothing usable
   */
  async suggest(userId: number, imageUrl: string): Promise<TagSuggestion> {
    if (!this.uploads.isOwnImageUrl(imageUrl, userId)) {
      throw new BadRequestException("Use an image uploaded to STYLED");
    }

    // Image by URL: Claude downloads it itself. A 1024 px version is plenty to recognise an
    // item and costs far fewer input tokens than the full-size photo.
    const image = { type: "image" as const, source: { type: "url" as const, url: this.uploads.resizedUrl(imageUrl, 1024) } };

    // Up to 2 attempts: a second try often succeeds when the first answer had nothing usable
    for (let attempt = 1; attempt <= 2; attempt++) {
      const answer = await this.ai.ask({
        task: `tag-item#${attempt}`,
        system: SYSTEM,
        content: [image, { type: "text", text: PROMPT }],
        answerSchema: AiTagAnswerSchema,
        effort: "low", // a simple labelling task
        maxTokens: 4000,
      });

      // Validate the AI answer like any untrusted input; invalid enum values are dropped
      const parsed = TagSuggestionSchema.safeParse(answer ?? {});
      if (parsed.success && parsed.data.usable) {
        return parsed.data.suggestion;
      }
    }

    throw new HttpException(FAILED, HttpStatus.BAD_GATEWAY);
  }
}
