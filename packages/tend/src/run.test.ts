import { describe, expect, test } from "bun:test";

import { BuildId, TendyId, type Answer } from "../../protocol/src/index";
import { fakeWorld, type FakeWorld } from "../../world/src/fake";
import { FROM_UNKNOWN, localMachine } from "../../world/src/index";
import { done } from "./answers";
import { CallName, ToolkitId } from "./ids";
import { toolkitCaller, type Settled } from "./ports";
import { deadlineWords, settleTool, UNWATCHED, type RunWatch } from "./run";
import {
  TOOL_DEADLINE_MS,
  type Host,
  type Opening,
  type Store,
  type Tend,
} from "./tend";
import type { Tool } from "./tool";

const CALL = CallName.spelled("shelf.count");

const store: Store = {
  get: async () => null,
  put: async () => ({ kind: "written" }),
  remove: async () => ({ kind: "written" }),
  keys: async () => [],
  update: async () => ({ kind: "written" }),
  transact: async () => ({ kind: "written" }),
};

const host = new Proxy({} as Host, {
  get: (_target, verb) => () => {
    throw new Error(`${String(verb)} reached the host`);
  },
});

const openingIn = (fake: FakeWorld): Opening => ({
  host,
  caller: toolkitCaller(TendyId.spelled("t-fern")),
  madeBy: { kind: "caller" },
  machine: localMachine(),
  build: BuildId.spelled("test.1"),
  builtFrom: FROM_UNKNOWN,
  world: fake.world,
  folders: "/under/toolkits",
  store,
  toolkit: ToolkitId.spelled("shelf"),
});

const toolOf = (call: (tend: Tend) => Promise<Answer>): Tool => ({
  says: "Counts the shelf.",
  input: { shelf: "string" },
  onlyReads: true,
  calledBy: "anyone",
  call,
});

const never = (): Promise<Answer> => new Promise<Answer>(() => {});

const untilThrown = (tend: Tend): Promise<Answer> =>
  new Promise<Answer>((_resolve, reject) =>
    tend.signal.addEventListener(
      "abort",
      () => reject(new Error("its call ended")),
      { once: true },
    ),
  );

type Reported = { readonly what: string; readonly words: string };

const watching = (signal: AbortSignal, reported: Reported[]): RunWatch =>
  stoppedBy(signal, new AbortController().signal, reported);

const stoppedBy = (
  signal: AbortSignal,
  stopping: AbortSignal,
  reported: Reported[],
): RunWatch => ({
  kind: "watched",
  signal,
  stopping,
  span: (_name, work) => work(),
  report: (what, error) =>
    reported.push({
      what,
      words: error instanceof Error ? error.message : String(error),
    }),
});

const shown = (settled: Settled): string =>
  settled.kind === "answered"
    ? `${settled.answer.kind}`
    : `${settled.refusal.kind.kind}: ${settled.refusal.why}`;

const shownRefusal = (settled: Settled): string =>
  settled.kind === "answered" && settled.answer.kind === "refused"
    ? `${settled.answer.refusal.kind.kind}: ${settled.answer.refusal.why}`
    : shown(settled);

const drained = (): Promise<void> =>
  new Promise<void>((resolve) => setImmediate(resolve));

describe("a tool's run", () => {
  test("input that does not fit the tool's shape is refused as invalid, naming the call, and the tool never runs, watched or not", async () => {
    const fake = fakeWorld(0);
    const ran: string[] = [];
    const tool = toolOf(async () => {
      ran.push("ran");
      return done("counted", "3");
    });
    const watches: readonly RunWatch[] = [
      UNWATCHED,
      watching(new AbortController().signal, []),
    ];
    const answers = await Promise.all(
      watches.map((watch) =>
        settleTool(openingIn(fake), CALL, tool, { shelf: 3 }, watch),
      ),
    );
    expect(
      answers
        .map(shownRefusal)
        .every((words) => words.startsWith("invalid: shelf.count: ")),
    ).toBe(true);
    expect(new Set(answers.map(shownRefusal)).size).toBe(1);
    expect(ran).toEqual([]);
  });

  test("a call cancelled while it runs answers gone with the reason, leaves no timer, and the throw its ending causes is not reported as a crash", async () => {
    const fake = fakeWorld(0);
    const stop = new AbortController();
    const reported: Reported[] = [];
    const thrown = Promise.withResolvers<void>();
    const tool = toolOf((tend) =>
      untilThrown(tend).finally(() => thrown.resolve()),
    );
    const settling = settleTool(
      openingIn(fake),
      CALL,
      tool,
      { shelf: "top" },
      watching(stop.signal, reported),
    );
    await drained();
    stop.abort(new Error("the person stopped it"));
    expect(shown(await settling)).toBe(
      "gone: the call was cancelled: the person stopped it",
    );
    await thrown.promise;
    await drained();
    expect(reported).toEqual([]);
    expect(fake.clock.pending()).toEqual([]);
  });

  test("a call cancelled because the daemon is stopping answers unreachable with the reason, never gone, whether it was running or had not started", async () => {
    const fake = fakeWorld(0);
    const daemon = new AbortController();
    const signal = AbortSignal.any([
      daemon.signal,
      new AbortController().signal,
    ]);
    const reported: Reported[] = [];
    const ran: string[] = [];
    const running = settleTool(
      openingIn(fake),
      CALL,
      toolOf((tend) => untilThrown(tend)),
      { shelf: "top" },
      stoppedBy(signal, daemon.signal, reported),
    );
    await drained();
    daemon.abort(new Error("the daemon is stopping"));
    const unstarted = settleTool(
      openingIn(fake),
      CALL,
      toolOf(async () => {
        ran.push("ran");
        return done("counted", "3");
      }),
      { shelf: "top" },
      stoppedBy(signal, daemon.signal, reported),
    );
    expect([
      shown(await running),
      shown(await unstarted),
      ran,
      reported,
    ]).toEqual([
      "unreachable: the call was cancelled: the daemon is stopping",
      "unreachable: the call was cancelled: the daemon is stopping",
      [],
      [],
    ] as never);
  });

  test("cancelling a watched call before its first microtask prevents tool entry", async () => {
    const fake = fakeWorld(0);
    const stop = new AbortController();
    const ran: string[] = [];
    const reported: Reported[] = [];
    const settling = settleTool(
      openingIn(fake),
      CALL,
      toolOf(async () => {
        ran.push("ran");
        return done("counted", "3");
      }),
      { shelf: "top" },
      watching(stop.signal, reported),
    );
    stop.abort(new Error("dropped before it ran"));
    expect(shown(await settling)).toBe(
      "gone: the call was cancelled: dropped before it ran",
    );
    await drained();
    expect(ran).toEqual([]);
    expect(reported).toEqual([]);
    expect(fake.clock.pending()).toEqual([]);
  });

  test("a call already cancelled answers gone and never runs the tool", async () => {
    const fake = fakeWorld(0);
    const stop = new AbortController();
    stop.abort(new Error("dropped before it ran"));
    const ran: string[] = [];
    const tool = toolOf(async () => {
      ran.push("ran");
      return done("counted", "3");
    });
    expect(
      shown(
        await settleTool(
          openingIn(fake),
          CALL,
          tool,
          { shelf: "top" },
          watching(stop.signal, []),
        ),
      ),
    ).toBe("gone: the call was cancelled: dropped before it ran");
    expect(ran).toEqual([]);
  });

  test("a tool still running at its deadline answers unreachable in the shared words, only a watched run reports it, and the throw its ending causes is no crash", async () => {
    const fake = fakeWorld(0);
    const reported: Reported[] = [];
    const thrown = Promise.withResolvers<void>();
    const watched = settleTool(
      openingIn(fake),
      CALL,
      toolOf((tend) => untilThrown(tend).finally(() => thrown.resolve())),
      { shelf: "top" },
      watching(new AbortController().signal, reported),
    );
    const unwatched = settleTool(
      openingIn(fake),
      CALL,
      toolOf(never),
      { shelf: "top" },
      UNWATCHED,
    );
    await drained();
    fake.clock.advance(TOOL_DEADLINE_MS);
    const words = `unreachable: ${deadlineWords(CALL, true)}`;
    expect([shown(await watched), shown(await unwatched)]).toEqual([
      words,
      words,
    ]);
    await thrown.promise;
    await drained();
    expect(reported).toEqual([
      {
        what: "shelf.count ran past its deadline",
        words: deadlineWords(CALL, true),
      },
    ]);
    expect(fake.clock.pending()).toEqual([]);
  });

  test("a call that changes things and runs past its deadline says what it was called with, in the fields short enough to name it, and what is reported leaves them out", async () => {
    const fake = fakeWorld(0);
    const reported: Reported[] = [];
    const settling = settleTool(
      openingIn(fake),
      CALL,
      {
        ...toolOf(never),
        onlyReads: false,
        input: {
          owner: "string",
          number: "number",
          head: "string",
          quiet: "boolean",
          body: "string",
        },
      },
      {
        owner: "o",
        number: 7,
        head: "a1b2c3d",
        quiet: true,
        body: "one\ntwo",
      },
      watching(new AbortController().signal, reported),
    );
    await drained();
    fake.clock.advance(TOOL_DEADLINE_MS);
    expect([shown(await settling), reported.map((one) => one.words)]).toEqual([
      "unreachable: shelf.count did not answer within 60 s, so it was cancelled. It had started and it changes things, so look whether its change was made before calling it again. It was called with owner o, number 7, head a1b2c3d, quiet true.",
      [deadlineWords(CALL, false)],
    ]);
  });

  test("a tool that throws answers unreachable with what it threw, and only a watched run reports the crash", async () => {
    const fake = fakeWorld(0);
    const reported: Reported[] = [];
    const tool = toolOf(async () => {
      throw new Error("the shelf fell");
    });
    const watched = await settleTool(
      openingIn(fake),
      CALL,
      tool,
      { shelf: "top" },
      watching(new AbortController().signal, reported),
    );
    const unwatched = await settleTool(
      openingIn(fake),
      CALL,
      tool,
      { shelf: "top" },
      UNWATCHED,
    );
    expect([shown(watched), shown(unwatched)]).toEqual([
      "unreachable: shelf.count failed: the shelf fell",
      "unreachable: shelf.count failed: the shelf fell",
    ]);
    expect(reported).toEqual([
      { what: "shelf.count crashed", words: "the shelf fell" },
    ]);
    expect(fake.clock.pending()).toEqual([]);
  });
});
