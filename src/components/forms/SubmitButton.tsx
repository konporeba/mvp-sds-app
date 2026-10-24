import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

interface SubmitButtonProps {
  /** True while the form's native POST is in flight (see useSubmitting). */
  pending: boolean;
  pendingText: string;
  icon: ReactNode;
  children: ReactNode;
}

export function SubmitButton({ pending, pendingText, icon, children }: SubmitButtonProps) {
  return (
    <Button
      type="submit"
      disabled={pending}
      className="bg-grad h-12 w-full rounded-lg text-[15px] font-semibold hover:brightness-105"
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
