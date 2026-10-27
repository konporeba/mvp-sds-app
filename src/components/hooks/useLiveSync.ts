import { createBrowserClient, parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import { REALTIME_SUBSCRIBE_STATES, type SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeConfig } from "@/types";

const POLL_CONNECTED_MS = 30_000;
const POLL_DISCONNECTED_MS = 10_000;
const DEBOUNCE_MS = 150;
const STALE_AFTER_MS = 60_000;
const LIVE_TABLES = ["participant_moves", "attendance_marks"] as const;
// Set by public/sw.js on an answer from its cache (the network failed or was too slow).
const OFFLINE_HEADER = "X-SDS-Offline";

interface Options<T> {
  /** The JSON read model to refetch. */
  fetchUrl: string;
  /** From the page; null polls only. */
  realtime: RealtimeConfig | null;
  /** Receives fresh data and when its request started (so the caller can discard a response that predates a write). */
  onData: (data: T, startedAt: number) => void;
  onUnauthorized: () => void;
}

/**
 * Keeps an island's data fresh. Realtime change events are only a signal: any event refetches
 * `fetchUrl` (debounced). A slow poll while the tab is visible, a refetch when the tab returns
 * and on every (re)subscribe cover a dropped socket. `stale` turns true when nothing has
 * synced for 60 s, or at once when the service worker answers from its cache (`onData` still
 * gets that copy). Failed refetches are ignored: the screen keeps what it has.
 *
 * The browser client reads the same auth cookies as the server but never refreshes the session
 * itself (the server does that on every refetch); after each refetch it hands the cookie's
 * access token to the socket, or the socket would be dropped when the first token expires.
 */
export function useLiveSync<T>({ fetchUrl, realtime, onData, onUnauthorized }: Options<T>) {
  const handlers = useRef({ onData, onUnauthorized });
  useEffect(() => {
    handlers.current = { onData, onUnauthorized };
  });
  const controller = useRef<AbortController | null>(null);
  const lastSync = useRef(0);
  // The last answer came from the service worker's cache: offline, however recent the last sync.
  const offline = useRef(false);
  const client = useRef<SupabaseClient | null>(null);
  const [connected, setConnected] = useState(false);
  const [stale, setStale] = useState(false);

  const refresh = useCallback(async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    const startedAt = Date.now();
    try {
      const response = await fetch(fetchUrl, { signal: current.signal });
      if (response.status === 401) {
        handlers.current.onUnauthorized();
        return;
      }
      if (!response.ok) return;
      const json = (await response.json()) as T;
      if (response.headers.has(OFFLINE_HEADER)) {
        // The service worker's saved copy: the caller may show it (it drops one older than its
        // own data), but nothing has synced, so the screen says it is offline right away.
        offline.current = true;
        setStale(true);
        handlers.current.onData(json, startedAt);
        return;
      }
      lastSync.current = Date.now();
      offline.current = false;
      setStale(false);
      handlers.current.onData(json, startedAt);
      // The refetch went through the server, which refreshed the cookies if needed.
      const session = await client.current?.auth.getSession();
      if (session?.data.session) await client.current?.realtime.setAuth(session.data.session.access_token);
    } catch {
      // Offline or aborted: keep the last data.
    }
  }, [fetchUrl]);

  // The socket: change events trigger a debounced refetch.
  useEffect(() => {
    if (!realtime) return;
    const supabase = createBrowserClient(realtime.url, realtime.key, {
      auth: { autoRefreshToken: false },
      cookies: {
        getAll: () => parseCookieHeader(document.cookie),
        setAll: (cookies) => {
          for (const { name, value, options } of cookies) {
            document.cookie = serializeCookieHeader(name, value, options);
          }
        },
      },
    });
    client.current = supabase;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const signal = () => {
      // A hidden tab refetches when it becomes visible again; no need to spend data on it now.
      if (document.hidden) return;
      clearTimeout(debounce);
      debounce = setTimeout(() => void refresh(), DEBOUNCE_MS);
    };
    let channel = supabase.channel(`live:${fetchUrl}`);
    for (const table of LIVE_TABLES) {
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, signal);
    }
    channel.subscribe((status) => {
      const subscribed = status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED;
      setConnected(subscribed);
      // Events may have been missed while the socket was down.
      if (subscribed) signal();
    });
    return () => {
      clearTimeout(debounce);
      setConnected(false);
      void supabase.removeChannel(channel);
      client.current = null;
    };
  }, [realtime, fetchUrl, refresh]);

  // The safety net: a slow poll, and an immediate refetch when the tab becomes visible.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const start = () => {
      stop();
      timer = setInterval(() => void refresh(), connected ? POLL_CONNECTED_MS : POLL_DISCONNECTED_MS);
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
  }, [refresh, connected]);

  // Staleness is judged on a timer, so it shows even when no request returns.
  useEffect(() => {
    lastSync.current = Date.now();
    const timer = setInterval(() => {
      if (!document.hidden) setStale(offline.current || Date.now() - lastSync.current > STALE_AFTER_MS);
    }, 5_000);
    return () => {
      clearInterval(timer);
    };
  }, []);

  return { refresh, stale };
}
