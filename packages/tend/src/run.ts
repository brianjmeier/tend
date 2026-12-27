import {
  isRecord,
  type Answer,
  type Json,
  type Refusal,
} from "../../protocol/src/index";
import { sleep, thrownWords as wordsOf, within } from "../../world/src/index";
import { refusal, refused } from "./answers";
import type { CallName } from "./ids";
import { settledAnswer, type Settled } from "./ports";
import { openTend, TOOL_DEADLINE_MS, type Opening } from "./tend";
import type { Tool } from "./tool";
import { readToolInput } from "./tool-schema";

// The two kinds keep the microtask timing each side always had, and tests read it: unwatched runs the tool up to its first await before the deadline is set, as the SDK did; watched starts it one microtask later, after the deadline, as the daemon did.
export type RunWatch =
  | { readonly kind: "unwatched" }
  | {
      readonly kind: "watched";
      readonly signal: AbortSignal;
      readonly stopping: AbortSignal;
      readonly beforeRun?: () => Refusal | null;
      readonly span: <A>(name: string, work: () => A) => A;
      readonly report: (what: string, error: unknown) => void;
    };

type Watched = Extract<RunWatch, { readonly kind: "watched" }>;

export const deadlineWords = (call: CallName, onlyReads: boolean): string =>
  `${call} did not answer within ${TOOL_DEADLINE_MS / 1000} s, so it was cancelled. ${onlyReads ? "It only reads, so calling it again changes nothing." : "It had started and it changes things, so look whether its change was made before calling it again."}`;

const NAMED_AT_MOST = 120;

const namedIn = (value: Json, at: string): readonly string[] => {
  if (isRecord(value))
    return Object.entries(value).flatMap(([field, one]) =>
      namedIn(one as Json, at === "" ? field : `${at}.${field}`),
    );
  const said =
    typeof value === "number" ||
    typeof value === "boolean" ||
    (typeof value === "string" &&
      value !== "" &&
      value.length <= NAMED_AT_MOST &&
      !value.includes("\n"));
  return said ? [`${at} ${value}`] : [];
};

const toldLate = (call: CallName, onlyReads: boolean, input: Json): string => {
  const words = deadlineWords(call, onlyReads);
  const named = onlyReads ? [] : namedIn(input, "");
  return named.length === 0
    ? words
    : `${words} It was called with ${named.join(", ")}.`;
};

export const UNWATCHED: RunWatch = { kind: "unwatched" };

type Race = { readonly settled: Promise<Settled>; release(): void };

const answered = (answer: Answer): Settled => ({ kind: "answered", answer });

const unreached = (why: string): Settled => ({
  kind: "failed",
  refusal: refusal("unreachable", why),
});

const failedWords = (call: CallName, error: unknown): string =>
  `${call} failed: ${wordsOf(error)}`;

export const cancelled = (
  signal: AbortSignal,
  stopping: AbortSignal,
): Settled => ({
  kind: "failed",
  refusal: refusal(
    stopping.aborted ? "unreachable" : "gone",
    `the call was cancelled: ${wordsOf(signal.reason)}`,
  ),
});

const unwatchedRace = (
  on: Opening,
  call: CallName,
  tool: Tool,
  input: Json,
  run: () => Promise<Answer>,
): Race => {
  const calling = (async (): Promise<Answer> => run())().then(
    answered,
    (error: unknown): Settled => unreached(failedWords(call, error)),
  );
  return {
    settled: within(on.world.clock, TOOL_DEADLINE_MS, calling, (): Settled =>
      unreached(toldLate(call, tool.onlyReads, input)),
    ),
    release: () => {},
  };
};

const watchedRace = (
  on: Opening,
  call: CallName,
  tool: Tool,
  input: Json,
  run: () => Promise<Answer>,
  ended: AbortSignal,
  watch: Watched,
): Race => {
  const { signal, stopping, span, report } = watch;
  const over = new AbortController();
  const stopped = Promise.withResolvers<Settled>();
  const stop = (): void => stopped.resolve(cancelled(signal, stopping));
  signal.addEventListener("abort", stop, { once: true });
  const late = sleep(on.world.clock, TOOL_DEADLINE_MS, over.signal).then(
    (): Settled => {
      report(
        `${call} ran past its deadline`,
        new Error(deadlineWords(call, tool.onlyReads)),
      );
      return unreached(toldLate(call, tool.onlyReads, input));
    },
    () => new Promise<Settled>(() => {}),
  );
  const calling = Promise.resolve()
    .then(() => span(call, run))
    .then(answered)
    .catch((error: unknown): Settled => {
      // A tool that throws because its own call was ended has not crashed.
      if (!ended.aborted) report(`${call} crashed`, error);
      return unreached(failedWords(call, error));
    });
  return {
    settled: Promise.race([calling, stopped.promise, late]),
    release: () => {
      signal.removeEventListener("abort", stop);
      over.abort();
    },
  };
};

export const settleTool = async (
  on: Opening,
  call: CallName,
  tool: Tool,
  input: Json,
  watch: RunWatch,
): Promise<Settled> => {
  const decoded = readToolInput(tool.input, input);
  if (decoded.kind === "refused")
    return answered(refused("invalid", `${call}: ${decoded.why}`));
  if (watch.kind === "watched" && watch.signal.aborted)
    return cancelled(watch.signal, watch.stopping);
  const opened = openTend(on);
  const run = (): Promise<Answer> => {
    // A watched call starts in a later microtask. Permission can change
    // between approval and entry, so check inside the span, next to call.
    if (watch.kind === "watched") {
      if (watch.signal.aborted)
        return Promise.resolve(
          settledAnswer(cancelled(watch.signal, watch.stopping)),
        );
      const denied = watch.beforeRun?.();
      if (denied) return Promise.resolve({ kind: "refused", refusal: denied });
    }
    return tool.call(opened.tend, decoded.input as never);
  };
  const race =
    watch.kind === "watched"
      ? watchedRace(on, call, tool, input, run, opened.tend.signal, watch)
      : unwatchedRace(on, call, tool, input, run);
  try {
    return await race.settled;
  } finally {
    race.release();
    opened.end();
  }
};

export const runTool = async (
  opening: Opening,
  call: CallName,
  tool: Tool,
  input: Json,
): Promise<Answer> =>
  settledAnswer(await settleTool(opening, call, tool, input, UNWATCHED));
