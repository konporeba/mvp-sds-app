import { useEffect, useState } from "react";
import { facilityClock } from "@/lib/activity-hours";

const TICK_MS = 30_000;

/**
 * The facility's weekday and "HH:MM", kept current. It starts from `initialIso` (when the server
 * rendered the page), so the first render matches the server's; the device clock takes over at once.
 */
export function useFacilityClock(initialIso: string) {
  const [clock, setClock] = useState(() => facilityClock(new Date(initialIso)));
  useEffect(() => {
    const tick = () => {
      const next = facilityClock();
      setClock((prev) => (prev.weekday === next.weekday && prev.time === next.time ? prev : next));
    };
    tick();
    const timer = setInterval(tick, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return clock;
}
