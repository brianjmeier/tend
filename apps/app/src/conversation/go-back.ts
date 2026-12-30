import type { Refused, Waits } from "../../../../packages/client/src/index";
import {
  isParkedSay,
  type Answer,
  type Goes,
  type Pointed,
  type QueuedSay,
  type Row,
  type WorkState,
} from "../../../../packages/protocol/src/index";
import type { Slot } from "../composer/attachments";
import { mayBeDone, outcomeOf } from "../outcome";
import { surelyNotDone } from "./outgoing";

export const EDIT_AFTER_RUN = "Edit after the current run settles.";

export const NO_FORK = "There is no previous message to fork from yet.";

export const NOT_RESTORED = "The earlier message could not be restored.";

export const RESTORING = "Restoring earlier message…";

export type Waiting = {
  readonly key: string;
  readonly words: string;
  readonly goes: Goes;
  readonly pointed: readonly Pointed[];
  readonly sight: number | null;
  readonly slots: readonly Slot[];
};

export type GoingBack = {
  readonly row: number;
  readonly words: string;
  readonly epoch: string;
  readonly answered: boolean;
  readonly was: string;
  readonly waiting: readonly Waiting[];
};

export type Boxed = {
  readonly draft: string;
  readonly files: readonly Slot[];
  readonly goingBack: GoingBack | null;
};

export type Point = { readonly n: number; readonly words: string };

export type Restored =
  | {
      readonly kind: "wentBack";
      readonly words: string;
      readonly replaced: string;
    }
  | {
      readonly kind: "refused";
      readonly why: string;
      readonly mayBeDone: boolean;
    };

export const pointsOf = (rows: readonly Row[]): readonly Point[] => {
  const over =
    rows.filter((one) => one.row.kind === "startedOver").at(-1)?.n ?? -1;
  return rows.flatMap((one) =>
    one.row.kind === "person" && one.n > over && one.row.words.trim() !== ""
      ? [{ n: one.n, words: one.row.words }]
      : [],
  );
};

const holdsBack = (one: QueuedSay): boolean =>
  one.waits.kind !== "fyi" && !isParkedSay(one);

export const unsettled = (
  state: WorkState,
  queued: readonly QueuedSay[],
): boolean =>
  state.kind === "working" ||
  state.kind === "waitingOnYou" ||
  queued.some(holdsBack);

export const beforeThePoint = (
  rows: readonly Row[],
  going: GoingBack | null,
): readonly Row[] =>
  going === null ? rows : rows.filter((one) => one.n < going.row);

export const settledBack = (going: GoingBack, epoch: string | null): boolean =>
  going.answered && epoch !== going.epoch;

export const restoredOf = (called: Answer | Refused | Waits): Restored => {
  const outcome = outcomeOf(called);
  if (outcome.kind !== "answer")
    return { kind: "refused", why: outcome.why, mayBeDone: mayBeDone(outcome) };
  if (outcome.answer.kind === "refused")
    return {
      kind: "refused",
      why: outcome.answer.refusal.why,
      mayBeDone: !surelyNotDone(outcome.answer.refusal),
    };
  const done: Readonly<Record<string, unknown>> =
    outcome.answer.kind === "done" ? outcome.answer.done : {};
  const words = done["wentBack"];
  const replaced = done["replaced"];
  return typeof words === "string"
    ? {
        kind: "wentBack",
        words,
        replaced: typeof replaced === "string" ? replaced : "",
      }
    : { kind: "refused", why: NOT_RESTORED, mayBeDone: true };
};

export const pressed = <H extends Boxed>(
  held: H,
  row: number,
  words: string,
  epoch: string,
): H => ({
  ...held,
  draft: words,
  goingBack: {
    row,
    words,
    epoch,
    answered: false,
    was: held.draft,
    waiting: [],
  },
});

export const waited = <H extends Boxed>(held: H, one: Waiting): H =>
  held.goingBack === null
    ? held
    : {
        ...held,
        draft: "",
        files: [],
        goingBack: {
          ...held.goingBack,
          waiting: [...held.goingBack.waiting, one],
        },
      };

export const wentBack = <H extends Boxed>(
  held: H,
  going: GoingBack,
  words: string,
): H => ({
  ...held,
  draft: held.draft === going.words ? words : held.draft,
  goingBack: { ...going, answered: true, waiting: [] },
});

export const refusedBack = <H extends Boxed>(held: H, going: GoingBack): H => {
  const typed = held.draft === going.words ? "" : held.draft;
  const draft = [going.was, ...going.waiting.map((one) => one.words), typed]
    .filter((part) => part.trim() !== "")
    .join("\n\n");
  return {
    ...held,
    draft,
    files: [...held.files, ...going.waiting.flatMap((one) => one.slots)],
    goingBack: null,
  };
};
