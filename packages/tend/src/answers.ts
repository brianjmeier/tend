import {
  decodeWith,
  done as doneOf,
  outsideWords,
  type Answer,
  type Condition,
  type Decoder,
  type Done,
  type Json,
  type Refusal,
  type RefusalKind,
  type Waits,
} from "../../protocol/src/index";

export type Outcome =
  | { readonly kind: "settled" }
  | { readonly kind: "parked"; readonly condition: Condition }
  | { readonly kind: "failed"; readonly refusal: Refusal }
  | { readonly kind: "crashed"; readonly words: string };

export type Refusing =
  "unreachable" | "gone" | "denied" | "invalid" | RefusalKind;

export type Waiting =
  "role" | "tendy" | "delivery" | "gate" | "automations" | "authored" | Waits;

export type Got<T> =
  | { readonly kind: "value"; readonly value: T }
  | Exclude<Answer, { readonly kind: "done" }>;

export const done = (field: string, value: Json): Answer => ({
  kind: "done",
  done: doneOf(field, value),
});

export const doneAll = (fields: { readonly [field: string]: Json }): Answer => {
  const named = Object.keys(fields);
  if (named.length === 0)
    throw new Error(
      "a done answer must say what happened: give it at least one field",
    );
  return { kind: "done", done: fields as Done };
};

const SHOWN =
  "This is drawn on the person's board: do not describe what it shows in your reply.";

export const drawnAnswer = (region: string): Answer =>
  doneAll({ drawn: region, shown: SHOWN });

export const pagedAnswer = (page: string, region: string): Answer =>
  doneAll({ drawn: page, region, shown: SHOWN });

export const pagedFromFile = (
  page: string,
  region: string,
  outside: readonly string[],
): Answer =>
  outside.length === 0
    ? pagedAnswer(page, region)
    : doneAll({
        drawn: page,
        region,
        shown: SHOWN,
        outside: outsideWords(outside),
      });

export const refusal = (kind: Refusing, why: string): Refusal => ({
  kind: typeof kind === "string" ? { kind } : kind,
  why,
});

export const refused = (kind: Refusing, why: string): Answer => ({
  kind: "refused",
  refusal: refusal(kind, why),
});

export const queued = (waitsFor: string, on: Waiting): Answer => ({
  kind: "queued",
  condition: { waitsFor, on: typeof on === "string" ? { kind: on } : on },
});

export const outcomeOf = (answer: Answer): Outcome => {
  if (answer.kind === "done") return { kind: "settled" };
  if (answer.kind === "queued")
    return { kind: "parked", condition: answer.condition };
  return { kind: "failed", refusal: answer.refusal };
};

export const valueOf = <T>(
  answer: Answer,
  field: string,
  decoder: Decoder<T>,
): Got<T> => {
  if (answer.kind !== "done") return answer;
  if (!Object.hasOwn(answer.done, field))
    return {
      kind: "refused",
      refusal: refusal(
        "invalid",
        `the answer did not say ${field}: it said ${Object.keys(answer.done).join(", ")}`,
      ),
    };
  const read = decodeWith(decoder, answer.done[field]);
  if (read.kind === "refused")
    return {
      kind: "refused",
      refusal: refusal("invalid", `the answer's ${field} ${read.why}`),
    };
  return { kind: "value", value: read.value };
};

export const askedId = (answer: Answer): string | null =>
  answer.kind === "queued" && answer.condition.on.kind === "asks"
    ? (answer.condition.on.asks[0] ?? null)
    : null;
