import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { primaryButton } from "@/lib/ui";
import { cn } from "@/lib/utils";

interface SubmitButtonProps {
  /** True while the form's native POST is in flight (see useSubmitting). */
  pending: boolean;
  pendingText: string;
  icon: ReactNode;
  children: ReactNode;
  /** Extra classes, e.g. a full-width button on the sign-in card. */
  className?: string;
}

export function SubmitButton({ pending, pendingText, icon, children, className }: SubmitButtonProps) {
  return (
    <Button type="submit" disabled={pending} className={cn(primaryButton, "h-11 w-full sm:w-fit sm:px-8", className)}>
      {pending ? (
        <span className="flex items-center gap-2">
          <span className="size-4 animate-spin rounded-full border-2 border-current/30 border-t-current" />
          {pendingText}
        </span>
      ) : (
        <span className="flex items-center gap-2">
          {children}
          {icon}
        </span>
      )}
    </Button>
  );
}
