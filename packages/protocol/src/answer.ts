import { message, type MessageOf } from "./message";
import {
  at,
  expectRecord,
  flag,
  json,
  list,
  shaped,
  shapeNamed,
  struct,
  text,
  union,
  whole,
  words,
  type Shaped,
  type Json,
} from "./decode";
import { CallId, CheckId, RoleId, TendyId } from "./ids";
import { placeWordsOf } from "./machines";

declare const DONE: unique symbol;

export type Done = Readonly<Record<string, Json>> & { readonly [DONE]: true };

export const done = (field: string, value: Json): Done =>
  ({ [field]: value }) as Done;

export const doneWith = (base: Done, field: string, value: Json): Done =>
  ({ ...base, [field]: value }) as Done;

export const doneCodec: Shaped<Done> = shaped(
  "done",
  (value, where, refuse) => {
    const record = expectRecord(value, where, refuse);
    if (Object.keys(record).length === 0)
      refuse(`${where}: a done answer must say what happened`);
    if (record["kind"] === "refused")
      refuse(`${where}: a done answer never says it was refused`);
    return json.decode(record, where, refuse) as Done;
  },
);

export type Hand =
  | { readonly kind: "person" }
  | { readonly kind: "tendy"; readonly tendy: TendyId }
  | { readonly kind: "tend" };

export const hand = union<Hand>({
  person: {},
  tendy: { tendy: TendyId },
  tend: {},
});

export const TEND_HAND: Hand = { kind: "tend" };
export const PERSON: Hand = { kind: "person" };

export const handKey = (hand: Hand): string =>
  hand.kind === "tendy" ? `tendy:${hand.tendy}` : hand.kind;

export const sameHand = (a: Hand, b: Hand): boolean =>
  handKey(a) === handKey(b);

export type Waits =
  | { readonly kind: "asks"; readonly asks: readonly CallId[] }
  | { readonly kind: "role" }
  | { readonly kind: "tendy" }
  | { readonly kind: "delivery" }
  | { readonly kind: "gate" }
  | { readonly kind: "automations" }
  | { readonly kind: "authored" };

export const waits = union<Waits>({
  asks: { asks: list(CallId) },
  role: {},
  tendy: {},
  delivery: {},
  gate: {},
  automations: {},
  authored: {},
});

export type Condition = { readonly waitsFor: string; readonly on: Waits };

export const condition = struct<Condition>({ waitsFor: text, on: waits });

export type MachineReason =
  | { readonly kind: "signedOut" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "deadline" };

export const machineReason = union<MachineReason>({
  signedOut: {},
  unreachable: {},
  refused: { why: text },
  deadline: {},
});

export type MachineFault = {
  readonly id: string;
  readonly procedure: string;
  readonly reason: MachineReason;
  readonly waited: number;
};

export const machineFault = struct<MachineFault>({
  id: text,
  procedure: text,
  reason: machineReason,
  waited: whole,
});

/** What a linked machine refuses a call with while its daemon starts, before any of it has run. */
export const startingWords = (procedure: string): string =>
  `${procedure} did not run: this machine's daemon has not finished starting, so it does not answer this over its link yet`;

/** A connected peer explicitly reported that it does not serve this procedure. */
export const olderProcedureWords = (
  machine: string,
  procedure: string,
): string =>
  `${machine} runs an older Tend, which serves no ${procedure}: update Tend there`;

export const machineFaultWords = ({
  id,
  reason,
  waited,
}: MachineFault): string => {
  const machine = placeWordsOf(id);
  if (reason.kind === "signedOut")
    return `${machine} is signed out, so it could not be reached; sign in to ${machine} again`;
  if (reason.kind === "unreachable")
    return `the link to ${machine} is down, so it got no answer`;
  if (reason.kind === "refused") return `${machine} refused it: ${reason.why}`;
  return `${machine} did not answer within ${Math.floor(waited / 1000)} s; it may have run`;
};

export type RefusalKind =
  | { readonly kind: "unknown"; readonly closest: readonly string[] }
  | { readonly kind: "unreachable" }
  | { readonly kind: "resting"; readonly until: string }
  | { readonly kind: "gone" }
  | { readonly kind: "denied" }
  | { readonly kind: "invalid" }
  | { readonly kind: "machine"; readonly fault: MachineFault };

export const refusalKind = union<RefusalKind>({
  unknown: { closest: list(text) },
  unreachable: {},
  resting: { until: text },
  gone: {},
  denied: {},
  invalid: {},
  machine: { fault: machineFault },
});

export type Refusal = { readonly kind: RefusalKind; readonly why: string };

export const refusal = shapeNamed(
  "refusal",
  struct<Refusal>({ kind: refusalKind, why: text }),
);

export type Answer =
  | { readonly kind: "done"; readonly done: Done }
  | { readonly kind: "queued"; readonly condition: Condition }
  | { readonly kind: "refused"; readonly refusal: Refusal };

const LEFT = "left";

/** What was done, with what it still leaves to do, in words for the person. It is done, so nobody takes it for a refusal. */
export const doneLeaving = (answer: Answer, left: string | null): Answer =>
  left === null || answer.kind !== "done"
    ? answer
    : { kind: "done", done: doneWith(answer.done, LEFT, left) };

export const leftOf = (answer: Answer): string | null => {
  const left = answer.kind === "done" ? answer.done[LEFT] : undefined;
  return typeof left === "string" ? left : null;
};

export const answer = shapeNamed(
  "answer",
  union<Answer>({
    done: { done: doneCodec },
    queued: { condition },
    refused: { refusal },
  }),
);

const sharedStart = (name: string, other: string): number => {
  const longest = Math.min(name.length, other.length);
  const differs = [...Array(longest).keys()].find(
    (index) => name[index] !== other[index],
  );
  return differs === undefined ? longest : differs;
};

export const byCloseness = (name: string, live: Iterable<string>): string[] =>
  [...live]
    .map((other) => ({ other, shared: sharedStart(name, other) }))
    .sort((a, b) => b.shared - a.shared)
    .map(({ other }) => other);

export const closest = (name: string, live: Iterable<string>): string[] =>
  byCloseness(name, live).slice(0, 3);

export type RefusedKind = "command" | "tool";

export type RefusalRecord = MessageOf<typeof refusalRecord>;
export const refusalRecord = message({
  check: CheckId,
  tendy: TendyId,
  role: RoleId,
  kind: words<RefusedKind>(["command", "tool"]),
  subject: text,
  reason: text,
  at,
  dismissed: flag,
});
