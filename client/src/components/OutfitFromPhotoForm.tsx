import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router";
import { Save } from "lucide-react";
import { CreateOutfitSchema } from "@styled/shared";
import { useCreateOutfitFromPhotoMutation } from "../api/outfitsApi";
import type { OutfitAnalysis } from "../api/types";
import { usePieceSelection } from "../hooks/usePieceSelection";
import { applyFieldErrors, formBannerMessage } from "../utils/formErrors";
import { AnalysisReview } from "./AnalysisReview";
import { FormAlert } from "./FormAlert";
import { FormField } from "./FormField";
import { StepCard } from "./StepCard";
import { SubmitButton } from "./SubmitButton";

// The shared outfit rules for name and occasion (POST /api/outfits/from-photo reuses them too)
const NameSchema = CreateOutfitSchema.pick({ name: true, occasion: true });
const FORM_FIELDS = ["name", "occasion"] as const;

// Steps 2 and 3 of "create from photo": review the pieces, then name and save the outfit
export function OutfitFromPhotoForm({ photo, analysis }: { photo: File; analysis: OutfitAnalysis }) {
  const navigate = useNavigate();
  const selection = usePieceSelection(analysis);
  const [createFromPhoto, result] = useCreateOutfitFromPhotoMutation();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(NameSchema), defaultValues: { name: "", occasion: "" } });

  const onSubmit = handleSubmit(async ({ name, occasion }) => {
    if (!selection.isValid) return; // the review step shows what's missing
    try {
      const { outfit } = await createFromPhoto({
        photo,
        name,
        occasion: occasion || undefined,
        itemIds: selection.itemIds,
        newItems: selection.newItems,
      }).unwrap();
      navigate(`/outfits/${outfit.id}`);
    } catch (error) {
      applyFieldErrors(error, setError, FORM_FIELDS);
    }
  });

  const banner = formBannerMessage(result.error, FORM_FIELDS);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <StepCard step={2} title="Check the pieces" description="Choose what belongs to this outfit.">
        <AnalysisReview selection={selection} />
      </StepCard>

      <StepCard step={3} title="Name your outfit">
        <div className="space-y-4">
          {banner && <FormAlert message={banner} />}
          <FormField label="Outfit name" placeholder="e.g. Sunday brunch" registration={register("name")} error={errors.name?.message} />
          <FormField
            label="Occasion (optional)"
            placeholder="e.g. Weekend, work"
            registration={register("occasion")}
            error={errors.occasion?.message}
          />
          <div className="sm:w-56">
            <SubmitButton isLoading={result.isLoading} loadingLabel="Saving...">
              <Save className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Save outfit
            </SubmitButton>
          </div>
        </div>
      </StepCard>
    </form>
  );
}
