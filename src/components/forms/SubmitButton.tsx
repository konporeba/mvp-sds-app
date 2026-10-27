import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SubmitButtonProps {
  /** True while the form's native POST is in flight (see useSubmitting). */
  pending: boolean;
  pendingText: string;
  icon: ReactNode;
  children: ReactNode;
  /** Extra classes, e.g. a narrower button in a dense layout. */
  className?: string;
}

export function SubmitButton({ pending, pendingText, icon, children, className }: SubmitButtonProps) {
  return (
    <Button
      type="submit"
      disabled={pending}
      className={cn("bg-grad h-12 w-full rounded-lg text-[15px] font-semibold hover:brightness-105", className)}
    >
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
