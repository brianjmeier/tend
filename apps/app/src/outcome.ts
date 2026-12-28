import {
  isRefused,
  refusal,
  isWaits,
  type Call,
  type Refused,
  type Waits,
} from "../../../packages/client/src/index";
import { parseMachineId } from "../../../packages/world/src/index";
import { UNREACHABLE } from "../../../packages/client/src/real";
import {
  decodeWith,
  modelOptions,
  olderProcedureWords,
  type ModelOptions,
  type PickAsked,
  type Answer,
  type Pickable,
  type PicksOf,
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

/** Nothing answered. The same call may be answered once the line is back. */
export const isLineDown = (outcome: Outcome<unknown>): boolean =>
  outcome.kind === "refused" && outcome.cause === "unreachable";

const NO_REPLY: ReadonlySet<string> = new Set([
  "unreachable",
  "undecodable",
  "machine",
]);

/** Whether the call may have been done although it was refused, as only its reply may be lost. */
export const mayBeDone = (outcome: Outcome<unknown>): boolean =>
  outcome.kind === "waits" ||
  (outcome.kind === "refused" && NO_REPLY.has(outcome.cause));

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

type Choices = Pickable & { readonly options?: ModelOptions };

// Older machines serve the previous catalog call. Never retry a denial or an
// uncertain write via another procedure.
export const notServed = (
  result: Answer | Refused | Waits,
  name: "tendy.options" | "tendy.pick",
): boolean => {
  if (isRefused(result))
    return (
      (result.kind === "unknown" &&
        (result.why === `no procedure ${name}` ||
          result.why === `no procedure is called ${name}`)) ||
      (result.kind === "unwired" &&
        result.why === `${name} is not served by the daemon yet`)
    );
  // A newer daemon wraps a linked peer's refusal in a successful RPC.
  if (isWaits(result) || result.kind !== "refused") return false;
  const { kind, why } = result.refusal;
  if (kind.kind !== "unknown" || kind.closest.length !== 0) return false;
  const machine = parseMachineId(why.split(" ", 1)[0] ?? "");
  return (
    typeof machine === "string" && why === olderProcedureWords(machine, name)
  );
};
export const readModelOptions = async (
  call: Call,
  of: PicksOf,
): Promise<Choices | Refused | Waits> => {
  const reply = await call("tendy.options", { of });
  if (notServed(reply, "tendy.options")) return call("tendies.picks", of);
  if (isRefused(reply) || isWaits(reply)) return reply;
  if (reply.kind !== "done")
    return refusal(
      "invalid",
      noticeOf(reply) ?? "The model choices could not be read.",
    );
  const decoded = decodeWith(modelOptions, reply.done.options);
  if (decoded.kind === "refused") return refusal("undecodable", decoded.why);
  return { ...decoded.value.catalog, options: decoded.value };
};

export const pickModel = (call: Call, change: PickAsked) =>
  call("tendy.pick", change);

export const picksOf = (
  called: Choices | Refused | Waits,
  of: PicksOf,
): Picks => {
  const outcome = outcomeOf(called);
  return outcome.kind === "answer"
    ? {
        kind: "read",
        pickable: outcome.answer.options?.catalog ?? outcome.answer,
        options: outcome.answer.options,
        readFor: new Map(
          outcome.answer.entries.map((entry) => [entry.name, of]),
        ),
      }
    : { kind: "refused", why: outcome.why };
};

export const readPicks = async (call: Call, of: PicksOf): Promise<Picks> =>
  picksOf(await readModelOptions(call, of), of);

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
