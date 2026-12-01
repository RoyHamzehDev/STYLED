import { z } from "zod";
import { api } from "./baseApi";

// REST: POST /api/uploads/image. Uploads a clothing photo (public) and returns its URL.
export const uploadsApi = api.injectEndpoints({
  endpoints: (build) => ({
    // Sent as multipart/form-data under the field name "image"
    uploadImage: build.mutation<string, File>({
      query: (file) => {
        const body = new FormData();
        body.append("image", file);
        return { url: "/api/uploads/image", method: "POST", body };
      },
      transformResponse: (response: { imageUrl: string }) => response.imageUrl,
      responseSchema: z.string(),
    }),
  }),
});

export const { useUploadImageMutation } = uploadsApi;
