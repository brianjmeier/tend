import {
  placeWordsOf,
  type Answer,
  type CheckId,
  type TendyId,
} from "../../protocol/src/index";
import {
  type HttpAnswer,
  type MachineId,
  type Output,
} from "../../world/src/index";
import { doneAll, queued, refused } from "./answers";
import { notOnRoster } from "./holding";
import type { Gated, MadeBy, RosterEntry } from "./ports";
import { TOOL_DEADLINE_MS, type RunAsked, type Tend } from "./tend";

const SHELL = "/bin/sh";

const FETCH_TOOL = "fetch";

export const OUTPUT_AT_MOST = 64 * 1024;

export const ACT_ENDED = "the call this ran in ended, so it was stopped";

export const ENDED_UNJUDGED =
  "the call this was asked in ended before Safety decided, so it did not run";

export const ranPastWords = (line: string): string =>
  `the command \`${line}\` ran past ${TOOL_DEADLINE_MS / 1000} s, so it was stopped: look whether what it changes was changed before you run it again`;

export const fetchPastWords = (url: string): string =>
  `${url} did not answer within ${TOOL_DEADLINE_MS / 1000} s, so the fetch was stopped`;

export const notStartedWords = (line: string, why: string): string =>
  `the command \`${line}\` did not start: ${why}`;

export const unreachedWords = (url: string, why: string): string =>
  `${url} could not be reached: ${why}`;

export const awayActWords = (entry: RosterEntry, here: MachineId): string =>
  `${entry.name} runs on ${placeWordsOf(entry.machine)}, not ${placeWordsOf(here)}, so this one did not run here`;

export const gatedRun = (line: string, cwd: string): Gated => ({
  kind: "command",
  line,
  cwd,
});

export const gatedFetch = (url: string, cwd: string): Gated => ({
  kind: "program",
  tool: FETCH_TOOL,
  input: { url },
  callKind: "web",
  subject: url,
  cwd,
});

export type OwnJudged =
  | { readonly kind: "allowed" }
  | { readonly kind: "refused"; readonly reason: string }
  | { readonly kind: "pending"; readonly check: CheckId }
  | { readonly kind: "cancelled" };

export type OwnActs = {
  readonly stopped: AbortSignal;
  readonly beforeRun?: () => Answer | null;
  entry(tendy: TendyId): RosterEntry | null;
  folder(entry: RosterEntry): Promise<string>;
  judged(
    entry: RosterEntry,
    gated: Gated,
    madeBy: MadeBy,
    signal: AbortSignal,
  ): Promise<OwnJudged>;
};

type Kept = { readonly text: string; readonly cut: string | null };

const kept = (named: string, bytes: Uint8Array): Kept => {
  const text = new TextDecoder().decode(bytes.subarray(0, OUTPUT_AT_MOST), {
    stream: true,
  });
  return {
    text,
    cut:
      bytes.length > OUTPUT_AT_MOST
        ? `${named} was ${bytes.length} bytes and its first ${OUTPUT_AT_MOST} are kept`
        : null,
  };
};

const HALF = OUTPUT_AT_MOST / 2;

const isContinuation = (byte: number): boolean => (byte & 0xc0) === 0x80;

const keptEnds = (named: string, bytes: Uint8Array): Kept => {
  if (bytes.length <= OUTPUT_AT_MOST) return kept(named, bytes);
  const head = new TextDecoder().decode(bytes.subarray(0, HALF), {
    stream: true,
  });
  let from = bytes.length - HALF;
  while (from < bytes.length && isContinuation(bytes[from]!)) from += 1;
  return {
    text: `${head}\n…\n${new TextDecoder().decode(bytes.subarray(from))}`,
    cut: `${named} was ${bytes.length} bytes and its first ${HALF} and last ${HALF} are kept`,
  };
};

const cutOf = (kepts: readonly Kept[]): string | null => {
  const cuts = kepts.flatMap((one) => (one.cut === null ? [] : [one.cut]));
  return cuts.length === 0 ? null : cuts.join("; ");
};

const reached = async (
  acts: OwnActs,
  tend: Tend,
  by: TendyId,
  gatedOf: (cwd: string) => Gated,
  pastWords: string,
  act: (cwd: string, signal: AbortSignal) => Promise<Answer>,
): Promise<Answer> => {
  const entry = acts.entry(by);
  if (entry === null) return refused("denied", notOnRoster(by));
  if (entry.machine !== tend.machine)
    return refused("invalid", awayActWords(entry, tend.machine));
  const cwd = await acts.folder(entry);
  const signal = AbortSignal.any([acts.stopped, tend.signal]);
  const denied = acts.beforeRun?.();
  if (denied) return denied;
  const judged = await acts.judged(entry, gatedOf(cwd), tend.madeBy, signal);
  if (judged.kind === "refused") return refused("denied", judged.reason);
  if (judged.kind === "pending")
    return queued(`the gate to decide ${judged.check}`, "gate");
  if (judged.kind === "cancelled") return refused("gone", ENDED_UNJUDGED);
  const over = new AbortController();
  const timer = tend.world.clock.setTimeout(
    () => over.abort(new Error("late")),
    TOOL_DEADLINE_MS,
  );
  try {
    // A tool can still be running after Stop. Its command or fetch
    // needs its own permission until the instant the operation starts.
    const revoked = acts.beforeRun?.();
    if (revoked) return revoked;
    return await act(cwd, AbortSignal.any([signal, over.signal]));
  } catch (error) {
    if (over.signal.aborted) return refused("unreachable", pastWords);
    if (signal.aborted) return refused("gone", ACT_ENDED);
    throw error;
  } finally {
    tend.world.clock.clearTimeout(timer);
  }
};

const ranAnswer = (line: string, output: Output): Answer => {
  if (output.exit.kind === "not-started")
    return refused("unreachable", notStartedWords(line, output.exit.why));
  const stdout = keptEnds("stdout", output.stdout);
  const stderr = keptEnds("stderr", output.stderr);
  return doneAll({
    exit: output.exit,
    stdout: stdout.text,
    stderr: stderr.text,
    cut: cutOf([stdout, stderr]),
  });
};

const fetchedAnswer = (url: string, answer: HttpAnswer): Answer => {
  if (answer.kind !== "response")
    return refused("unreachable", unreachedWords(url, answer.why));
  const body = kept("the body", answer.body);
  const header = (wanted: string): string | null =>
    answer.headers.find(([name]) => name.toLowerCase() === wanted)?.[1] ?? null;
  const movesTo =
    answer.status >= 300 && answer.status < 400 ? header("location") : null;
  return doneAll({
    status: answer.status,
    type: header("content-type"),
    body: body.text,
    cut: cutOf([body]),
    movesTo,
  });
};

// shortcut: realRun and realHttp buffer all output before it is cut; switch to processes.pipe and a streamed body when a listener's output is large enough to matter.
export const ownCommand = (
  acts: OwnActs,
  tend: Tend,
  by: TendyId,
  line: string,
  asked: RunAsked,
): Promise<Answer> =>
  reached(
    acts,
    tend,
    by,
    (cwd) => gatedRun(line, cwd),
    ranPastWords(line),
    async (cwd, signal) =>
      ranAnswer(
        line,
        await tend.world.processes.run(
          {
            program: SHELL,
            args: ["-c", line],
            cwd,
            env: Object.entries(tend.world.env.vars()).filter(
              ([name]) => !asked.unset.includes(name),
            ),
            stdin: new Uint8Array(),
          },
          signal,
        ),
      ),
  );

export const ownFetch = (
  acts: OwnActs,
  tend: Tend,
  by: TendyId,
  url: string,
): Promise<Answer> =>
  reached(
    acts,
    tend,
    by,
    (cwd) => gatedFetch(url, cwd),
    fetchPastWords(url),
    async (_cwd, signal) =>
      fetchedAnswer(
        url,
        await tend.world.http.send(
          {
            method: "GET",
            url,
            redirects: "answer",
            socket: null,
            headers: [],
            body: new Uint8Array(),
          },
          signal,
        ),
      ),
  );
