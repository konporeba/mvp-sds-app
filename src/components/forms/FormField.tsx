import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const inputBase =
  "h-[46px] w-full rounded-md border bg-input-bg px-3.5 text-[15px] text-foreground placeholder:text-muted-foreground/70 transition-colors focus:outline-none focus:ring-2";

interface FormFieldProps {
  id: string;
  name?: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  error?: string;
  hint?: ReactNode;
  icon?: ReactNode;
  endContent?: ReactNode;
}

export function FormField({
  id,
  name,
  label,
  type = "text",
  value,
  onChange,
  placeholder,
  autoComplete,
  error,
  hint,
  icon,
  endContent,
}: FormFieldProps) {
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-label text-[13px] font-semibold">
        {label}
      </label>
      <div className="relative">
        {icon && (
          <span className="text-muted-foreground absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 [&_svg]:size-[18px]">
            {icon}
          </span>
        )}
        <input
          id={id}
          name={name ?? id}
          type={type}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            inputBase,
            icon && "pl-[42px]",
            endContent && "pr-12",
            error ? "border-danger focus:ring-danger/40" : "border-input focus:ring-ring/40",
          )}
        />
        {endContent}
      </div>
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
