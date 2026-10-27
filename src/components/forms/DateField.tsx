import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { DatePicker } from "@/components/ui/date-picker";

interface FieldProps {
  id: string;
  name?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: ReactNode;
}

/** Label, picker and the error (or a hint) under it: the FormField layout for a picker. */
function Field({ id, label, error, hint, children }: FieldProps & { children: (errorId?: string) => ReactNode }) {
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label text-[13px] font-semibold">
        {label}
      </label>
      {children(errorId)}
      {error ? (
        <p id={errorId} className="text-danger flex items-center gap-1 text-xs font-medium">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      ) : (
        hint
      )}
    </div>
  );
}

export function DateField(props: FieldProps & { clearable?: boolean }) {
  const { id, name, value, onChange, error, clearable } = props;
  return (
    <Field {...props}>
      {(errorId) => (
        <DatePicker
          id={id}
          name={name ?? id}
          value={value}
          onChange={onChange}
          invalid={Boolean(error)}
          clearable={clearable}
          aria-describedby={errorId}
        />
      )}
    </Field>
  );
}
