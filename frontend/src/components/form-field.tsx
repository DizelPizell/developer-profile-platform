import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ReactNode } from "react";

// A labelled text field with a hint, a character counter and an error line
// (DESIGN.md, cabinet). maxLength mirrors the API limit; the API stays the
// source of truth.
export function FormField({
  id,
  label,
  badge,
  required = false,
  hint,
  placeholder,
  value,
  maxLength,
  error,
  invalid = false,
  readOnly = false,
  multiline = false,
  counter = true,
  onChange,
}: {
  id: string;
  label: string;
  /** Next to the label, not part of the field's name. */
  badge?: ReactNode;
  /** Marks the label with "*"; the field itself is not required for saving. */
  required?: boolean;
  hint: ReactNode;
  placeholder?: string;
  value: string;
  maxLength: number;
  /** Shown under the field; also marks it invalid. */
  error?: string;
  /** Marks the field invalid without its own message. */
  invalid?: boolean;
  readOnly?: boolean;
  multiline?: boolean;
  /** «N / limit» under the field; contact fields have none (profile-contacts.png). */
  counter?: boolean;
  onChange: (value: string) => void;
}) {
  const hintId = `${id}-hint`;
  const countId = `${id}-count`;
  const errorId = `${id}-error`;
  const control = {
    id,
    value,
    maxLength,
    placeholder,
    readOnly,
    "aria-invalid": invalid || error !== undefined ? true : undefined,
    "aria-describedby": [hintId, counter ? countId : null, error !== undefined ? errorId : null]
      .filter(Boolean)
      .join(" "),
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor={id} className="uppercase">
          {label}
          {required && <span aria-hidden="true">*</span>}
        </Label>
        {badge}
      </div>
      {multiline ? (
        <Textarea {...control} rows={6} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <Input {...control} type="text" onChange={(event) => onChange(event.target.value)} />
      )}
      <div className="flex justify-between gap-4 text-sm text-text-muted">
        <p id={hintId} className="min-w-0">{hint}</p>
        {counter && (
          <p id={countId} className="shrink-0 tabular-nums">
            {value.length} / {maxLength}
          </p>
        )}
      </div>
      {error !== undefined && (
        <p id={errorId} className="text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}
