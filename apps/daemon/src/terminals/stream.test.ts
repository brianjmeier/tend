import { afterEach, describe, expect, test } from "bun:test";

import {
  TendyId,
  type TerminalRead,
} from "../../../../packages/protocol/src/index";
import { fakePipe } from "../../../../packages/pipe/src/fake";
import {
  FAKE_START,
  manualClock,
  seededRandom,
  seqIds,
} from "../../../../packages/world/src/fake";
import type {
  Heard,
  MachineId,
  Terminal,
} from "../../../../packages/world/src/index";
import {
  LISTS_NOTHING,
  link,
  mintLinkCredential,
  serveLink,
} from "../link/index";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { terminals } from "./index";
import { terminalFollow } from "./stream";

const HOME = "local" as MachineId;
const DEVBOX = "devbox" as MachineId;
const HERE = TendyId.spelled("t-here");
const FAR = TendyId.spelled("t-far");
const GONE = TendyId.spelled("t-gone");

const reported: string[] = [];
const report = (what: string, error: unknown): void => {
  reported.push(`${what}: ${String(error)}`);
};

afterEach(() => {
  expect(reported).toEqual([]);
  reported.length = 0;
});

const settle = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const decode = (chunks: readonly string[]): string =>
  new TextDecoder().decode(
    Uint8Array.from(
      chunks.flatMap((chunk) => [...Buffer.from(chunk, "base64")]),
    ),
  );

describe("streaming a terminal's output", () => {
  test("streams local output immediately, batches bursts arriving before the next pull, and ends on shell exit", async () => {
    const runtime = createDaemonRuntime();
    const clock = manualClock(FAKE_START);
    let heard: Heard | null = null;
    let stopped = 0;
    const terminal: Terminal = {
      write: () => true,
      resize: () => true,
      stop: async () => {
        stopped += 1;
      },
    };
    const shells = terminals({
      scope: runtime.scope("runs"),
      launch: async () => ({
        kind: "launch",
        command: {
          program: "/bin/sh",
          args: [],
          cwd: "/tmp",
          env: [],
          stdin: new Uint8Array(),
        },
      }),
      start: async (_cmd, _size, listener) => {
        heard = listener;
        return { kind: "started", terminal };
      },
      timers: clock,
      report,
    });
    const opened = await shells.open(
      "person",
      { lease: "lease-1", tendy: HERE, rows: 24, cols: 80 },
      new AbortController().signal,
    );
    expect(opened).toEqual({ kind: "opened" });

    heard!.data(encode("a"));
    heard!.data(encode("b"));
    const follow = terminalFollow({
      shells,
      host: () => ({ kind: "here" }),
      link: () => null,
      ids: seqIds(),
      clock,
    });
    const stop = new AbortController();
    const followed = follow({ tendy: HERE, lease: "lease-1" }, stop.signal);
    if (followed.kind !== "follows") throw new Error(followed.why);

    const seen: TerminalRead[] = [];
    const reading = (async () => {
      for await (const line of followed.lines) seen.push(line);
    })();

    await settle();
    heard!.data(encode("world"));
    heard!.data(encode("!"));
    heard!.end();
    await reading;

    expect(
      seen.map((line) =>
        line.kind === "output" ? decode(line.chunks) : line.kind,
      ),
    ).toEqual(["ab", "world", "!", "closed"]);
    expect(stopped).toBe(1);
    await runtime.dispose();
  });

  test("aborting a local terminal stream retires its lease", async () => {
    const runtime = createDaemonRuntime();
    const clock = manualClock(FAKE_START);
    let stopped = 0;
    const shells = terminals({
      scope: runtime.scope("runs"),
      launch: async () => ({
        kind: "launch",
        command: {
          program: "/bin/sh",
          args: [],
          cwd: "/tmp",
          env: [],
          stdin: new Uint8Array(),
        },
      }),
      start: async () => ({
        kind: "started",
        terminal: {
          write: () => true,
          resize: () => true,
          stop: async () => {
            stopped += 1;
          },
        },
      }),
      timers: clock,
      report,
    });
    await shells.open(
      "person",
      { lease: "lease-1", tendy: HERE, rows: 24, cols: 80 },
      new AbortController().signal,
    );
    const followed = shells.stream("person", "lease-1", AbortSignal.abort());
    if (followed.kind !== "follows") throw new Error(followed.why);
    for await (const _line of followed.lines) {
      // drained
    }
    await settle();
    expect(stopped).toBe(1);
    await runtime.dispose();
  });

  test("relays a linked machine's terminal over the link into one stream", async () => {
    const clock = manualClock(FAKE_START);
    const credential = mintLinkCredential({ random: seededRandom(11n) });
    const pipe = fakePipe();
    const life = new AbortController();
    const replies: TerminalRead[] = [
      { kind: "output", chunks: [Buffer.from("remote> ").toString("base64")] },
      { kind: "output", chunks: [] },
      { kind: "closed" },
    ];
    void serveLink(
      pipe.serve(DEVBOX),
      HOME,
      credential,
      {
        call: async (_id, _by, procedure) => {
          if (procedure !== "terminals.read")
            return { kind: "failed", why: `unexpected ${procedure}` };
          return {
            kind: "answered",
            value: {
              kind: "read",
              answer: replies.shift() ?? { kind: "closed" },
            },
          };
        },
        frames: async function* () {},
        listedAt: () => LISTS_NOTHING,
      },
      { clock },
      report,
      life.signal,
    );
    const near = link(DEVBOX, pipe, credential, { clock }, report, life.signal);
    const follow = terminalFollow({
      shells: { stream: () => ({ kind: "refused", why: "not local" }) },
      host: (tendy) => {
        if (tendy === FAR) return { kind: "away", machine: DEVBOX };
        if (tendy === GONE)
          return { kind: "ended", machine: DEVBOX, name: "Moss" };
        return { kind: "here" };
      },
      link: (machine) => (machine === DEVBOX ? near : null),
      ids: seqIds(),
      clock,
    });

    expect(
      follow({ tendy: GONE, lease: "lease-1" }, new AbortController().signal),
    ).toEqual({
      kind: "refused",
      error: "gone",
      why: "Moss has ended on devbox",
    });

    const followed = follow({ tendy: FAR, lease: "lease-1" }, life.signal);
    if (followed.kind !== "follows") throw new Error(followed.why);
    const seen: TerminalRead[] = [];
    for await (const line of followed.lines) seen.push(line);

    expect(
      seen.map((line) =>
        line.kind === "output" ? decode(line.chunks) : line.kind,
      ),
    ).toEqual(["remote> ", "closed"]);
    life.abort();
  });
});
