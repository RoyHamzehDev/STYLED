import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { UpdateOutfitSchema, type UpdateOutfitDto } from "@styled/shared";
import type { Outfit } from "../api/types";
import { useUpdateOutfitMutation } from "../api/outfitsApi";
import { BUTTON_SECONDARY } from "../utils/buttons";
import { applyFieldErrors, formBannerMessage } from "../utils/formErrors";

const FORM_FIELDS = ["name", "occasion"] as const;
import { FormAlert } from "./FormAlert";
import { FormField } from "./FormField";
import { SubmitButton } from "./SubmitButton";

type OutfitInfoFormProps = {
  outfit: Outfit;
  onDone: () => void;
};

// Inline editing of an outfit's name and occasion on the details page.
export function OutfitInfoForm({ outfit, onDone }: OutfitInfoFormProps) {
  const [updateOutfit, updateResult] = useUpdateOutfitMutation();

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(UpdateOutfitSchema),
    defaultValues: { name: outfit.name, occasion: outfit.occasion ?? "" },
  });

  const onSubmit = handleSubmit((dto: UpdateOutfitDto) => {
    // An emptied occasion is sent as null, which tells the server to clear it.
    updateOutfit({ id: outfit.id, dto: { name: dto.name, occasion: dto.occasion || null } })
      .unwrap()
      .then(onDone)
      .catch((error: unknown) => applyFieldErrors(error, setError, FORM_FIELDS)); // others: banner below
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formBannerMessage(updateResult.error, FORM_FIELDS) && <FormAlert message={formBannerMessage(updateResult.error, FORM_FIELDS)!} />}
      <FormField label="Name" registration={register("name")} error={errors.name?.message} />
      <FormField
        label="Occasion"
        placeholder="Leave empty to remove it"
        registration={register("occasion")}
        error={errors.occasion?.message}
      />
      <div className="flex gap-2 pt-2 sm:justify-end">
        <button type="button" onClick={onDone} disabled={updateResult.isLoading} className={`${BUTTON_SECONDARY} flex-1 sm:flex-none`}>
          Cancel
        </button>
        <div className="flex-1 sm:w-40 sm:flex-none">
          <SubmitButton isLoading={updateResult.isLoading} loadingLabel="Saving...">
            Save
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
