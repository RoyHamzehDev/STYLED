import { useEffect, useId, useMemo, type ReactNode } from "react";
import { Camera, CircleAlert, ImageUp, Lock, X } from "lucide-react";
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGE_MB, validateImageFile } from "../utils/imageFile";

type PhotoCaptureProps = {
  file: File | null;
  onChange: (file: File | null) => void;
  onInvalid: (message: string) => void;
  /** "user" = front camera (selfie), "environment" = back camera (photo of clothes) */
  camera: "user" | "environment";
  cameraLabel: string;
  /** Explains who can see the photo */
  privacyNote: ReactNode;
  error?: string;
  disabled?: boolean;
};

// A file input styled as a button. On phones, capture= opens the camera directly;
// desktops ignore it and show the normal file dialog.
function FileButton({
  label,
  icon,
  capture,
  disabled,
  describedBy,
  onFile,
  className,
}: {
  label: string;
  icon: ReactNode;
  capture?: "user" | "environment";
  disabled?: boolean;
  describedBy?: string;
  onFile: (file: File | undefined) => void;
  className: string;
}) {
  return (
    <label
      className={`${className} cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent-strong has-disabled:cursor-not-allowed has-disabled:opacity-50`}
    >
      <input
        type="file"
        accept={ACCEPTED_IMAGE_TYPES.join(",")}
        capture={capture}
        disabled={disabled}
        aria-describedby={describedBy}
        // Reset the value so picking the same file again still fires onChange
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
        className="sr-only"
      />
      {icon}
      {label}
    </label>
  );
}

const PRIMARY =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-control bg-accent px-5 py-2.5 text-sm font-medium text-on-accent shadow-sm transition-colors duration-200 hover:bg-accent-hover";
const SECONDARY =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-border bg-background px-5 py-2.5 text-sm font-medium text-ink transition-colors duration-200 hover:border-border-strong hover:bg-surface";

/**
 * Picks a PRIVATE photo (Daily Look selfie, outfit photo): camera on phones or upload, then a
 * preview. The file stays in the browser until the user analyses or saves it.
 */
export function PhotoCapture({ file, onChange, onInvalid, camera, cameraLabel, privacyNote, error, disabled }: PhotoCaptureProps) {
  const noteId = useId();
  const errorId = useId();
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  // Free the preview's memory when the file changes or the component unmounts
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const pick = (picked: File | undefined) => {
    if (!picked) return;
    const invalid = validateImageFile(picked);
    if (invalid) onInvalid(invalid);
    else onChange(picked);
  };

  const icon = (Icon: typeof Camera) => <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />;
  const describedBy = [noteId, error ? errorId : ""].filter(Boolean).join(" ");

  return (
    <div>
      {preview ? (
        <div className="relative overflow-hidden rounded-card border border-border bg-surface">
          <img src={preview} alt="Your photo" className="mx-auto max-h-[28rem] w-full object-contain" />
          {!disabled && (
            <button
              type="button"
              onClick={() => onChange(null)}
              aria-label="Remove photo"
              className="absolute top-2 right-2 flex size-10 items-center justify-center rounded-full bg-background/95 text-ink-muted shadow-sm ring-1 ring-border transition-colors duration-200 hover:bg-danger-soft hover:text-danger"
            >
              <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      ) : (
        <div
          className={`flex flex-col items-center rounded-card border-2 border-dashed px-6 py-10 text-center ${
            error ? "border-danger bg-danger-soft" : "border-border-strong bg-surface"
          }`}
        >
          <span className="flex size-14 items-center justify-center rounded-full bg-background text-accent-strong shadow-sm ring-1 ring-border">
            <Camera className="size-6" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <p className="mt-4 text-sm text-ink-muted">JPEG, PNG or WebP, up to {MAX_IMAGE_MB}MB</p>
          <div className="mt-5 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            {/* The camera button only on touch devices (pointer-coarse), where capture= opens the camera */}
            <FileButton
              label={cameraLabel}
              icon={icon(Camera)}
              capture={camera}
              disabled={disabled}
              describedBy={describedBy}
              onFile={pick}
              className={`${PRIMARY} hidden pointer-coarse:inline-flex`}
            />
            <FileButton
              label="Upload a photo"
              icon={icon(ImageUp)}
              disabled={disabled}
              describedBy={describedBy}
              onFile={pick}
              className={`${SECONDARY} pointer-fine:border-accent pointer-fine:bg-accent pointer-fine:text-on-accent pointer-fine:hover:bg-accent-hover`}
            />
          </div>
        </div>
      )}

      {preview && !disabled && (
        <FileButton label="Choose another photo" icon={icon(ImageUp)} onFile={pick} className={`${SECONDARY} mt-3`} />
      )}

      {error && (
        <p id={errorId} className="mt-2 flex items-center gap-1.5 text-sm text-danger">
          <CircleAlert className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {error}
        </p>
      )}

      <p id={noteId} className="mt-3 flex items-start gap-2 rounded-control bg-surface px-3 py-2.5 text-sm text-ink-muted">
        <Lock className="mt-0.5 size-4 shrink-0 text-accent-strong" strokeWidth={1.75} aria-hidden="true" />
        <span>{privacyNote}</span>
      </p>
    </div>
  );
}
