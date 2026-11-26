import { useCallback, useEffect, useRef, useState } from "react";
import {
  createQueue,
  openStore,
  sendQueued,
  type NewQueueItem,
  type Queue,
  type QueueItem,
  type RunResult,
} from "@/lib/offline-queue";

const RETRY_MS = 15_000;
const LOCK_NAME = "sds-write-queue";

interface Options {
  /** The signed-in user: only this user's items are sent. */
  userId: string;
  /** Called after a run in which the server stored or refused at least one item. */
  onFlushed: () => void;
}

/**
 * The on-device write queue behind the attendance and move buttons. `enqueue` stores a tap and
 * starts sending; items are sent in tap order whenever there is a connection (on mount, on
 * `online`, when the tab returns, after every tap, and every 15 s while something waits).
 * A 401 pauses sending (`paused`) until a later run gets through, for example after the person
 * signs in again; items of another user stay put (`foreign`) and are never sent.
 */
export function useWriteQueue({ userId, onFlushed }: Options) {
  const queue = useRef<Queue | null>(null);
  const ready = useRef<Promise<Queue> | null>(null);
  const flushed = useRef(onFlushed);
  useEffect(() => {
    flushed.current = onFlushed;
  });
  const [items, setItems] = useState<QueueItem[]>([]);
  const [durable, setDurable] = useState(true);
  const [paused, setPaused] = useState(false);
  const [sending, setSending] = useState(false);
  const pausedRef = useRef(false);

  const open = useCallback(() => {
    ready.current ??= openStore().then(({ store, durable: isDurable }) => {
      queue.current = createQueue(store);
      setDurable(isDurable);
      return queue.current;
    });
    return ready.current;
  }, []);

  const reload = useCallback(async () => {
    setItems(await (await open()).list());
  }, [open]);

  const flush = useCallback(async () => {
    const q = await open();
    const attempt = async (): Promise<RunResult | undefined> => {
      setSending(true);
      try {
        return await q.run((item) => sendQueued(item), userId);
      } finally {
        setSending(false);
      }
    };
    // Two tabs share one IndexedDB: only one of them sends at a time.
    // (Web Locks are missing from older browsers.)
    const locks = (navigator as { locks?: LockManager }).locks;
    const result = locks
      ? await locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => (lock ? attempt() : undefined))
      : await attempt();
    await reload();
    if (!result) return;
    pausedRef.current = result.outcome === "unauthorized";
    setPaused(pausedRef.current);
    if (result.sent + result.rejected > 0) flushed.current();
  }, [open, reload, userId]);

  const enqueue = useCallback(
    async (input: NewQueueItem) => {
      const item = await (await open()).enqueue(userId, input);
      await reload();
      void flush();
      return item;
    },
    [flush, open, reload, userId],
  );

  /** Several taps at once ("Pozostali obecni"): each is stored on the device before one send starts. */
  const enqueueMany = useCallback(
    async (inputs: NewQueueItem[]) => {
      const q = await open();
      const items: QueueItem[] = [];
      try {
        for (const input of inputs) items.push(await q.enqueue(userId, input));
      } finally {
        await reload();
        if (items.length > 0) void flush();
      }
      return items;
    },
    [flush, open, reload, userId],
  );

  const dismiss = useCallback(
    async (clientId: string) => {
      await (await open()).dismiss(clientId);
      await reload();
    },
    [open, reload],
  );

  // Start: show what an earlier visit left behind and try to send it.
  useEffect(() => {
    void flush();
  }, [flush]);

  // A connection coming back, or the tab coming back, is the moment to send.
  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) void flush();
    };
    const onOnline = () => void flush();
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [flush]);

  const hasWaiting = items.some((item) => item.status === "pending" && item.userId === userId);
  useEffect(() => {
    if (!hasWaiting) return;
    const timer = setInterval(() => {
      if (!pausedRef.current && !document.hidden) void flush();
    }, RETRY_MS);
    return () => {
      clearInterval(timer);
    };
  }, [hasWaiting, flush]);

  const mine = items.filter((item) => item.userId === userId);
  return {
    /** Taps waiting to be sent. */
    pending: mine.filter((item) => item.status === "pending"),
    /** Taps the server refused; shown until dismissed. */
    rejected: mine.filter((item) => item.status === "rejected"),
    /** Waiting taps of another user who used this device. */
    foreign: items.filter((item) => item.userId !== userId && item.status === "pending"),
    paused,
    sending,
    /** False where the browser cannot keep the queue across a reload. */
    durable,
    enqueue,
    enqueueMany,
    dismiss,
  };
}
