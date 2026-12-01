import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate } from "react-router";
import { CATEGORIES, COLORS, CreateItemSchema, SEASONS, STYLES, type CreateItemDto } from "@styled/shared";
import { useTagItemMutation } from "../api/aiApi";
import { getErrorMessage, getFieldErrors } from "../api/errors";
import { useCreateItemMutation, useUpdateItemMutation } from "../api/itemsApi";
import type { ClothingItem } from "../api/types";
import { useUploadImageMutation } from "../api/uploadsApi";
import { BUTTON_SECONDARY } from "../utils/buttons";
import { COLOR_SWATCHES } from "../utils/colors";
import { applyFieldErrors, formBannerMessage } from "../utils/formErrors";
import { AutoFillPanel } from "./AutoFillPanel";
import { ChipSelect } from "./ChipSelect";
import { FormAlert } from "./FormAlert";
import { FormField } from "./FormField";
import { ImagePicker } from "./ImagePicker";
import { SubmitButton } from "./SubmitButton";

// The shared schema without imageUrl: the URL only exists after the upload,
// which happens after validation. The photo is checked separately below,
// and the server still validates the complete object with CreateItemSchema.
const ItemFormSchema = CreateItemSchema.omit({ imageUrl: true });
type ItemFormValues = Omit<CreateItemDto, "imageUrl">;

const FORM_FIELDS = ["name", "category", "styles", "colors", "seasons"] as const;

// Adds the value if missing, removes it if present (for multi-select chips).
function toggle<T>(list: T[] | undefined, value: T): T[] {
  const current = list ?? [];
  return current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
}

// Used for both create (no `item`) and edit (`item` given).
export function ItemForm({ item }: { item?: ClothingItem }) {
  const navigate = useNavigate();
  const [uploadImage, uploadResult] = useUploadImageMutation();
  const [createItem] = useCreateItemMutation();
  const [updateItem] = useUpdateItemMutation();
  const [tagItem] = useTagItemMutation();
  // Auto-fill state: which step runs, its error, and the AI's confidence once it filled the form
  const [autoFill, setAutoFill] = useState<{ step: "upload" | "analyse" | null; error?: string; confidence: number | null }>({
    step: null,
    confidence: null,
  });
  // The error of the last failed request (upload or save), shown in the banner
  const [requestError, setRequestError] = useState<unknown>(null);

  const [file, setFile] = useState<File | null>(null);
  const [imageError, setImageError] = useState<string>();
  // Remembers the uploaded URL for the current file, so if saving fails
  // and the user retries, we don't upload the same image twice.
  const [uploaded, setUploaded] = useState<{ file: File; url: string } | null>(null);

  // A local blob: URL lets us preview the picked file before it's uploaded.
  const filePreview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  // Free the blob URL's memory when the file changes or the form unmounts.
  useEffect(() => () => void (filePreview && URL.revokeObjectURL(filePreview)), [filePreview]);

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
    // Explicit type: defaultValues may leave category empty (create mode),
    // but the submitted values are always complete once validation passes.
  } = useForm<ItemFormValues>({
    resolver: zodResolver(ItemFormSchema),
    defaultValues: {
      name: item?.name ?? "",
      category: item?.category,
      styles: item?.styles ?? [],
      colors: item?.colors ?? [],
      seasons: item?.seasons ?? [],
    },
  });

  /**
   * The photo's URL: the saved one, or the picked file uploaded once (cached in `uploaded`,
   * so auto-fill + save, or a retry after a failed save, never upload the same file twice).
   */
  const getImageUrl = async (): Promise<string | null> => {
    if (!file) return item?.imageUrl ?? null;
    if (uploaded?.file === file) return uploaded.url;
    const url = await uploadImage(file).unwrap();
    setUploaded({ file, url });
    return url;
  };

  // "Auto-fill with AI": upload the photo if needed, ask the AI, pre-fill the fields.
  // Values the AI isn't sure about (no category, empty lists) leave the field as it was.
  const runAutoFill = async () => {
    try {
      setAutoFill({ step: file && uploaded?.file !== file ? "upload" : "analyse", confidence: null });
      const imageUrl = await getImageUrl();
      if (!imageUrl) return;
      setAutoFill({ step: "analyse", confidence: null });
      const suggestion = await tagItem(imageUrl).unwrap();

      const options = { shouldValidate: true, shouldDirty: true };
      if (suggestion.name) setValue("name", suggestion.name, options);
      if (suggestion.category) setValue("category", suggestion.category, options);
      if (suggestion.colors.length) setValue("colors", suggestion.colors, options);
      if (suggestion.styles.length) setValue("styles", suggestion.styles, options);
      if (suggestion.seasons.length) setValue("seasons", suggestion.seasons, options);
      setAutoFill({ step: null, confidence: suggestion.confidence });
    } catch (error) {
      setAutoFill({ step: null, confidence: null, error: getErrorMessage(error) });
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    if (!file && !item) {
      setImageError("Please add a photo of the item.");
      return;
    }
    setRequestError(null);

    try {
      // 1. Upload the new photo if one was picked (edit mode can keep the old one, or none).
      const imageUrl = await getImageUrl();

      // 2. Create or update the item. A photo-less item that still has no photo sends no imageUrl.
      const dto = imageUrl ? { ...values, imageUrl } : values;
      if (item) await updateItem({ id: item.id, dto }).unwrap();
      else await createItem(dto).unwrap();

      navigate("/wardrobe");
    } catch (error) {
      // Server validation errors go under their fields; anything else shows in the banner.
      setRequestError(error);
      // 400 from the server: each message under its field (the photo has its own error slot)
      applyFieldErrors(error, setError, FORM_FIELDS);
      const imageError = getFieldErrors(error).find((e) => e.field === "imageUrl");
      if (imageError) setImageError(imageError.message);
    }
  });

  const bannerMessage = formBannerMessage(requestError, [...FORM_FIELDS, "imageUrl"]);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-7">
      {bannerMessage && <FormAlert message={bannerMessage} />}

      <ImagePicker
        previewUrl={filePreview ?? item?.imageUrl ?? null}
        disabled={isSubmitting || autoFill.step !== null}
        onFileSelected={(picked) => {
          setFile(picked);
          setImageError(undefined);
          setAutoFill({ step: null, confidence: null });
        }}
        onInvalidFile={setImageError}
        error={imageError}
      />

      {item && !item.imageUrl && !file && (
        <p className="-mt-4 text-sm text-ink-muted sm:max-w-sm">
          This item doesn't have a photo yet. Add one so it's easy to recognise, and let the AI check its details.
        </p>
      )}

      <AutoFillPanel
        canRun={Boolean(file ?? item?.imageUrl)}
        isRunning={autoFill.step !== null}
        step={autoFill.step}
        errorMessage={autoFill.error}
        filledConfidence={autoFill.confidence}
        onRun={() => void runAutoFill()}
      />

      <FormField label="Name" placeholder="e.g. White linen shirt" registration={register("name")} error={errors.name?.message} />

      {/* Controller connects custom inputs (our chips) to React Hook Form. */}
      <Controller
        control={control}
        name="category"
        render={({ field }) => (
          <ChipSelect
            label="Category"
            options={CATEGORIES}
            selected={field.value ? [field.value] : []}
            onToggle={field.onChange}
            // Zod's default enum message lists every option, so show a friendlier one.
            error={errors.category && "Pick a category"}
          />
        )}
      />
      <Controller
        control={control}
        name="colors"
        render={({ field }) => (
          <ChipSelect
            label="Colors"
            options={COLORS}
            selected={field.value ?? []}
            onToggle={(color) => field.onChange(toggle(field.value, color))}
            swatches={COLOR_SWATCHES}
            error={errors.colors?.message}
          />
        )}
      />
      <Controller
        control={control}
        name="styles"
        render={({ field }) => (
          <ChipSelect
            label="Styles"
            options={STYLES}
            selected={field.value ?? []}
            onToggle={(style) => field.onChange(toggle(field.value, style))}
            error={errors.styles?.message}
          />
        )}
      />
      <Controller
        control={control}
        name="seasons"
        render={({ field }) => (
          <ChipSelect
            label="Seasons"
            options={SEASONS}
            selected={field.value ?? []}
            onToggle={(season) => field.onChange(toggle(field.value, season))}
            error={errors.seasons?.message}
          />
        )}
      />

      <div className="flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:justify-end">
        <Link to="/wardrobe" className={BUTTON_SECONDARY}>
          Cancel
        </Link>
        <div className="sm:w-48">
          {/* isSubmitting stays true for the whole async onSubmit (upload + save). */}
          <SubmitButton
            isLoading={isSubmitting}
            loadingLabel={uploadResult.isLoading ? "Uploading image..." : "Saving..."}
          >
            {item ? "Save changes" : "Add item"}
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
