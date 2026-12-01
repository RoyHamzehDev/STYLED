import { useState } from "react";
import { Link } from "react-router";
import { Images } from "lucide-react";
import { useAnalyzeLookMutation } from "../api/aiApi";
import { AnalyseButton } from "../components/AnalyseButton";
import { AnalysisError } from "../components/AnalysisError";
import { LookPostForm } from "../components/LookPostForm";
import { PhotoCapture } from "../components/PhotoCapture";
import { StepCard } from "../components/StepCard";

// /looks/new: selfie → AI analysis → review the pieces → post. Nothing is stored before "Post".
export function DailyLookPage() {
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState<string>();
  const [analyze, analysis] = useAnalyzeLookMutation();

  // A new photo invalidates the previous analysis
  const changePhoto = (file: File | null) => {
    setPhoto(file);
    setPhotoError(undefined);
    analysis.reset();
  };

  const runAnalysis = () => {
    if (photo) void analyze(photo);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6 flex items-end justify-between gap-4 md:mb-8">
        <div>
          <p className="text-xs font-medium tracking-[0.2em] text-accent-strong uppercase">Outfit of the day</p>
          <h1 className="mt-1 text-3xl font-semibold md:text-4xl">Daily Look</h1>
          <p className="mt-2 text-ink-muted">Snap today's outfit and we'll find the pieces in your wardrobe.</p>
        </div>
        <Link
          to="/looks"
          className="hidden min-h-11 shrink-0 items-center gap-2 rounded-control px-3 text-sm font-medium text-accent-strong transition-colors duration-200 hover:bg-accent-soft sm:inline-flex"
        >
          <Images className="size-4" strokeWidth={1.75} aria-hidden="true" />
          My Looks
        </Link>
      </div>

      <div className="space-y-6">
        <StepCard step={1} title="Your photo" description="A photo of you wearing today's outfit, ideally from head to toe.">
          <PhotoCapture
            file={photo}
            onChange={changePhoto}
            onInvalid={setPhotoError}
            error={photoError}
            camera="user"
            cameraLabel="Take a selfie"
            disabled={analysis.isLoading}
            privacyNote={
              <>
                <strong className="font-medium text-ink">This photo is private.</strong> Only you can see it: it's stored
                without a public link and shown to you through links that expire after 15 minutes. The AI stylist looks at it
                only to find your items.
              </>
            }
          />
          {photo && !analysis.data && <AnalyseButton onClick={runAnalysis} isLoading={analysis.isLoading} label="Find my items" />}
          {analysis.error && (
            <AnalysisError
              error={analysis.error}
              tips="Try a photo where you're clearly in the frame, wearing the outfit, in good light. A mirror selfie works well."
            />
          )}
        </StepCard>

        {/* key: every new analysis starts the review (ticks, edits, caption) from scratch */}
        {analysis.data && photo && <LookPostForm key={analysis.requestId} photo={photo} analysis={analysis.data} />}
      </div>
    </div>
  );
}
