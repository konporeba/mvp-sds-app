import { ChevronDown, CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

interface SelectFieldProps {
  id: string;
  name?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  error?: string;
}

export function SelectField({ id, name, label, value, onChange, options, error }: SelectFieldProps) {
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label text-[13px] font-semibold">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          name={name ?? id}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            "bg-input-bg text-foreground h-[46px] w-full appearance-none rounded-md border px-3.5 pr-10 text-[15px] transition-colors focus:ring-2 focus:outline-none",
            error ? "border-danger focus:ring-danger/40" : "border-input focus:ring-ring/40",
          )}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="text-muted-foreground pointer-events-none absolute top-1/2 right-3.5 size-[18px] -translate-y-1/2"
          aria-hidden="true"
        />
      </div>
      {error && (
        <p id={errorId} className="text-danger flex items-center gap-1 text-xs font-medium">
          <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}
