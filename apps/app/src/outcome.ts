import {
  isRefused,
  isWaits,
  type Call,
  type Refused,
  type Waits,
} from "../../../packages/client/src/index";
import { UNREACHABLE } from "../../../packages/client/src/real";
import type {
  Answer,
  Pickable,
  PicksOf,
} from "../../../packages/protocol/src/index";
import { waitsWords } from "../../../packages/view/src/waiting";
import { refusalShown } from "../../../packages/view/src/offered";
import type { Notice } from "./kit/refusal";
import type { AskAgain, PickerHost, Picks, Recents } from "./kit/route-picker";

export type Outcome<A> =
  | { readonly kind: "answer"; readonly answer: A }
  | { readonly kind: "refused"; readonly cause: string; readonly why: string }
  | {
      readonly kind: "waits";
      readonly call: string;
      readonly machine: string;
      readonly waitsFor: string;
      readonly why: string;
    };

export const outcomeOf = <A>(called: A | Refused | Waits): Outcome<A> => {
  if (isRefused(called))
    return {
      kind: "refused",
      cause: called.kind,
      why: refusalShown(called.kind, called.why),
    };
  if (isWaits(called)) {
    const waitsFor = `the link to ${called.machine}`;
    return {
      kind: "waits",
      call: called.id,
      machine: called.machine,
      waitsFor,
      why: `It waits for ${waitsFor}.`,
    };
  }
  return { kind: "answer", answer: called as A };
};

const NO_REPLY: ReadonlySet<string> = new Set([
  "unreachable",
  "undecodable",
  "machine",
]);

/** Tend's own no. Any other failure leaves open whether the call was done, since only its reply may be lost. */
export class RefusedCall extends Error {}

export const failureOf = ({
  cause,
  why,
}: Extract<Outcome<unknown>, { readonly kind: "refused" }>): Error =>
  NO_REPLY.has(cause) ? new Error(why) : new RefusedCall(why);

export const waitsForOf = (outcome: Outcome<Answer>): string | null => {
  if (outcome.kind === "waits") return outcome.waitsFor;
  return outcome.kind === "answer" && outcome.answer.kind === "queued"
    ? outcome.answer.condition.waitsFor
    : null;
};

export const noticeOf = (called: Answer | Refused | Waits): string | null => {
  const outcome = outcomeOf(called);
  if (outcome.kind === "refused") return outcome.why;
  if (outcome.kind === "answer" && outcome.answer.kind === "refused")
    return outcome.answer.refusal.why;
  const waitsFor = waitsForOf(outcome);
  return waitsFor === null ? null : `It waits for ${waitsFor}.`;
};

// The answer may be all that was lost, so this cannot say that nothing was changed.
export const NOT_SAVED =
  "Tend is not answering, so this may not have been saved.";

// What a save says: the same as any call, but for a Tend that cannot be reached.
export const savedNoticeOf = (
  called: Answer | Refused | Waits,
): string | null =>
  isRefused(called) && called.why === UNREACHABLE
    ? NOT_SAVED
    : noticeOf(called);

export const toldOf = (
  called: Answer | Refused | Waits,
  what: string,
): Notice | null => {
  if (isWaits(called))
    return { words: `${waitsWords(what, called.machine)}.`, tone: "info" };
  const why = noticeOf(called);
  return why === null ? null : { words: why, tone: "error" };
};

export const picksOf = (
  called: Pickable | Refused | Waits,
  of: PicksOf,
): Picks => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer"
    ? {
        kind: "read",
        pickable: outcome.answer,
        readFor: new Map(
          outcome.answer.entries.map((entry) => [entry.name, of]),
        ),
      }
    : { kind: "refused", why: outcome.why };
};

export const readPicks = async (call: Call, of: PicksOf): Promise<Picks> =>
  picksOf(await call("tendies.picks", of), of);

const askedNotice = (asked: Outcome<Answer>): string | null => {
  if (asked.kind !== "answer") return asked.why;
  return asked.answer.kind === "refused" &&
    asked.answer.refusal.kind.kind !== "unreachable"
    ? asked.answer.refusal.why
    : null;
};

export const askAgainOf =
  (
    call: Call,
    refresh: (of: PicksOf) => Promise<Picks> = (of) => readPicks(call, of),
  ): AskAgain =>
  async (of, program) => {
    const asked = outcomeOf(await call("models.askAgain", { of, program }));
    return { picks: await refresh(of), notice: askedNotice(asked) };
  };

export const recentsOf = (call: Call): Recents => ({
  read: async () => {
    const read = outcomeOf(await call("models.recents", {}));
    return read.kind === "answer" ? read.answer : [];
  },
  note: (model) => void call("models.recent", model).catch(() => null),
});

export const pickerHostOf = (call: Call): PickerHost => ({
  recents: recentsOf(call),
  askAgain: askAgainOf(call),
});
