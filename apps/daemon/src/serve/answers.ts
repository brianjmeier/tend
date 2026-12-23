import type {
  Answer,
  AnswerOf,
  Done,
  Refusal,
} from "../../../../packages/protocol/src/index";
import {
  queued,
  refusal as refusalWith,
  refused,
  type Refusing,
} from "../../../../packages/tend/src/answers";
import type { Waited } from "../mail/index";
import type { Read as Answered, ReadError } from "./index";

export const answered = <A>(answer: A): Answered<A> => ({
  kind: "read",
  answer,
});

const errorOf = (refusing: Refusal): ReadError => {
  if (refusing.kind.kind === "gone") return "gone";
  return refusing.kind.kind === "invalid" ? "invalid" : "unknown";
};

export const unread = <A>(refusing: Refusal): Answered<A> => ({
  kind: "refused",
  error: errorOf(refusing),
  why: refusing.why,
});

const REFUSING: Readonly<Record<ReadError, Refusing>> = {
  gone: "gone",
  invalid: "invalid",
  machine: "unreachable",
  failed: "unreachable",
  unknown: { kind: "unknown", closest: [] },
};

type RefusedIn = { readonly kind: "refused"; readonly refusal: Refusal };

export const outcomeIn = <A>(read: Answered<A>): A | RefusedIn | Waited => {
  if (read.kind === "read") return read.answer;
  if (read.kind === "waits") return { kind: "waits", machine: read.machine };
  return {
    kind: "refused",
    refusal: refusalWith(REFUSING[read.error], read.why),
  };
};

export const linkWaited = (asked: Answer | Waited): Answer =>
  asked.kind === "waits"
    ? queued(`the link to ${asked.machine}`, "delivery")
    : asked;

export const toldIn = (
  asked: AnswerOf<"tendies.told"> | Waited,
): AnswerOf<"tendies.told"> =>
  asked.kind === "waits"
    ? {
        kind: "refused",
        refusal: refusalWith(
          "invalid",
          `tendies.told is a read and is never kept, yet it was answered that it waits for the link to ${asked.machine}`,
        ),
      }
    : asked;

export const ranIn = (asked: Answer | Waited): Answer =>
  asked.kind === "waits"
    ? refused(
        "invalid",
        `tools.run is never kept, yet it was answered that it waits for the link to ${asked.machine}`,
      )
    : asked;

export const doneRead = (answer: Answer): Answered<Done> => {
  if (answer.kind === "done") return answered(answer.done);
  if (answer.kind === "refused") return unread(answer.refusal);
  return {
    kind: "refused",
    error: "unknown",
    why: `it waits on ${answer.condition.waitsFor}`,
  };
};
