import type { AbsenceReason, AttendanceStatus } from "@/types";

// The on-device queue for attendance marks and moves (S-06). Every tap is stored here first
// and sent to the server in tap order, one at a time, whenever there is a connection; an item
// leaves the queue only when the server has it or has refused it for good. Refused items stay,
// marked rejected, until the person dismisses them. The engine knows nothing about React or the
// network: it takes a store and a `send` function, so it is tested without a browser.

export type QueuePayload =
  // `absenceReason` is missing from marks queued before absence types existed.
  | {
      kind: "mark";
      participantId: string;
      roomId: string;
      status: AttendanceStatus | null;
      absenceReason?: AbsenceReason | null;
    }
  | { kind: "move"; participantId: string; roomId: string | null };

export interface QueueItem {
  /** Made on the device; a retried move is stored once for the same id. */
  clientId: string;
  /** Items are only ever sent by the user who tapped them (RLS records moved_by / marked_by). */
  userId: string;
  /** When it was tapped, by the device clock (ISO). The later tap wins at the server. */
  tappedAt: string;
  queuedAt: string;
  /** For the "Nie zapisano" list: who it was about and what was done, in Polish. */
  name: string;
  summary: string;
  status: "pending" | "rejected";
  reason?: string;
  /** Server failures (5xx) so far; a connection or server that is down (502/503/504) does not count. */
  attempts: number;
  payload: QueuePayload;
}

export type NewQueueItem = Pick<QueueItem, "name" | "summary" | "payload">;

export type SendResult =
  | { type: "ok" }
  | { type: "rejected"; reason: string }
  | { type: "retry"; serverError?: boolean }
  | { type: "unauthorized" };

export type RunOutcome = "done" | "retry" | "unauthorized";

export interface RunResult {
  outcome: RunOutcome;
  /** Items the server stored. */
  sent: number;
  /** Items the server refused in this run. */
  rejected: number;
}

export interface QueueStore {
  getAll(): Promise<QueueItem[]>;
  put(item: QueueItem): Promise<void>;
  delete(clientId: string): Promise<void>;
}

/** A server that keeps failing on one item must not block everything behind it for ever. */
export const MAX_SERVER_ATTEMPTS = 5;

export const REJECTED_AFTER_RETRIES = "Serwer nie przyjął tej zmiany po kilku próbach.";
export const NOT_SAVED = "Nie udało się zapisać tej zmiany.";

function tapOrder(a: QueueItem, b: QueueItem) {
  return Date.parse(a.tappedAt) - Date.parse(b.tappedAt) || a.queuedAt.localeCompare(b.queuedAt);
}

export function memoryStore(): QueueStore {
  const items = new Map<string, QueueItem>();
  return {
    getAll: () => Promise.resolve([...items.values()]),
    put: (item) => {
      items.set(item.clientId, item);
      return Promise.resolve();
    },
    delete: (clientId) => {
      items.delete(clientId);
      return Promise.resolve();
    },
  };
}

export function createQueue(store: QueueStore) {
  let running: Promise<RunResult> | null = null;

  async function list() {
    return (await store.getAll()).sort(tapOrder);
  }

  async function enqueue(userId: string, input: NewQueueItem, now = new Date()): Promise<QueueItem> {
    const item: QueueItem = {
      ...input,
      clientId: crypto.randomUUID(),
      userId,
      tappedAt: now.toISOString(),
      queuedAt: now.toISOString(),
      status: "pending",
      attempts: 0,
    };
    await store.put(item);
    return item;
  }

  /** Puts back an item read from elsewhere; a second copy of the same clientId changes nothing. */
  async function restore(item: QueueItem) {
    if ((await store.getAll()).some((existing) => existing.clientId === item.clientId)) return;
    await store.put(item);
  }

  async function dismiss(clientId: string) {
    await store.delete(clientId);
  }

  async function runOnce(send: (item: QueueItem) => Promise<SendResult>, userId: string): Promise<RunResult> {
    const result: RunResult = { outcome: "done", sent: 0, rejected: 0 };
    // Listed again for every item, so a tap made during the run is picked up in its place.
    for (;;) {
      const next = (await list()).find((item) => item.status === "pending" && item.userId === userId);
      if (!next) return result;

      const sent = await send(next);
      if (sent.type === "ok") {
        await store.delete(next.clientId);
        result.sent += 1;
      } else if (sent.type === "rejected") {
        await store.put({ ...next, status: "rejected", reason: sent.reason });
        result.rejected += 1;
      } else if (sent.type === "unauthorized") {
        result.outcome = "unauthorized";
        return result;
      } else {
        result.outcome = "retry";
        if (sent.serverError) {
          const attempts = next.attempts + 1;
          if (attempts >= MAX_SERVER_ATTEMPTS) {
            await store.put({ ...next, attempts, status: "rejected", reason: REJECTED_AFTER_RETRIES });
            result.rejected += 1;
            // This item is out of the way: carry on with the ones behind it.
            result.outcome = "done";
            continue;
          }
          await store.put({ ...next, attempts });
        }
        return result;
      }
    }
  }

  /** Sends the user's pending items in tap order; a run already under way is joined, not doubled. */
  function run(send: (item: QueueItem) => Promise<SendResult>, userId: string): Promise<RunResult> {
    running ??= runOnce(send, userId).finally(() => {
      running = null;
    });
    return running;
  }

  return { list, enqueue, restore, dismiss, run };
}

export type Queue = ReturnType<typeof createQueue>;

const DB_NAME = "sds-offline";
const STORE_NAME = "queue";

function wrap<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("indexeddb_failed"));
    };
  });
}

function done(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => {
      resolve();
    };
    tx.onabort = () => {
      reject(tx.error ?? new Error("indexeddb_aborted"));
    };
  });
}

function indexedDbStore(db: IDBDatabase): QueueStore {
  return {
    getAll: () => wrap(db.transaction(STORE_NAME).objectStore(STORE_NAME).getAll() as IDBRequest<QueueItem[]>),
    put: (item) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(item);
      return done(tx);
    },
    delete: (clientId) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(clientId);
      return done(tx);
    },
  };
}

let opened: Promise<{ store: QueueStore; durable: boolean }> | undefined;

/**
 * The device's queue store: IndexedDB, which survives a reload and a browser restart. Where it
 * is unavailable (some private modes) the queue lives in memory for this page only and
 * `durable` is false, so the screen can say so. Opened once per page.
 */
export function openStore() {
  opened ??= (async () => {
    try {
      if (typeof indexedDB === "undefined") throw new Error("indexeddb_missing");
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(STORE_NAME, { keyPath: "clientId" });
        };
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(request.error ?? new Error("indexeddb_open_failed"));
        };
      });
      return { store: indexedDbStore(db), durable: true };
    } catch {
      return { store: memoryStore(), durable: false };
    }
  })();
  return opened;
}

const REFUSED_STATUSES = new Set([400, 403, 404, 409, 410, 413, 422]);
// The server or the database is down for a while (not this item's fault): wait, however long it takes.
const UNAVAILABLE_STATUSES = new Set([502, 503, 504]);

/**
 * Sends one queued item to its endpoint. Anything that looks like the connection (a thrown
 * fetch, a captive portal's HTML answer, 408/429/502/503/504) is a retry; another 5xx is a retry
 * that counts towards MAX_SERVER_ATTEMPTS; 401 pauses the queue; a clear refusal (400, 403, 404,
 * 409, 422 …) is final and carries the server's Polish message.
 */
export async function sendQueued(item: QueueItem, doFetch: typeof fetch = fetch): Promise<SendResult> {
  const { payload } = item;
  const isMark = payload.kind === "mark";
  const body = isMark
    ? {
        participantId: payload.participantId,
        roomId: payload.roomId,
        status: payload.status,
        absenceReason: payload.absenceReason ?? null,
        tappedAt: item.tappedAt,
      }
    : {
        participantId: payload.participantId,
        roomId: payload.roomId,
        clientId: item.clientId,
        tappedAt: item.tappedAt,
      };

  let response: Response;
  try {
    response = await doFetch(isMark ? "/api/attendance" : "/api/moves", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { type: "retry" };
  }

  if (response.status === 401) return { type: "unauthorized" };

  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok) {
    // A captive portal can answer 200 with a page of its own.
    return json && ("mark" in json || "move" in json) ? { type: "ok" } : { type: "retry" };
  }
  if (REFUSED_STATUSES.has(response.status)) {
    return { type: "rejected", reason: typeof json?.error === "string" ? json.error : NOT_SAVED };
  }
  return { type: "retry", serverError: response.status >= 500 && !UNAVAILABLE_STATUSES.has(response.status) };
}
