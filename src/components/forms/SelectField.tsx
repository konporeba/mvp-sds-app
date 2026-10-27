import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Select } from "@/components/ui/select";

interface SelectFieldProps {
  id: string;
  name?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  error?: string;
  hint?: ReactNode;
}

export function SelectField({ id, name, label, value, onChange, options, error, hint }: SelectFieldProps) {
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label text-[13px] font-semibold">
        {label}
      </label>
      <Select
        id={id}
        name={name ?? id}
        value={value}
        onChange={onChange}
        options={options}
        invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
      />
      {!error && hint}
      {error && (
        <p id={errorId} className="text-danger flex items-center gap-1 text-xs font-medium">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}
