import { describe, expect, it, vi } from "vitest";
import {
  createQueue,
  MAX_SERVER_ATTEMPTS,
  memoryStore,
  sendQueued,
  type NewQueueItem,
  type QueueItem,
  type SendResult,
} from "@/lib/offline-queue";

const mark = (participantId = "p1"): NewQueueItem => ({
  name: "Anna Nowak",
  summary: "Obecny",
  payload: { kind: "mark", participantId, roomId: "r1", status: "present" },
});
const move = (participantId = "p1"): NewQueueItem => ({
  name: "Anna Nowak",
  summary: "Przeniesiono: Psycholog",
  payload: { kind: "move", participantId, roomId: "r2" },
});

const at = (time: string) => new Date(`2026-10-25T${time}Z`);
const ids = (items: QueueItem[]) => items.map((item) => item.payload.kind + item.payload.participantId);

function setup() {
  const store = memoryStore();
  return { store, queue: createQueue(store) };
}

describe("enqueue and list", () => {
  it("lists items in tap order, whatever the order they were stored in", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark("late"), at("09:00:00"));
    await queue.enqueue("u1", move("early"), at("08:00:00"));
    expect(ids(await queue.list())).toEqual(["moveearly", "marklate"]);
  });

  it("stores a pending item with the tap time and the user", async () => {
    const { queue } = setup();
    const item = await queue.enqueue("u1", mark(), at("08:00:00"));
    expect(item).toMatchObject({ userId: "u1", tappedAt: "2026-10-25T08:00:00.000Z", status: "pending", attempts: 0 });
    expect(item.clientId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps one copy when the same item is restored twice", async () => {
    const { queue } = setup();
    const item = await queue.enqueue("u1", mark(), at("08:00:00"));
    await queue.restore(item);
    expect(await queue.list()).toHaveLength(1);
  });
});

describe("run", () => {
  it("sends items one at a time in tap order and empties the queue", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark("b"), at("09:00:00"));
    await queue.enqueue("u1", move("a"), at("08:00:00"));
    const sent: string[] = [];
    const result = await queue.run((item) => {
      sent.push(item.payload.kind + item.payload.participantId);
      return Promise.resolve<SendResult>({ type: "ok" });
    }, "u1");
    expect(sent).toEqual(["movea", "markb"]);
    expect(result).toEqual({ outcome: "done", sent: 2, rejected: 0 });
    expect(await queue.list()).toEqual([]);
  });

  it("stops at the first retry and keeps that item and the ones behind it", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark("a"), at("08:00:00"));
    await queue.enqueue("u1", mark("b"), at("08:01:00"));
    await queue.enqueue("u1", mark("c"), at("08:02:00"));
    const send = vi
      .fn<(item: QueueItem) => Promise<SendResult>>()
      .mockResolvedValueOnce({ type: "ok" })
      .mockResolvedValueOnce({ type: "retry" });
    const result = await queue.run(send, "u1");
    expect(result).toEqual({ outcome: "retry", sent: 1, rejected: 0 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(ids(await queue.list())).toEqual(["markb", "markc"]);
  });

  it("keeps a refused item, marked rejected with the reason, and carries on", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark("a"), at("08:00:00"));
    await queue.enqueue("u1", mark("b"), at("08:01:00"));
    const result = await queue.run(
      (item) =>
        Promise.resolve<SendResult>(
          item.payload.participantId === "a" ? { type: "rejected", reason: "Zarchiwizowany" } : { type: "ok" },
        ),
      "u1",
    );
    expect(result).toEqual({ outcome: "done", sent: 1, rejected: 1 });
    const left = await queue.list();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ status: "rejected", reason: "Zarchiwizowany" });
  });

  it("does not send a rejected item again", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark(), at("08:00:00"));
    await queue.run(() => Promise.resolve<SendResult>({ type: "rejected", reason: "x" }), "u1");
    const send = vi.fn<(item: QueueItem) => Promise<SendResult>>();
    await queue.run(send, "u1");
    expect(send).not.toHaveBeenCalled();
  });

  it("pauses on unauthorized and keeps everything", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark("a"), at("08:00:00"));
    await queue.enqueue("u1", mark("b"), at("08:01:00"));
    const result = await queue.run(() => Promise.resolve<SendResult>({ type: "unauthorized" }), "u1");
    expect(result).toEqual({ outcome: "unauthorized", sent: 0, rejected: 0 });
    expect(await queue.list()).toHaveLength(2);
  });

  it("never sends another user's items", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark("a"), at("08:00:00"));
    await queue.enqueue("u2", mark("b"), at("08:01:00"));
    const sent: string[] = [];
    await queue.run((item) => {
      sent.push(item.userId);
      return Promise.resolve<SendResult>({ type: "ok" });
    }, "u2");
    expect(sent).toEqual(["u2"]);
    const left = await queue.list();
    expect(left).toHaveLength(1);
    expect(left[0].userId).toBe("u1");
  });

  it("counts server failures and rejects an item after too many, then carries on", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark("bad"), at("08:00:00"));
    await queue.enqueue("u1", mark("good"), at("08:01:00"));
    const send = (item: QueueItem) =>
      Promise.resolve<SendResult>(
        item.payload.participantId === "bad" ? { type: "retry", serverError: true } : { type: "ok" },
      );
    for (let i = 1; i < MAX_SERVER_ATTEMPTS; i += 1) {
      expect((await queue.run(send, "u1")).outcome).toBe("retry");
    }
    const last = await queue.run(send, "u1");
    expect(last).toEqual({ outcome: "done", sent: 1, rejected: 1 });
    const left = await queue.list();
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ status: "rejected", attempts: MAX_SERVER_ATTEMPTS });
  });

  it("does not count a dropped connection against an item", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark(), at("08:00:00"));
    for (let i = 0; i < MAX_SERVER_ATTEMPTS + 2; i += 1) {
      await queue.run(() => Promise.resolve<SendResult>({ type: "retry" }), "u1");
    }
    expect((await queue.list())[0]).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("joins a run already under way instead of sending twice", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark(), at("08:00:00"));
    const send = vi.fn<(item: QueueItem) => Promise<SendResult>>(() => Promise.resolve({ type: "ok" }));
    const [a, b] = await Promise.all([queue.run(send, "u1"), queue.run(send, "u1")]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it("picks up a tap made while the run is under way", async () => {
    const { queue } = setup();
    await queue.enqueue("u1", mark("a"), at("08:00:00"));
    const sent: string[] = [];
    await queue.run(async (item) => {
      sent.push(item.payload.participantId);
      if (item.payload.participantId === "a") await queue.enqueue("u1", mark("b"), at("08:05:00"));
      return { type: "ok" };
    }, "u1");
    expect(sent).toEqual(["a", "b"]);
  });
});

describe("dismiss", () => {
  it("removes an item", async () => {
    const { queue } = setup();
    const item = await queue.enqueue("u1", mark(), at("08:00:00"));
    await queue.dismiss(item.clientId);
    expect(await queue.list()).toEqual([]);
  });
});

describe("sendQueued", () => {
  const item = (input: NewQueueItem): QueueItem => ({
    ...input,
    clientId: "c1",
    userId: "u1",
    tappedAt: "2026-10-25T08:00:00.000Z",
    queuedAt: "2026-10-25T08:00:00.000Z",
    status: "pending",
    attempts: 0,
  });
  const reply = (status: number, body: unknown) =>
    vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

  it("posts a mark with its tap time", async () => {
    const doFetch = reply(200, { mark: null });
    expect(await sendQueued(item(mark()), doFetch)).toEqual({ type: "ok" });
    const [url, init] = doFetch.mock.calls[0];
    expect(url).toBe("/api/attendance");
    expect(JSON.parse(init?.body as string)).toEqual({
      participantId: "p1",
      roomId: "r1",
      status: "present",
      absenceReason: null,
      tappedAt: "2026-10-25T08:00:00.000Z",
    });
  });

  it("posts an absence with its type", async () => {
    const doFetch = reply(200, { mark: null });
    const absent: NewQueueItem = {
      name: "Jan Kowalski",
      summary: "Nieobecny · Chorobowe",
      payload: { kind: "mark", participantId: "p1", roomId: "r1", status: "absent", absenceReason: "sick" },
    };
    await sendQueued(item(absent), doFetch);
    expect(JSON.parse(doFetch.mock.calls[0][1]?.body as string)).toMatchObject({
      status: "absent",
      absenceReason: "sick",
    });
  });

  it("posts a move with its client id and tap time", async () => {
    const doFetch = reply(200, { move: { roomId: "r2", movedAt: "x" } });
    expect(await sendQueued(item(move()), doFetch)).toEqual({ type: "ok" });
    const [url, init] = doFetch.mock.calls[0];
    expect(url).toBe("/api/moves");
    expect(JSON.parse(init?.body as string)).toMatchObject({ clientId: "c1", tappedAt: "2026-10-25T08:00:00.000Z" });
  });

  it("retries when the connection is down", async () => {
    const doFetch = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(await sendQueued(item(mark()), doFetch)).toEqual({ type: "retry" });
  });

  it("retries a 200 that is not the API's answer (captive portal)", async () => {
    const doFetch = vi.fn<typeof fetch>(() => Promise.resolve(new Response("<html>Login</html>", { status: 200 })));
    expect(await sendQueued(item(mark()), doFetch)).toEqual({ type: "retry" });
  });

  it("reports 401 as unauthorized", async () => {
    expect(await sendQueued(item(mark()), reply(401, { error: "x" }))).toEqual({ type: "unauthorized" });
  });

  it.each([400, 404, 409, 422])("rejects %i with the server's message", async (status) => {
    expect(await sendQueued(item(mark()), reply(status, { error: "Powód" }))).toEqual({
      type: "rejected",
      reason: "Powód",
    });
  });

  it("rejects with a generic message when the refusal has no body", async () => {
    const doFetch = vi.fn<typeof fetch>(() => Promise.resolve(new Response("", { status: 422 })));
    expect(await sendQueued(item(mark()), doFetch)).toMatchObject({ type: "rejected" });
  });

  it("retries a server error and flags it", async () => {
    expect(await sendQueued(item(mark()), reply(500, { error: "x" }))).toEqual({ type: "retry", serverError: true });
  });

  // 503 is also what the middleware answers when the role lookup fails for a moment.
  it.each([502, 503, 504])("retries %i without counting it as a server failure", async (status) => {
    expect(await sendQueued(item(mark()), reply(status, { error: "x" }))).toEqual({
      type: "retry",
      serverError: false,
    });
  });

  it("retries 429 without counting it as a server failure", async () => {
    expect(await sendQueued(item(mark()), reply(429, {}))).toEqual({ type: "retry", serverError: false });
  });
});
