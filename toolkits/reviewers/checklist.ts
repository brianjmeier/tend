import {
  decodedOr,
  done,
  flag,
  refused,
  struct,
  text,
  whole,
  type Answer,
  type Stored,
  type Tend,
} from "tend";
import type { At } from "./guardians";
import {
  EMPTY,
  isExercised,
  linesOf,
  pending,
  run,
  STEPS,
  tally,
  update,
  type Run,
  type Update,
} from "./progress";
import { NOT_EXERCISED } from "./words";

export const LIVE = "reviewers.liveProgress";
export const STATES = [
  "started",
  "done",
  "skipped",
  "stopped",
  "not rerun",
  "experiment",
] as const;
export const PROGRESS =
  "Report a check on the pull request assigned to you. Give the full head, step, state and one public line of evidence. Keep findings and verdicts for review.post.";
export const INPUT = {
  head: "string",
  step: { type: "string", enum: STEPS },
  state: { type: "string", enum: STATES },
  line: "string",
} as const;
export const live = (tend: Tend): boolean => {
  const read = tend.setting(LIVE, flag);
  return read.kind === "value" && read.value;
};

type Checks = At & {
  readonly reviewer: string;
  readonly run: Run;
  readonly revision: number;
  readonly sent: number;
  readonly next: number;
  readonly busy: number;
  readonly sealed: boolean;
};
const checks = struct<Checks>({
  head: text,
  round: whole,
  reviewer: text,
  run,
  revision: whole,
  sent: whole,
  next: whole,
  busy: whole,
  sealed: flag,
});
const read = (raw: unknown, at: At): Checks | null => {
  const found = decodedOr<Checks | null>(checks, raw, null);
  return found !== null && found.head === at.head && found.round === at.round
    ? found
    : null;
};
const keyOf = (key: string) => `progress ${key}`;
export const checksAt = async (tend: Tend, key: string, at: At) =>
  read(await tend.store.get(keyOf(key)), at);
export const evidence = async (tend: Tend, key: string, at: At) => {
  const current = await checksAt(tend, key, at);
  return current === null ? [] : linesOf(current.run);
};
export const exercised = async (
  tend: Tend,
  key: string,
  at: At,
): Promise<boolean> => {
  const current = await checksAt(tend, key, at);
  return current !== null && isExercised(current.run);
};
const lost = () =>
  refused("unreachable", "Could not save the review checklist. Try again.");
const locked = () =>
  refused(
    "invalid",
    "The progress comment is being updated. Try again when that finishes.",
  );

export const record = async (
  tend: Tend,
  key: string,
  at: At,
  reviewer: string,
  input: Update,
  mayRecord: (stored: Stored) => Answer | null,
): Promise<Answer> => {
  let result: Answer = lost();
  const saved = await tend.store.transact((stored) => {
    const changes = new Map<string, Checks>();
    const blocked = mayRecord(stored);
    if (blocked) {
      result = blocked;
      return changes;
    }
    const previous = read(stored.get(keyOf(key)), at);
    const before = previous?.reviewer === reviewer ? previous : null;
    const next = update(before?.run ?? EMPTY, input);
    if (typeof next === "string") {
      result = refused("invalid", next);
      return changes;
    }
    result = done("progress", tally(next));
    return changes.set(keyOf(key), {
      head: at.head,
      round: at.round,
      reviewer,
      run: next,
      revision: (before?.revision ?? 0) + 1,
      sent: before?.sent ?? 0,
      next: before?.next ?? 0,
      busy: before?.busy ?? 0,
      sealed: false,
    });
  });
  return saved.kind === "written" ? result : lost();
};

export const finish = async (
  tend: Tend,
  key: string,
  at: At,
  reviewer: string,
  mustExercise: boolean,
): Promise<Answer | null> => {
  const required = mustExercise || live(tend);
  if (!required && (await checksAt(tend, key, at)) === null) return null;
  const now = tend.world.clock.now();
  let refusal: Answer | null = null;
  const saved = await tend.store.update(keyOf(key), (raw) => {
    const current = read(raw, at);
    if (current === null && !required) return raw;
    const missing = pending(
      current?.reviewer === reviewer ? current.run : EMPTY,
    );
    if (missing.length > 0 || current === null) {
      refusal = refused(
        "invalid",
        `Use review-approval.progress to finish these checks before posting. Give an outcome or explain why each was skipped or stopped. ${missing.join(", ")}.`,
      );
      return raw;
    }
    if (mustExercise && !isExercised(current.run)) {
      refusal = refused("invalid", NOT_EXERCISED);
      return raw;
    }
    if (current.busy > now) {
      refusal = locked();
      return raw;
    }
    const completed = update(current.run, {
      step: STEPS[7],
      state: "done",
      line: "Written",
    });
    return {
      ...current,
      sealed: true,
      run: typeof completed === "string" ? current.run : completed,
    };
  });
  return saved.kind === "written" ? refusal : lost();
};

export type Snapshot = {
  readonly commit: string;
  readonly done: number;
  readonly of: number;
  readonly lines: readonly string[];
  readonly held: boolean;
};
export type Ref = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
};

const EDIT_MS = 30_000;
export const flush = async (
  tend: Tend,
  key: string,
  at: At,
  reviewer: string,
  held: boolean,
  send: (snapshot: Snapshot, line: string) => Promise<Answer>,
): Promise<Answer | null> => {
  const now = tend.world.clock.now();
  const due = (current: Checks | null): current is Checks =>
    current !== null &&
    current.reviewer === reviewer &&
    current.busy <= now &&
    (held ||
      (!current.sealed &&
        current.sent !== current.revision &&
        now >= current.next));
  if (!live(tend) || !due(await checksAt(tend, key, at))) return null;
  const claim: { current: Checks | null } = { current: null };
  const saved = await tend.store.update(keyOf(key), (raw) => {
    const current = read(raw, at);
    if (!due(current)) return raw;
    claim.current = {
      ...current,
      busy: now + 3 * EDIT_MS,
      next: now + EDIT_MS,
    };
    return claim.current;
  });
  if (saved.kind !== "written") return lost();
  const current = claim.current;
  if (current === null) return null;
  const { done, of, words } = tally(current.run);
  let sent = false;
  try {
    const result = await send(
      { commit: at.head, done, of, lines: linesOf(current.run), held },
      held ? "Review checks complete" : words,
    );
    sent = result.kind === "done";
    return result;
  } finally {
    await tend.store.update(keyOf(key), (raw) => {
      const latest = read(raw, at);
      if (
        latest === null ||
        latest.reviewer !== reviewer ||
        latest.busy !== current.busy
      )
        return raw;
      return {
        ...latest,
        busy: 0,
        sent: sent ? current.revision : latest.sent,
      };
    });
  }
};
