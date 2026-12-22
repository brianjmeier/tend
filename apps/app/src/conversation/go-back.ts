import type { Refused, Waits } from "../../../../packages/client/src/index";
import type {
  Answer,
  Goes,
  Pointed,
  Row,
  Seen,
  WorkState,
} from "../../../../packages/protocol/src/index";
import type { Slot } from "../composer/attachments";
import { outcomeOf } from "../outcome";

export const EDIT_AFTER_RUN = "Edit after the current run settles.";

export const NO_FORK = "There is no previous message to fork from yet.";

export const NOT_RESTORED = "The earlier message could not be restored.";

export const RESTORING = "Restoring earlier message…";

export type Waiting = {
  readonly key: string;
  readonly words: string;
  readonly goes: Goes;
  readonly pointed: readonly Pointed[];
  readonly seen: Seen | null;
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
  | { readonly kind: "wentBack"; readonly words: string }
  | { readonly kind: "refused"; readonly why: string };

export const pointsOf = (rows: readonly Row[]): readonly Point[] => {
  const over =
    rows.filter((one) => one.row.kind === "startedOver").at(-1)?.n ?? -1;
  return rows.flatMap((one) =>
    one.row.kind === "person" && one.n > over && one.row.words.trim() !== ""
      ? [{ n: one.n, words: one.row.words }]
      : [],
  );
};

export const unsettled = (state: WorkState, queued: number): boolean =>
  state.kind === "working" || state.kind === "waitingOnYou" || queued > 0;

export const beforeThePoint = (
  rows: readonly Row[],
  going: GoingBack | null,
): readonly Row[] =>
  going === null ? rows : rows.filter((one) => one.n < going.row);

export const settledBack = (going: GoingBack, epoch: string | null): boolean =>
  going.answered && epoch !== going.epoch;

export const restoredOf = (called: Answer | Refused | Waits): Restored => {
  const outcome = outcomeOf(called);
  if (outcome.kind !== "answer") return { kind: "refused", why: outcome.why };
  if (outcome.answer.kind === "refused")
    return { kind: "refused", why: outcome.answer.refusal.why };
  const words =
    outcome.answer.kind === "done"
      ? outcome.answer.done["wentBack"]
      : undefined;
  return typeof words === "string"
    ? { kind: "wentBack", words }
    : { kind: "refused", why: NOT_RESTORED };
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
