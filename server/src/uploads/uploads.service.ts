import { Injectable } from "@nestjs/common";
import { v2 as cloudinary } from "cloudinary";
import { env } from "../config/env.js";

// How long a signed private image URL works (the client asks for a fresh one when it reloads)
export const PRIVATE_URL_TTL_SECONDS = 15 * 60;

/** Private photo folders: Daily Look selfies and outfit cover photos */
export type PrivateFolder = "looks" | "outfits";

@Injectable()
export class UploadsService {
  // Runs once: Nest creates a single UploadsService for the whole app
  constructor() {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
    });
  }

  // Streams the in-memory file to Cloudinary and resolves with its public HTTPS URL
  /**
   * Streams an in-memory image to the user's Cloudinary folder.
   * @param buffer - the image bytes
   * @param userId - the owner (used for the folder)
   * @returns the public HTTPS URL
   */
  uploadImage(buffer: Buffer, userId: number): Promise<string> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: `styled/users/${userId}`, resource_type: "image" },
        (error, result) => {
          if (error || !result) {
            reject(error ?? new Error("Upload failed"));
            return;
          }
          resolve(result.secure_url);
        }
      );
      stream.end(buffer);
    });
  }

  /**
   * Uploads a private photo (Daily Look selfie or outfit cover) with AUTHENTICATED delivery:
   * unlike clothing photos it has no public URL, so only links signed by this server
   * (privateImageUrl) can show it.
   *
   * @param buffer - the prepared JPEG (resized, metadata stripped by preparePrivatePhoto)
   * @param userId - the owner, used for the folder styled/users/<id>/<folder>
   * @param folder - "looks" or "outfits"
   * @returns the Cloudinary public id (stored in OutfitPost.imagePublicId / Outfit.coverImagePublicId)
   */
  uploadPrivateImage(buffer: Buffer, userId: number, folder: PrivateFolder): Promise<string> {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: `styled/users/${userId}/${folder}`, resource_type: "image", type: "authenticated", format: "jpg" },
        (error, result) => {
          if (error || !result) {
            reject(error ?? new Error("Upload failed"));
            return;
          }
          resolve(result.public_id);
        }
      );
      stream.end(buffer);
    });
  }

  /**
   * A temporary link to a private photo. Cloudinary's download API checks the signature AND
   * the expiry time, so the link stops working after `ttlSeconds` (a plain signed delivery URL
   * would work forever once shared).
   *
   * @param publicId - the stored Cloudinary public id
   * @param ttlSeconds - lifetime of the link
   * @returns an HTTPS URL that serves the image until it expires
   */
  privateImageUrl(publicId: string, ttlSeconds = PRIVATE_URL_TTL_SECONDS): string {
    return cloudinary.utils.private_download_url(publicId, "jpg", {
      type: "authenticated",
      resource_type: "image",
      expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
    });
  }

  /**
   * Deletes private photos. Never throws: a failed delete is logged (the photo is then an
   * orphan in Cloudinary) but must not undo a database change that already succeeded.
   *
   * @param publicIds - stored Cloudinary public ids (null/undefined entries are skipped)
   */
  async deletePrivateImages(publicIds: (string | null | undefined)[]): Promise<void> {
    for (const publicId of publicIds) {
      if (!publicId) continue;
      try {
        await cloudinary.uploader.destroy(publicId, { type: "authenticated", resource_type: "image", invalidate: true });
      } catch (error) {
        console.error(`Could not delete private image ${publicId}`, error);
      }
    }
  }

  /**
   * Is this a clothing photo uploaded through our API by this user?
   * (https://res.cloudinary.com/<our cloud>/image/upload/.../styled/users/<userId>/...)
   *
   * @param url - the URL sent by the client
   * @param userId - the logged-in user
   * @returns true only for our own Cloudinary account, public images, in the user's folder
   */
  isOwnImageUrl(url: string, userId: number): boolean {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "res.cloudinary.com" &&
      parsed.pathname.startsWith(`/${env.CLOUDINARY_CLOUD_NAME}/image/upload/`) &&
      parsed.pathname.includes(`/styled/users/${userId}/`)
    );
  }

  /**
   * Is this a public image of our Cloudinary account (any folder)? Only those are sent to Claude
   * by URL: an unreachable URL would make the whole AI request fail.
   *
   * @param url - an image URL from the database (null = item without photo)
   * @returns true for https://res.cloudinary.com/<our cloud>/image/upload/...
   */
  isCloudinaryUrl(url: string | null): url is string {
    return url !== null && url.startsWith(`https://res.cloudinary.com/${env.CLOUDINARY_CLOUD_NAME}/image/upload/`);
  }

  /**
   * The same Cloudinary image, resized on the fly by a URL transformation (Cloudinary creates and
   * caches the smaller version on first request). Used to send small images to Claude.
   *
   * @param url - a public Cloudinary image URL
   * @param maxSize - longest side in pixels (aspect ratio kept, never enlarged)
   * @returns the transformed URL
   */
  resizedUrl(url: string, maxSize: number): string {
    return url.replace("/image/upload/", `/image/upload/c_limit,w_${maxSize},h_${maxSize},q_auto,f_jpg/`);
  }
}
