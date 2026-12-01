import { useEffect, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from "react-router";
import { CircleAlert, CircleCheck } from "lucide-react";
import { CreateOutfitSchema, type CreateOutfitDto } from "@styled/shared";
import type { Outfit } from "../api/types";
import { useCreateOutfitMutation, useUpdateOutfitMutation } from "../api/outfitsApi";
import { BUTTON_PRIMARY } from "../utils/buttons";
import { applyFieldErrors, formBannerMessage } from "../utils/formErrors";
import { FormAlert } from "./FormAlert";
import { FormField } from "./FormField";
import { SubmitButton } from "./SubmitButton";

const REDIRECT_DELAY_MS = 1200;
const FORM_FIELDS = ["name", "occasion", "itemIds"] as const;

type SaveOutfitFormProps = {
  selectedIds: number[];
  canSave: boolean; // selectCanSave: 1 to 10 items picked
  outfit?: Outfit; // given = edit mode (PATCH), missing = create (POST)
};

export function SaveOutfitForm({ selectedIds, canSave, outfit }: SaveOutfitFormProps) {
  const navigate = useNavigate();
  const [createOutfit, createResult] = useCreateOutfitMutation();
  const [updateOutfit, updateResult] = useUpdateOutfitMutation();
  const mutation = outfit ? updateResult : createResult;
  // Where to go after saving: the edited outfit, or the list for a new one.
  const [redirectTo, setRedirectTo] = useState<string | null>(null);

  // CreateOutfitSchema works for both modes: in edit mode we also send all three fields.
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(CreateOutfitSchema),
    defaultValues: { name: outfit?.name ?? "", occasion: outfit?.occasion ?? "", itemIds: [] as number[] },
  });

  // After saving: show the success message briefly, then navigate.
  useEffect(() => {
    if (!redirectTo) return;
    const timer = setTimeout(() => navigate(redirectTo), REDIRECT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [redirectTo, navigate]);

  const save = async (dto: CreateOutfitDto) => {
    try {
      if (outfit) {
        // Empty occasion -> null clears it on the server.
        await updateOutfit({ id: outfit.id, dto: { ...dto, occasion: dto.occasion || null } }).unwrap();
        setRedirectTo(`/outfits/${outfit.id}`);
      } else {
        await createOutfit({ ...dto, occasion: dto.occasion || undefined }).unwrap();
        setRedirectTo("/outfits");
      }
    } catch (error) {
      // 400: messages under their fields; anything else in the banner (from mutation.error)
      applyFieldErrors(error, setError, FORM_FIELDS);
    }
  };

  // itemIds aren't typed into an input: they come from the builder. We copy them into
  // the form right before validating, so CreateOutfitSchema checks all three fields.
  const onSubmit = (e: FormEvent) => {
    setValue("itemIds", selectedIds);
    return handleSubmit(save)(e);
  };

  const bannerMessage = formBannerMessage(mutation.error, FORM_FIELDS);

  if (redirectTo) {
    return (
      <p role="status" className="flex items-center gap-2 rounded-control bg-success-soft px-4 py-3 text-sm font-medium text-success ring-1 ring-success/20">
        <CircleCheck className="size-5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        Outfit saved! Taking you there...
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {bannerMessage && <FormAlert message={bannerMessage} />}
      <FormField label="Outfit name" placeholder="e.g. Friday casual" registration={register("name")} error={errors.name?.message} />
      <FormField
        label="Occasion (optional)"
        placeholder="e.g. Work, date night"
        registration={register("occasion")}
        error={errors.occasion?.message}
      />
      {errors.itemIds && (
        <p className="flex items-center gap-1.5 text-sm text-danger">
          <CircleAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {errors.itemIds.message}
        </p>
      )}
      {!canSave ? (
        // Disabled until the selection is valid (at least one item).
        <button type="button" disabled className={`${BUTTON_PRIMARY} w-full`}>
          Select items to save
        </button>
      ) : (
        <SubmitButton isLoading={mutation.isLoading} loadingLabel="Saving...">
          {outfit ? "Save changes" : "Save outfit"}
        </SubmitButton>
      )}
    </form>
  );
}
