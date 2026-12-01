import { api } from "./baseApi";
import { OutfitAnalysisSchema, TagSuggestionSchema } from "./schemas";
import type { OutfitAnalysis, TagSuggestion } from "./types";

function photoBody(photo: File): FormData {
  const body = new FormData();
  body.append("photo", photo);
  return body;
}

// REST: the AI Stylist. These calls store nothing (the user confirms first), so they are
// mutations without tags. Each one counts toward the hourly AI limit on the server.
export const aiApi = api.injectEndpoints({
  endpoints: (build) => ({
    // A clothing photo already uploaded by the user → suggested name, category, colors...
    tagItem: build.mutation<TagSuggestion, string>({
      query: (imageUrl) => ({ url: "/api/ai/tag-item", method: "POST", body: { imageUrl } }),
      transformResponse: (response: { suggestion: TagSuggestion }) => response.suggestion,
      responseSchema: TagSuggestionSchema,
    }),

    // A selfie → matched wardrobe items + suggestions for the pieces not in the wardrobe
    analyzeLook: build.mutation<OutfitAnalysis, File>({
      query: (photo) => ({ url: "/api/ai/daily-look/analyze", method: "POST", body: photoBody(photo) }),
      responseSchema: OutfitAnalysisSchema,
    }),

    // A photo of an outfit (worn or laid out flat) → same result as analyzeLook
    analyzeOutfitPhoto: build.mutation<OutfitAnalysis, File>({
      query: (photo) => ({ url: "/api/ai/outfit-photo/analyze", method: "POST", body: photoBody(photo) }),
      responseSchema: OutfitAnalysisSchema,
    }),
  }),
});

export const { useTagItemMutation, useAnalyzeLookMutation, useAnalyzeOutfitPhotoMutation } = aiApi;
