import { useState } from "react";
import { Link } from "react-router";
import { ArrowLeft } from "lucide-react";
import { useAnalyzeOutfitPhotoMutation } from "../api/aiApi";
import { AnalyseButton } from "../components/AnalyseButton";
import { AnalysisError } from "../components/AnalysisError";
import { OutfitFromPhotoForm } from "../components/OutfitFromPhotoForm";
import { PhotoCapture } from "../components/PhotoCapture";
import { StepCard } from "../components/StepCard";

// /outfits/from-photo: photo of an outfit (worn, or laid out flat) → AI analysis → review →
// name it → save (POST /api/outfits/from-photo). The photo becomes the outfit's private cover.
export function OutfitFromPhotoPage() {
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string>();
  const [analyze, analysis] = useAnalyzeOutfitPhotoMutation();

  const changePhoto = (file: File | null) => {
    setPhoto(file);
    setPhotoError(undefined);
    analysis.reset();
  };

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        to="/outfits"
        className="-ml-3 inline-flex min-h-11 items-center gap-2 rounded-control px-3 text-sm text-ink-muted transition-colors duration-200 hover:bg-surface hover:text-ink"
      >
        <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
        Back to outfits
      </Link>
      <h1 className="mt-2 text-3xl font-semibold md:text-4xl">Create from photo</h1>
      <p className="mt-2 mb-6 text-ink-muted md:mb-8">
        A photo of you wearing it, or the pieces laid out flat. We'll find them in your wardrobe.
      </p>

      <div className="space-y-6">
        <StepCard step={1} title="Outfit photo">
          <PhotoCapture
            file={photo}
            onChange={changePhoto}
            onInvalid={setPhotoError}
            error={photoError}
            camera="environment"
            cameraLabel="Take a photo"
            disabled={analysis.isLoading}
            privacyNote={
              <>
                <strong className="font-medium text-ink">The photo stays private.</strong> It becomes the outfit's cover, which
                only you can see (shown through links that expire after 15 minutes). New pieces are added without a photo.
              </>
            }
          />
          {photo && !analysis.data && (
            <AnalyseButton onClick={() => void analyze(photo)} isLoading={analysis.isLoading} label="Find the pieces" />
          )}
          {analysis.error && (
            <AnalysisError
              error={analysis.error}
              tips="Use a photo where the clothes are clearly visible: worn by someone, or laid out on a plain surface."
            />
          )}
        </StepCard>

        {/* key: every new analysis starts the review from scratch */}
        {analysis.data && photo && <OutfitFromPhotoForm key={analysis.requestId} photo={photo} analysis={analysis.data} />}
      </div>
    </div>
  );
}
