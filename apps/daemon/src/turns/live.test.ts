import { describe, expect, test } from "bun:test";

import {
  LIVE_PREVIEW_BYTES,
  SayId,
  TendyId,
  type LiveLine,
  type QueuedSay,
  type TranscriptPage,
} from "../../../../packages/protocol/src/index";
import { LIVE_KEPT, liveHub } from "./live";

const tendy = TendyId.spelled("t-1");

const minted = () => {
  let n = 0;
  return { mint: () => `epoch-${(n += 1)}` };
};

const PAGE: TranscriptPage = { rows: [], older: null, newer: null };

const page = async (): Promise<TranscriptPage> => PAGE;

const taken = async (
  lines: AsyncIterable<LiveLine>,
  count: number,
  stop: AbortController,
): Promise<LiveLine[]> => {
  const got: LiveLine[] = [];
  for await (const line of lines) {
    got.push(line);
    if (got.length === count) break;
  }
  stop.abort();
  return got;
};

const ROW = {
  n: 0,
  at: "2026-11-18T00:00:00.000Z",
  row: { kind: "agent", words: "jam", ended: { kind: "whole" } },
} as const;

describe("one line of changes per Tendy", () => {
  test("the first line says where things stand: the last page and every open item", async () => {
    const hub = liveHub(minted());
    hub.told(tendy, [
      { kind: "opened", open: { kind: "message", item: "m", words: "" } },
      { kind: "grew", item: "m", grown: { kind: "words", text: "ja" } },
    ]);
    const stop = new AbortController();
    expect(
      await taken(hub.lines(tendy, null, page, stop.signal), 1, stop),
    ).toEqual([
      {
        kind: "stand",
        epoch: "epoch-1",
        n: 2,
        page: PAGE,
        open: [{ kind: "message", item: "m", words: "ja" }],
        queued: [],
      },
    ]);
  });

  test("changes after the first line are numbered one by one as they happen", async () => {
    const hub = liveHub(minted());
    const stop = new AbortController();
    const lines = taken(hub.lines(tendy, null, page, stop.signal), 4, stop);
    await Promise.resolve();
    hub.told(tendy, [
      { kind: "opened", open: { kind: "thinking", item: "t", words: "" } },
      { kind: "grew", item: "t", grown: { kind: "words", text: "hm" } },
    ]);
    hub.told(tendy, [
      { kind: "row", row: ROW },
      { kind: "closed", item: "t" },
    ]);
    expect(
      (await lines).map((line) =>
        line.kind === "change"
          ? [line.n, line.change.kind]
          : [line.n, line.kind],
      ),
    ).toEqual([
      [0, "stand"],
      [1, "opened"],
      [2, "grew"],
      [3, "row"],
    ]);
  });

  test("a follower that says where it left off gets only what came after", async () => {
    const hub = liveHub(minted());
    hub.told(tendy, [
      { kind: "opened", open: { kind: "message", item: "m", words: "" } },
      { kind: "grew", item: "m", grown: { kind: "words", text: "a" } },
      { kind: "grew", item: "m", grown: { kind: "words", text: "b" } },
    ]);
    const stop = new AbortController();
    expect(
      await taken(
        hub.lines(tendy, { epoch: "epoch-1", n: 2 }, page, stop.signal),
        1,
        stop,
      ),
    ).toEqual([
      {
        kind: "change",
        n: 3,
        change: {
          kind: "grew",
          item: "m",
          grown: { kind: "words", text: "b" },
        },
      },
    ]);
  });

  test("a follower too far behind, or on an older conversation, gets where things stand again", async () => {
    const hub = liveHub(minted());
    expect(LIVE_KEPT).toBe(512);
    hub.told(
      tendy,
      Array.from({ length: 517 }, () => ({ kind: "interrupted" }) as const),
    );
    const behind = new AbortController();
    const [far] = await taken(
      hub.lines(tendy, { epoch: "epoch-1", n: 4 }, page, behind.signal),
      1,
      behind,
    );
    expect(far?.kind === "stand" ? far.n : null).toBe(517);
    const kept = new AbortController();
    const [near] = await taken(
      hub.lines(tendy, { epoch: "epoch-1", n: 5 }, page, kept.signal),
      1,
      kept,
    );
    expect(near).toEqual({
      kind: "change",
      n: 6,
      change: { kind: "interrupted" },
    });
    hub.reset(tendy, "clearsQueue");
    const older = new AbortController();
    const [anew] = await taken(
      hub.lines(tendy, { epoch: "epoch-1", n: 517 }, page, older.signal),
      1,
      older,
    );
    expect(anew).toEqual({
      kind: "stand",
      epoch: "epoch-2",
      n: 0,
      page: PAGE,
      open: [],
      queued: [],
    });
  });

  test("starting the conversation anew drops what was open and tells a follower where things stand", async () => {
    const hub = liveHub(minted());
    const stop = new AbortController();
    const stream = hub.lines(tendy, null, page, stop.signal);
    const lines = stream[Symbol.asyncIterator]();
    expect((await lines.next()).value).toEqual({
      kind: "stand",
      epoch: "epoch-1",
      n: 0,
      page: PAGE,
      open: [],
      queued: [],
    });
    hub.told(tendy, [
      { kind: "opened", open: { kind: "message", item: "m", words: "" } },
    ]);
    expect((await lines.next()).value).toEqual({
      kind: "change",
      n: 1,
      change: {
        kind: "opened",
        open: { kind: "message", item: "m", words: "" },
      },
    });
    const next = lines.next();
    hub.reset(tendy, "clearsQueue");
    expect((await next).value).toEqual({
      kind: "stand",
      epoch: "epoch-2",
      n: 0,
      page: PAGE,
      open: [],
      queued: [],
    });
    stop.abort();
  });

  test("starting anew keeps what still waits when the reset says so, and drops it when a new conversation takes over", async () => {
    const hub = liveHub(minted());
    const waits: QueuedSay = {
      id: SayId.spelled("say-1"),
      from: { kind: "tend" },
      words: "It is morning",
      about: { kind: "nothing" },
      files: [],
      pointed: [],
      waits: { kind: "fyi" },
    };
    const standing = async (): Promise<readonly QueuedSay[] | null> => {
      const stop = new AbortController();
      const [line] = await taken(
        hub.lines(tendy, null, page, stop.signal),
        1,
        stop,
      );
      return line?.kind === "stand" ? line.queued : null;
    };
    hub.told(tendy, [{ kind: "queued", queued: [waits] }]);
    hub.reset(tendy, "keepsQueue");
    const kept = await standing();
    hub.reset(tendy, "clearsQueue");
    expect([kept, await standing()]).toEqual([[waits], []]);
  });

  test("a change too big for the line becomes one saying live output was interrupted", async () => {
    const hub = liveHub(minted());
    hub.told(tendy, [
      { kind: "opened", open: { kind: "message", item: "m", words: "" } },
      {
        kind: "grew",
        item: "m",
        grown: { kind: "words", text: "x".repeat(LIVE_PREVIEW_BYTES) },
      },
    ]);
    const stop = new AbortController();
    expect(
      await taken(
        hub.lines(tendy, { epoch: "epoch-1", n: 1 }, page, stop.signal),
        1,
        stop,
      ),
    ).toEqual([{ kind: "change", n: 2, change: { kind: "interrupted" } }]);
  });

  test("a closed item leaves where things stand, and output grown then replaced stands as replaced", async () => {
    const hub = liveHub(minted());
    hub.told(tendy, [
      {
        kind: "opened",
        open: {
          kind: "tool",
          item: "c",
          tool: "Bash",
          called: {
            kind: "program",
            does: "shell",
            title: "Bash",
            gist: "ls",
            served: null,
          },
          input: { kind: "unsaid" },
          output: "",
        },
      },
      {
        kind: "grew",
        item: "c",
        grown: { kind: "input", input: { command: "ls" } },
      },
      { kind: "grew", item: "c", grown: { kind: "output", text: "a\n" } },
      { kind: "grew", item: "c", grown: { kind: "replaced", text: "b\n" } },
      { kind: "opened", open: { kind: "message", item: "m", words: "" } },
      { kind: "closed", item: "m" },
    ]);
    const stop = new AbortController();
    const [stand] = await taken(
      hub.lines(tendy, null, page, stop.signal),
      1,
      stop,
    );
    expect(stand?.kind === "stand" ? stand.open : null).toEqual([
      {
        kind: "tool",
        item: "c",
        tool: "Bash",
        called: {
          kind: "program",
          does: "shell",
          title: "Bash",
          gist: "ls",
          served: null,
        },
        input: { kind: "said", input: { command: "ls" } },
        output: "b\n",
      },
    ]);
  });

  test("a follower that leaves stops waiting", async () => {
    const hub = liveHub(minted());
    const stop = new AbortController();
    const lines = taken(hub.lines(tendy, null, page, stop.signal), 2, stop);
    await Promise.resolve();
    stop.abort();
    expect((await lines).map((line) => line.kind)).toEqual(["stand"]);
  });

  test("forgetting a Tendy drops its buffered state, wakes waiting followers, and starts a new epoch if read again", async () => {
    const hub = liveHub(minted());
    const stop = new AbortController();
    const stream = hub.lines(tendy, null, page, stop.signal);
    const lines = stream[Symbol.asyncIterator]();
    expect((await lines.next()).value).toEqual({
      kind: "stand",
      epoch: "epoch-1",
      n: 0,
      page: PAGE,
      open: [],
      queued: [],
    });
    hub.told(tendy, [
      { kind: "opened", open: { kind: "message", item: "m", words: "hello" } },
    ]);
    expect((await lines.next()).value).toEqual({
      kind: "change",
      n: 1,
      change: {
        kind: "opened",
        open: { kind: "message", item: "m", words: "hello" },
      },
    });
    const waiting = lines.next();
    hub.forget(tendy);
    expect((await waiting).value).toEqual({
      kind: "stand",
      epoch: "epoch-2",
      n: 0,
      page: PAGE,
      open: [],
      queued: [],
    });
    stop.abort();
    const unknown = TendyId.spelled("t-unseen");
    hub.forget(unknown);
    const after = new AbortController();
    const [fresh] = await taken(
      hub.lines(unknown, null, page, after.signal),
      1,
      after,
    );
    expect(fresh).toEqual({
      kind: "stand",
      epoch: "epoch-3",
      n: 0,
      page: PAGE,
      open: [],
      queued: [],
    });
  });
});
