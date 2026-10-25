import { useCallback, useEffect, useRef } from "react";
import type { WorkshopAttendance } from "@/types";

const INTERVAL_MS = 10_000;

interface Options {
  roomId: string;
  /** Receives fresh data and when its request started (so the caller can discard a response that predates a write). */
  onData: (data: WorkshopAttendance, startedAt: number) => void;
  onUnauthorized: () => void;
}

/**
 * Refetches the workshop's attendance every 10 s while the tab is visible, and at once when it
 * becomes visible again. Failed polls are ignored: the screen keeps what it has.
 */
export function useAttendancePolling({ roomId, onData, onUnauthorized }: Options) {
  const handlers = useRef({ onData, onUnauthorized });
  useEffect(() => {
    handlers.current = { onData, onUnauthorized };
  });
  const controller = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    const startedAt = Date.now();
    try {
      const response = await fetch(`/api/attendance?roomId=${encodeURIComponent(roomId)}`, {
        signal: current.signal,
      });
      if (response.status === 401) {
        handlers.current.onUnauthorized();
        return;
      }
      if (!response.ok) return;
      handlers.current.onData((await response.json()) as WorkshopAttendance, startedAt);
    } catch {
      // Offline or aborted: keep the last data.
    }
  }, [roomId]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      stop();
      timer = setInterval(() => void refresh(), INTERVAL_MS);
    };
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        void refresh();
        start();
      }
    };

    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      controller.current?.abort();
    };
  }, [refresh]);

  return refresh;
}
