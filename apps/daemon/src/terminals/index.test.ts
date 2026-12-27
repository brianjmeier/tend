import { afterEach, beforeEach, expect, test } from "bun:test";

import {
  TendyId,
  TERMINAL_OUTPUT_BOUND,
  TERMINAL_SIZE_WORDS,
  type TerminalRead,
} from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  manualClock,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import {
  command,
  type Command,
  type Heard,
  type Processes,
  type Terminal,
  type TerminalSize,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import {
  createDaemonRuntime,
  type DaemonRuntime,
} from "../scope/daemon-runtime";
import {
  LOOKUP_MS,
  READ_WAIT_MS,
  READER_GONE_MS,
  STREAM_STUCK_MS,
  terminals,
  UNAVAILABLE,
  type Launch,
  type Read,
  type Terminals,
} from "./index";

let runtime: DaemonRuntime;
beforeEach(() => {
  runtime = createDaemonRuntime();
});
afterEach(() => runtime.dispose().catch(() => undefined));

const MOSS = TendyId.spelled("t-moss");
const opened = { lease: "lease-one", tendy: MOSS, rows: 24, cols: 80 };
const RECORDED: Command = command("/bin/sh", ["-l"], "/work/t-moss");
const recorded = async (_tendy: TendyId): Promise<Launch> => ({
  kind: "launch",
  command: RECORDED,
});
const never = new AbortController().signal;

type Spawned = {
  readonly command: Command;
  readonly size: TerminalSize;
  readonly heard: Heard;
  readonly writes: number[][];
  readonly sizes: number[][];
  stopped: number;
};

type Harness = {
  readonly host: Terminals;
  readonly spawned: Spawned[];
  readonly owner: ReturnType<DaemonRuntime["scope"]>;
  readonly clock: ManualClock;
  readonly reports: unknown[];
};

const startWith =
  (
    spawned: Spawned[],
    terminal: (one: Spawned) => Terminal,
  ): Processes["terminal"] =>
  async (cmd, size, heard) => {
    const one: Spawned = {
      command: cmd,
      size,
      heard,
      writes: [],
      sizes: [],
      stopped: 0,
    };
    spawned.push(one);
    return { kind: "started", terminal: terminal(one) };
  };

const recording = (one: Spawned): Terminal => ({
  write: (bytes) => {
    one.writes.push([...bytes]);
    return true;
  },
  resize: (size) => {
    one.sizes.push([size.rows, size.cols]);
    return true;
  },
  stop: async () => {
    one.stopped += 1;
  },
});

const harness = (options: {
  readonly launch: (tendy: TendyId) => Promise<Launch>;
  readonly start: (spawned: Spawned[]) => Processes["terminal"];
  readonly runtime: DaemonRuntime;
  readonly report: (error: unknown) => void;
}): Harness => {
  const clock = manualClock(FAKE_START);
  const owner = options.runtime.scope("serve");
  const spawned: Spawned[] = [];
  const reports: unknown[] = [];
  const host = terminals({
    scope: owner,
    launch: options.launch,
    start: options.start(spawned),
    timers: clock,
    report: (_what, error) => {
      reports.push(error);
      options.report(error);
    },
  });
  return { host, spawned, owner, clock, reports };
};

const plain = (): Harness =>
  harness({
    launch: recorded,
    start: (spawned) => startWith(spawned, recording),
    runtime,
    report: () => {},
  });

const base64 = (bytes: readonly number[]): string =>
  Buffer.from(bytes).toString("base64");

const bytesOf = (read: Read): number[] =>
  read.kind === "output"
    ? read.chunks.flatMap((chunk) => [...Buffer.from(chunk, "base64")])
    : [];

const turn = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const openedOk = async (
  host: Terminals,
  owner: string,
  input: typeof opened,
): Promise<void> => {
  const answer = await host.open(owner, input, never);
  if (answer.kind !== "opened")
    throw new Error(`the terminal did not open: ${answer.why}`);
};

test("a terminal runs only the command its Tendy's launch gives and carries arbitrary terminal bytes", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    expect(spawned[0]!.command).toEqual(RECORDED);
    expect(spawned[0]!.size).toEqual({ rows: 24, cols: 80 });
    spawned[0]!.heard.data(new Uint8Array([0, 27, 255]));
    expect(bytesOf(await host.read("person", opened.lease, never))).toEqual([
      0, 27, 255,
    ]);
    expect(host.write("person", opened.lease, base64([3, 9, 27]))).toEqual({
      kind: "done",
    });
    expect(host.resize("person", opened.lease, 40, 120)).toEqual({
      kind: "done",
    });
    expect(spawned[0]!.writes).toEqual([[3, 9, 27]]);
    expect(spawned[0]!.sizes).toEqual([[40, 120]]);
    await host.close("person", opened.lease);
  } finally {
    await host.stop();
  }
  expect(spawned[0]!.stopped).toBe(1);
});

test("another owner cannot read, write, resize or close a terminal even with its exact lease", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    expect(await host.read("other", opened.lease, never)).toEqual({
      kind: "refused",
      why: UNAVAILABLE,
    });
    expect(host.write("other", opened.lease, base64([3]))).toEqual({
      kind: "refused",
      why: UNAVAILABLE,
    });
    expect(host.resize("other", opened.lease, 20, 40)).toEqual({
      kind: "refused",
      why: UNAVAILABLE,
    });
    await host.close("other", opened.lease);
    expect(spawned[0]!.stopped).toBe(0);
    host.write("person", opened.lease, base64([65]));
    expect(spawned[0]!.writes).toEqual([[65]]);
  } finally {
    await host.stop();
  }
});

test("a caller that goes away during the launch lookup keeps a late process from starting", async () => {
  const lookup = Promise.withResolvers<Launch>();
  const { host, spawned } = harness({
    launch: () => lookup.promise,
    start: (all) => startWith(all, recording),
    runtime,
    report: () => {},
  });
  const caller = new AbortController();
  const opening = host.open("person", opened, caller.signal);
  caller.abort();
  lookup.resolve({ kind: "launch", command: RECORDED });
  expect(await opening).toEqual({ kind: "refused", why: UNAVAILABLE });
  await host.stop();
  expect(spawned).toHaveLength(0);
});

test("duplicate opens do not start another process and invalid input never reaches the PTY", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    expect(await host.open("person", opened, never)).toEqual({
      kind: "refused",
      why: UNAVAILABLE,
    });
    for (const bytes of ["not base64!", "QQ", base64(new Array(8193).fill(0))])
      expect(host.write("person", opened.lease, bytes)).toEqual({
        kind: "refused",
        why: UNAVAILABLE,
      });
    for (const rows of [0, -1, 1001, 1.2])
      expect(host.resize("person", opened.lease, rows, 80)).toEqual({
        kind: "refused",
        why: TERMINAL_SIZE_WORDS,
      });
    for (const lease of [
      "",
      "has space",
      "x".repeat(65),
      "-starts-with-a-dash",
    ])
      expect(await host.open("person", { ...opened, lease }, never)).toEqual({
        kind: "refused",
        why: UNAVAILABLE,
      });
    expect(
      await host.open(
        "person",
        { ...opened, lease: "lease-two", rows: 0 },
        never,
      ),
    ).toEqual({
      kind: "refused",
      why: TERMINAL_SIZE_WORDS,
    });
    expect(spawned).toHaveLength(1);
    expect(spawned[0]!.writes).toEqual([]);
    expect(spawned[0]!.sizes).toEqual([]);
  } finally {
    await host.stop();
  }
});

const following = (host: Terminals, signal: AbortSignal) => {
  const followed = host.stream("person", opened.lease, signal);
  if (followed.kind !== "follows") throw new Error(followed.why);
  return followed.lines[Symbol.asyncIterator]();
};

const wordsOf = (read: Read): string => Buffer.from(bytesOf(read)).toString();

const numbered = (from: number, to: number): Uint8Array =>
  new TextEncoder().encode(
    Array.from({ length: to - from }, (_, at) => `line ${from + at}\r\n`).join(
      "",
    ),
  );

const SKIPPED =
  /\[Tend skipped [\d,]+ KB of output here, which came faster than this screen could show it\.\]\r\n/;

test("an unread flood keeps its terminal, and its viewer reads the newest of it after a line that says what was skipped", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    spawned[0]!.heard.data(numbered(0, 200_000));
    await turn();
    expect(spawned[0]!.stopped).toBe(0);
    const first = await host.read("person", opened.lease, never);
    expect(bytesOf(first).length).toBeLessThanOrEqual(
      TERMINAL_OUTPUT_BOUND + 200,
    );
    const [, kept] = wordsOf(first).split(SKIPPED);
    const oldest = Number(/^line (\d+)\r\n/.exec(kept!)![1]);
    expect(kept).toBe(Buffer.from(numbered(oldest, 200_000)).toString());
    spawned[0]!.heard.data(new TextEncoder().encode("$ "));
    expect(wordsOf(await host.read("person", opened.lease, never))).toBe("$ ");
  } finally {
    await host.stop();
  }
});

test("a viewer that is behind can type, press Ctrl-C, resize and close", async () => {
  const { host, spawned } = plain();
  const viewer = new AbortController();
  try {
    await openedOk(host, "person", opened);
    const lines = following(host, viewer.signal);
    spawned[0]!.heard.data(numbered(0, 10));
    await lines.next();
    for (let at = 0; at < 100; at += 1)
      spawned[0]!.heard.data(numbered(at * 2_000, (at + 1) * 2_000));
    expect(host.write("person", opened.lease, base64([3]))).toEqual({
      kind: "done",
    });
    expect(host.resize("person", opened.lease, 40, 120)).toEqual({
      kind: "done",
    });
    expect(spawned[0]!.writes).toEqual([[3]]);
    expect(spawned[0]!.sizes).toEqual([[40, 120]]);
    expect(spawned[0]!.stopped).toBe(0);
    await host.close("person", opened.lease);
    expect(spawned[0]!.stopped).toBe(1);
    expect((await lines.next()).done).toBe(true);
  } finally {
    viewer.abort();
    await host.stop();
  }
});

test("a program that floods and exits is read to its last line, then closed", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    const lines = following(host, never);
    spawned[0]!.heard.data(numbered(0, 100_000));
    spawned[0]!.heard.data(new TextEncoder().encode("exit 7\r\n"));
    spawned[0]!.heard.end();
    const read = await lines.next();
    expect(wordsOf(read.value!)).toEndWith("line 99999\r\nexit 7\r\n");
    expect((await lines.next()).value).toEqual({ kind: "closed" });
    expect((await lines.next()).done).toBe(true);
  } finally {
    await host.stop();
  }
});

test("a terminal that prints for ever neither fills memory nor holds up another one", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    await openedOk(host, "person", { ...opened, lease: "lease-two" });
    const piece = new Uint8Array(1024).fill(65);
    for (let round = 0; round < 50; round += 1) {
      for (let at = 0; at < 1_000; at += 1) spawned[0]!.heard.data(piece);
      spawned[1]!.heard.data(new TextEncoder().encode(`${round}`));
      expect(wordsOf(await host.read("person", "lease-two", never))).toBe(
        `${round}`,
      );
    }
    expect(
      bytesOf(await host.read("person", opened.lease, never)).length,
    ).toBeLessThanOrEqual(TERMINAL_OUTPUT_BOUND + 200);
    expect(spawned.map((one) => one.stopped)).toEqual([0, 0]);
  } finally {
    await host.stop();
  }
});

test("a reader that always finds output waiting keeps its terminal", async () => {
  const { host, spawned, clock } = plain();
  try {
    await openedOk(host, "person", opened);
    for (let second = 0; second < 60; second += 1) {
      spawned[0]!.heard.data(numbered(second, second + 1));
      clock.advance(1_000);
      await host.read("person", opened.lease, never);
      await turn();
    }
    expect(spawned[0]!.stopped).toBe(0);
    clock.advance(READER_GONE_MS);
    await turn();
    expect(spawned[0]!.stopped).toBe(1);
  } finally {
    await host.stop();
  }
});

for (const exits of [false, true])
  test(`an open stream that takes nothing is let go after ten minutes, not before, ${exits ? "also when the program has exited" : "however much is printed"}`, async () => {
    const { host, spawned, clock } = plain();
    try {
      await openedOk(host, "person", opened);
      const lines = following(host, never);
      spawned[0]!.heard.data(numbered(0, 1));
      await lines.next();
      spawned[0]!.heard.data(numbered(0, 100_000));
      if (exits) spawned[0]!.heard.end();
      clock.advance(STREAM_STUCK_MS - 1);
      await turn();
      expect(spawned[0]!.stopped).toBe(exits ? 1 : 0);
      clock.advance(1);
      await turn();
      expect(spawned[0]!.stopped).toBe(1);
      expect(await host.read("person", opened.lease, never)).toEqual({
        kind: "refused",
        why: UNAVAILABLE,
      });
      if (exits) expect((await lines.next()).value).toEqual({ kind: "closed" });
      expect((await lines.next()).done).toBe(true);
      expect(clock.pending()).toEqual([]);
    } finally {
      await host.stop();
    }
  });

test("a slow stream that still takes output keeps its terminal for as long as it does", async () => {
  const { host, spawned, clock } = plain();
  const viewer = new AbortController();
  try {
    await openedOk(host, "person", opened);
    const lines = following(host, viewer.signal);
    for (let round = 0; round < 5; round += 1) {
      spawned[0]!.heard.data(numbered(0, 50_000));
      expect((await lines.next()).done).toBe(false);
      clock.advance(STREAM_STUCK_MS - 1);
      await turn();
    }
    const waiting = lines.next();
    await turn();
    clock.advance(STREAM_STUCK_MS * 2);
    await turn();
    expect(spawned[0]!.stopped).toBe(0);
    viewer.abort();
    expect((await waiting).done).toBe(true);
    await turn();
    expect(spawned[0]!.stopped).toBe(1);
  } finally {
    await host.stop();
  }
});

test("an older stream that is left does not end the one that took over from it", async () => {
  const { host, spawned, clock } = plain();
  const viewer = new AbortController();
  try {
    await openedOk(host, "person", opened);
    const older = following(host, never);
    spawned[0]!.heard.data(numbered(0, 1));
    await older.next();
    const waiting = following(host, viewer.signal).next();
    await turn();
    await older.return!();
    clock.advance(STREAM_STUCK_MS * 2);
    await turn();
    expect(spawned[0]!.stopped).toBe(0);
    viewer.abort();
    await waiting;
  } finally {
    await host.stop();
  }
});

test("a stream its viewer leaves without a word is let go like a reader that stops asking", async () => {
  const { host, spawned, clock } = plain();
  try {
    await openedOk(host, "person", opened);
    const lines = following(host, never);
    spawned[0]!.heard.data(numbered(0, 1));
    await lines.next();
    await lines.return!();
    clock.advance(READER_GONE_MS - 1);
    await turn();
    expect(spawned[0]!.stopped).toBe(0);
    clock.advance(1);
    await turn();
    expect(spawned[0]!.stopped).toBe(1);
  } finally {
    await host.stop();
  }
});

test("a daemon that stops waits for no viewer, not even for one that has yet to read a finished program", async () => {
  const { host, spawned, clock } = plain();
  await openedOk(host, "person", opened);
  await openedOk(host, "person", { ...opened, lease: "lease-two" });
  spawned[0]!.heard.data(numbered(0, 3));
  spawned[0]!.heard.end();
  await turn();
  expect(clock.pending()).not.toEqual([]);
  await runtime.dispose();
  expect(clock.pending()).toEqual([]);
  await host.stop();
});

test("shutdown closes open terminals exactly once and refuses later admission", async () => {
  const { host, spawned } = plain();
  await openedOk(host, "person", opened);
  await host.stop();
  await host.stop();
  expect(
    await host.open("person", { ...opened, lease: "after" }, never),
  ).toEqual({
    kind: "refused",
    why: UNAVAILABLE,
  });
  expect(spawned[0]!.stopped).toBe(1);
});

test("admission stays bounded while earlier terminals are still being reaped: eight for one owner, sixteen in all", async () => {
  const releases: (() => void)[] = [];
  const { host } = harness({
    launch: recorded,
    start: (all) =>
      startWith(all, () => ({
        write: () => true,
        resize: () => true,
        stop: () =>
          new Promise<void>((resolve) => {
            releases.push(resolve);
          }),
      })),
    runtime,
    report: () => {},
  });
  const closing: Promise<void>[] = [];
  for (let at = 0; at < 8; at += 1)
    await openedOk(host, "person", { ...opened, lease: `lease-${at}` });
  expect(
    await host.open("person", { ...opened, lease: "ninth" }, never),
  ).toEqual({
    kind: "refused",
    why: UNAVAILABLE,
  });
  for (let at = 8; at < 16; at += 1)
    await openedOk(host, "other", { ...opened, lease: `lease-${at}` });
  for (let at = 0; at < 16; at += 1)
    closing.push(host.close(at < 8 ? "person" : "other", `lease-${at}`));
  expect(
    await host.open("third", { ...opened, lease: "seventeenth" }, never),
  ).toEqual({
    kind: "refused",
    why: UNAVAILABLE,
  });
  await turn();
  releases.forEach((release) => release());
  await Promise.all(closing);
  await openedOk(host, "third", { ...opened, lease: "seventeenth" });
  const stopping = host.stop();
  await turn();
  releases.forEach((release) => release());
  await stopping;
});

test("root shutdown owns terminal retirement and closes admission without an explicit stop", async () => {
  const { host, spawned, owner } = plain();
  try {
    await openedOk(host, "person", opened);
    await runtime.dispose();
    expect(spawned[0]!.stopped).toBe(1);
    expect(
      await host.open("person", { ...opened, lease: "after-stop" }, never),
    ).toEqual({
      kind: "refused",
      why: UNAVAILABLE,
    });
    expect(owner.activeChildren).toBe(0);
  } finally {
    await host.stop();
  }
});

test("closing a terminal joins its process before it resolves", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let stops = 0;
  const { host } = harness({
    launch: recorded,
    start: (all) =>
      startWith(all, () => ({
        write: () => true,
        resize: () => true,
        stop: async () => {
          stops += 1;
          entered.resolve();
          await release.promise;
        },
      })),
    runtime,
    report: () => {},
  });
  await openedOk(host, "person", opened);
  const closing = host.close("person", opened.lease);
  let closed = false;
  void closing.then(() => {
    closed = true;
  });
  try {
    await entered.promise;
    await turn();
    expect(closed).toBe(false);
    expect(stops).toBe(1);
  } finally {
    release.resolve();
    await closing;
    await host.stop();
  }
  expect(stops).toBe(1);
});

test("root shutdown cancels a held lookup and fences its late command", async () => {
  const lookup = Promise.withResolvers<Launch>();
  const { host, spawned, owner } = harness({
    launch: () => lookup.promise,
    start: (all) => startWith(all, recording),
    runtime,
    report: () => {},
  });
  const opening = host.open("person", opened, never);
  await runtime.dispose();
  expect(await opening).toEqual({ kind: "refused", why: UNAVAILABLE });
  expect(owner.activeChildren).toBe(0);
  lookup.resolve({ kind: "launch", command: RECORDED });
  await turn();
  expect(spawned).toHaveLength(0);
});

test("the launch lookup still expires after five seconds and cannot start on late completion", async () => {
  const lookup = Promise.withResolvers<Launch>();
  const { host, spawned, clock } = harness({
    launch: () => lookup.promise,
    start: (all) => startWith(all, recording),
    runtime,
    report: () => {},
  });
  let settled = false;
  const opening = host.open("person", opened, never).finally(() => {
    settled = true;
  });
  await turn();
  expect(clock.pending()).toEqual([LOOKUP_MS]);
  clock.advance(LOOKUP_MS - 1);
  await turn();
  expect(settled).toBe(false);
  clock.advance(1);
  expect(await opening).toEqual({ kind: "refused", why: UNAVAILABLE });
  lookup.resolve({ kind: "launch", command: RECORDED });
  await host.stop();
  expect(spawned).toHaveLength(0);
});

test("a launch the Tendy's daemon refuses in words is answered in those words, and nothing starts", async () => {
  const { host, spawned } = harness({
    launch: async () => ({
      kind: "refused",
      why: "Moss has ended, so it has no terminal.",
    }),
    start: (all) => startWith(all, recording),
    runtime,
    report: () => {},
  });
  expect(await host.open("person", opened, never)).toEqual({
    kind: "refused",
    why: "Moss has ended, so it has no terminal.",
  });
  expect(spawned).toHaveLength(0);
  await host.stop();
});

for (const trigger of ["end", "root shutdown"] as const) {
  test(`a ${trigger} while the terminal starts retains the returned process until retirement`, async () => {
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let shutdown: Promise<void> | null = null;
    let stops = 0;
    const { host } = harness({
      launch: recorded,
      start: () => async (_cmd, _size, heard) => {
        if (trigger === "end") heard.end();
        else shutdown = runtime.dispose();
        return {
          kind: "started",
          terminal: {
            write: () => true,
            resize: () => true,
            stop: async () => {
              stops += 1;
              entered.resolve();
              await release.promise;
            },
          },
        };
      },
      runtime,
      report: () => {},
    });
    let answered = false;
    const opening = host.open("person", opened, never).then((answer) => {
      answered = true;
      return answer;
    });
    await entered.promise;
    let retired = false;
    const closing = host.close("person", opened.lease).then(() => {
      retired = true;
    });
    try {
      await turn();
      expect(answered).toBe(false);
      expect(retired).toBe(false);
      expect(stops).toBe(1);
    } finally {
      release.resolve();
      await opening;
      await closing;
      await shutdown;
      await host.stop();
    }
    expect(stops).toBe(1);
  });
}

test("failed retirement keeps its lease reserved and propagates through the daemon owner", async () => {
  const failing = createDaemonRuntime();
  const failed = new Error("fixture could not observe process exit");
  let stops = 0;
  const { host } = harness({
    launch: recorded,
    start: (all) =>
      startWith(all, () => ({
        write: () => true,
        resize: () => true,
        stop: async () => {
          stops += 1;
          throw failed;
        },
      })),
    runtime: failing,
    report: () => {},
  });
  await openedOk(host, "person", opened);
  await expect(host.close("person", opened.lease)).rejects.toBe(failed);
  expect(await host.open("person", opened, never)).toEqual({
    kind: "refused",
    why: UNAVAILABLE,
  });
  await expect(host.close("person", opened.lease)).rejects.toBe(failed);
  await expect(host.stop()).rejects.toBe(failed);
  await expect(failing.dispose()).rejects.toThrow("did not stop cleanly");
  expect(stops).toBe(1);
});

test("successful repeated open and close cycles release identity and scope registrations", async () => {
  const { host, spawned, owner } = plain();
  for (let at = 0; at < 40; at += 1) {
    await openedOk(host, "person", opened);
    await host.close("person", opened.lease);
  }
  expect(spawned.every((one) => one.stopped === 1)).toBe(true);
  await host.stop();
  expect(owner.activeChildren).toBe(0);
});

for (const trigger of [
  "a read that goes away",
  "a reader that stops asking",
  "end",
  "a read that goes away, with a report that throws",
] as const) {
  test(`failed retirement after ${trigger} reports once before shutdown and retains failed custody`, async () => {
    const failing = createDaemonRuntime();
    const failed = new Error("fixture retirement failed");
    const attempted = Promise.withResolvers<void>();
    let stops = 0;
    const { host, spawned, reports, clock } = harness({
      launch: recorded,
      start: (all) =>
        startWith(all, () => ({
          write: () => true,
          resize: () => true,
          stop: async () => {
            stops += 1;
            attempted.resolve();
            throw failed;
          },
        })),
      runtime: failing,
      report: () => {
        if (trigger.endsWith("throws")) throw new Error("the report failed");
      },
    });
    try {
      await openedOk(host, "person", opened);
      if (trigger.startsWith("a read that")) {
        const reader = new AbortController();
        const reading = host.read("person", opened.lease, reader.signal);
        reader.abort();
        await reading;
      } else if (trigger === "end") spawned[0]!.heard.end();
      else clock.advance(READER_GONE_MS);
      await attempted.promise;
      await turn();
      expect(reports).toEqual([failed]);
      expect(await host.open("person", opened, never)).toEqual({
        kind: "refused",
        why: UNAVAILABLE,
      });
      await expect(host.close("person", opened.lease)).rejects.toBe(failed);
      await expect(host.close("person", opened.lease)).rejects.toBe(failed);
      await expect(host.stop()).rejects.toBe(failed);
      await expect(failing.dispose()).rejects.toThrow("did not stop cleanly");
      expect(stops).toBe(1);
      expect(reports).toEqual([failed]);
    } finally {
      await Promise.allSettled([host.stop(), failing.dispose()]);
    }
  });
}

test("a read waits for output and answers as soon as it comes; one that hears nothing answers empty after its wait", async () => {
  const { host, spawned, clock } = plain();
  try {
    await openedOk(host, "person", opened);
    const waiting = host.read("person", opened.lease, never);
    await turn();
    spawned[0]!.heard.data(new TextEncoder().encode("ready\r\n"));
    expect(Buffer.from(bytesOf(await waiting)).toString()).toBe("ready\r\n");
    const quiet = host.read("person", opened.lease, never);
    await turn();
    clock.advance(READ_WAIT_MS);
    expect(await quiet).toEqual({ kind: "output", chunks: [] });
  } finally {
    await host.stop();
  }
});

test("output is read in chunks of at most 8192 bytes, in the order it came", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    const said = Array.from({ length: 20_000 }, (_, at) => at % 251);
    spawned[0]!.heard.data(new Uint8Array(said.slice(0, 5_000)));
    spawned[0]!.heard.data(new Uint8Array(said.slice(5_000)));
    const read = await host.read("person", opened.lease, never);
    expect(
      read.kind === "output"
        ? read.chunks.map((chunk) => Buffer.from(chunk, "base64").length)
        : [],
    ).toEqual([5_000, 8_192, 6_808]);
    expect(bytesOf(read)).toEqual(said);
  } finally {
    await host.stop();
  }
});

test("a newer read takes over from one that still waits, which answers empty", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    const older = host.read("person", opened.lease, never);
    await turn();
    const newer = host.read("person", opened.lease, never);
    expect(await older).toEqual({ kind: "output", chunks: [] });
    spawned[0]!.heard.data(new TextEncoder().encode("x"));
    expect(bytesOf(await newer)).toEqual([120]);
  } finally {
    await host.stop();
  }
});

test("a shell that exits by itself is read as closed after what it printed, and its lease is gone after", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    spawned[0]!.heard.data(new TextEncoder().encode("logout\r\n"));
    spawned[0]!.heard.end();
    await turn();
    expect(spawned[0]!.stopped).toBe(1);
    expect(
      Buffer.from(
        bytesOf(await host.read("person", opened.lease, never)),
      ).toString(),
    ).toBe("logout\r\n");
    expect(await host.read("person", opened.lease, never)).toEqual({
      kind: "closed",
    });
    expect(await host.read("person", opened.lease, never)).toEqual({
      kind: "refused",
      why: UNAVAILABLE,
    });
    expect(host.write("person", opened.lease, base64([65]))).toEqual({
      kind: "refused",
      why: UNAVAILABLE,
    });
    await openedOk(host, "person", opened);
  } finally {
    await host.stop();
  }
});

test("a terminal whose reader stops asking for twenty seconds is ended, as when its page reloads", async () => {
  const { host, spawned, clock } = plain();
  try {
    await openedOk(host, "person", opened);
    const reading = host.read("person", opened.lease, never);
    await turn();
    clock.advance(READ_WAIT_MS);
    expect(await reading).toEqual({ kind: "output", chunks: [] });
    clock.advance(READER_GONE_MS - 1);
    await turn();
    expect(spawned[0]!.stopped).toBe(0);
    clock.advance(1);
    await turn();
    expect(spawned[0]!.stopped).toBe(1);
    expect(await host.read("person", opened.lease, never)).toEqual({
      kind: "refused",
      why: UNAVAILABLE,
    });
  } finally {
    await host.stop();
  }
});

test("a read that goes away ends its terminal, as the old stream did when its viewer left", async () => {
  const { host, spawned } = plain();
  try {
    await openedOk(host, "person", opened);
    const reader = new AbortController();
    const reading = host.read("person", opened.lease, reader.signal);
    await turn();
    reader.abort();
    await reading;
    await turn();
    expect(spawned[0]!.stopped).toBe(1);
  } finally {
    await host.stop();
  }
});

test("a reader that keeps asking keeps its terminal for as long as it asks", async () => {
  const { host, spawned, clock } = plain();
  try {
    await openedOk(host, "person", opened);
    for (let round = 0; round < 6; round += 1) {
      const reading = host.read("person", opened.lease, never);
      await turn();
      clock.advance(READ_WAIT_MS);
      await reading;
    }
    expect(spawned[0]!.stopped).toBe(0);
  } finally {
    await host.stop();
  }
});

test("a Tendy that ends takes its terminals with it, and they are read as closed", async () => {
  const { host, spawned } = plain();
  const other = TendyId.spelled("t-fern");
  try {
    await openedOk(host, "person", opened);
    await openedOk(host, "person", {
      ...opened,
      lease: "fern-one",
      tendy: other,
    });
    await host.keepFor((tendy) => tendy !== MOSS);
    expect(spawned.map((one) => one.stopped)).toEqual([1, 0]);
    expect(await host.read("person", opened.lease, never)).toEqual({
      kind: "closed",
    });
  } finally {
    await host.stop();
  }
});

test("the shipped runtime carries real PTY input, output and resize through a terminal", async () => {
  const shell = command(
    "/bin/sh",
    [
      "-c",
      "stty size; printf 'READY\\n'; read value; stty size; printf 'VALUE:%s\\n' \"$value\"; read finish",
    ],
    "/",
  );
  const host = terminals({
    scope: runtime.scope("serve"),
    launch: async () => ({
      kind: "launch",
      command: {
        ...shell,
        env: [["PATH", process.env.PATH ?? "/usr/bin:/bin"]],
      },
    }),
    start: realWorld().processes.terminal,
    timers: manualClock(FAKE_START),
    report: () => {},
  });
  let text = "";
  const until = async (expected: string): Promise<void> => {
    while (!text.includes(expected)) {
      const read:
        TerminalRead | { readonly kind: "refused"; readonly why: string } =
        await host.read("person", "pty-proof", never);
      if (read.kind !== "output")
        throw new Error(`the terminal ended before ${expected}: ${text}`);
      text += Buffer.from(bytesOf(read)).toString();
    }
  };
  try {
    await openedOk(host, "person", { ...opened, lease: "pty-proof" });
    await until("READY");
    expect(text).toContain("24 80");
    host.resize("person", "pty-proof", 30, 100);
    host.write(
      "person",
      "pty-proof",
      Buffer.from("from-the-page\n").toString("base64"),
    );
    await until("VALUE:from-the-page");
    expect(text).toContain("30 100");
    await host.close("person", "pty-proof");
  } finally {
    await host.stop();
  }
});
