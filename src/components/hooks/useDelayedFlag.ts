import { useEffect, useState } from "react";

/**
 * True once `value` has stayed true for `delayMs`; false again as soon as it turns false. For a
 * notice about a state that usually passes in a moment (a tap on its way to the server), so it
 * shows only when the state lasts and does not flash, shifting the layout, every time.
 */
export function useDelayedFlag(value: boolean, delayMs: number) {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!value) return;
    const timer = setTimeout(() => {
      setElapsed(true);
    }, delayMs);
    return () => {
      clearTimeout(timer);
      setElapsed(false);
    };
  }, [value, delayMs]);
  return value && elapsed;
}
