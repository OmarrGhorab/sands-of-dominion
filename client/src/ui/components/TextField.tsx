import type { JSX } from "preact";
import { useId } from "preact/hooks";

interface TextFieldProps {
  label: string;
  hideLabel?: boolean;
  value: string;
  onInput: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  maxLength?: number;
  /** Hides what is typed. */
  secret?: boolean;
  autoComplete?: string;
  /** Codes, seeds and addresses read left to right in every language. */
  latin?: boolean;
  error?: string | undefined;
  autoFocus?: boolean;
}

export function TextField({ label, hideLabel, value, onInput, onSubmit, placeholder, maxLength, secret, autoComplete = "off", latin, error, autoFocus }: TextFieldProps): JSX.Element {
  const id = useId();
  return (
    <div class="sod-field">
      <label for={id} class={hideLabel ? "sod-hidden" : "sod-field-label"}>{label}</label>
      <input id={id} class="sod-input" {...(secret ? { type: "password" as const } : { type: "text" as const })} value={value} placeholder={placeholder} maxLength={maxLength} autocomplete={autoComplete} spellcheck={false} dir={latin ? "ltr" : "auto"} data-autofocus={autoFocus || undefined}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} onInput={(event) => onInput(event.currentTarget.value)}
        onKeyDown={(event) => { if (event.key === "Enter") onSubmit?.(); if (event.key !== "Escape") event.stopPropagation(); }} />
      {error && <span id={`${id}-error`} class="sod-field-error" role="alert">{error}</span>}
    </div>
  );
}
