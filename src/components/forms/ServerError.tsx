import { useEffect } from "react";
import { showToast } from "@/lib/toast";

interface ServerErrorProps {
  message?: string | null;
}

/** Why the last submit of this form was refused, as a toast (the form keeps what was typed). */
export function ServerError({ message }: ServerErrorProps) {
  useEffect(() => {
    if (message) showToast({ tone: "error", text: message });
  }, [message]);

  return null;
}
