import {
  decodeWith,
  placeWordsOf,
  type Answer,
  type Decoder,
  type Json,
} from "../../protocol/src/index";
import { thrownWords, within } from "../../world/src/index";
import { toolkitOf, type CallName } from "./ids";
import type { Tend } from "./tend";

export const FAR_READ_MS = 15_000;

export const FAR_CALL_MS = 45_000;

export type AskedFar<T> =
  | { readonly kind: "read"; readonly there: T }
  | { readonly kind: "unread"; readonly why: string };

const unknownNaming = (answer: Answer): readonly string[] =>
  answer.kind === "refused" && answer.refusal.kind.kind === "unknown"
    ? answer.refusal.kind.closest
    : [];

const askedOf = <T>(
  on: string,
  toolkit: string,
  what: string,
  shape: Decoder<T>,
  answer: Answer,
): AskedFar<T> => {
  const machine = placeWordsOf(on);
  const ofToolkit = (name: string): boolean => name.startsWith(`${toolkit}.`);
  const naming = unknownNaming(answer);
  if (naming.length > 0 && naming.every(ofToolkit))
    return {
      kind: "unread",
      why: `${machine} runs an older Tend, which reads no ${what} for another machine: update Tend there`,
    };
  if (answer.kind === "refused" && naming.length > 0 && !naming.some(ofToolkit))
    return {
      kind: "unread",
      why: `there is no link from here to ${machine}, so it is not read: ${answer.refusal.why}`,
    };
  if (answer.kind === "refused")
    return {
      kind: "unread",
      why: `${machine} did not answer: ${answer.refusal.why}`,
    };
  if (answer.kind !== "done")
    return {
      kind: "unread",
      why: `${machine} answered ${answer.kind}, and not the ${what} it holds`,
    };
  const read = decodeWith(shape, answer.done);
  return read.kind === "decoded"
    ? { kind: "read", there: read.value }
    : {
        kind: "unread",
        why: `${machine} answered in a shape this Tend does not read, ${read.why}: update Tend there or here`,
      };
};

const unanswered = new WeakMap<Tend, Map<string, string>>();

const lateOn = (tend: Tend, machine: string): string => {
  const why = `${placeWordsOf(machine)} did not answer within ${FAR_READ_MS / 1000} s, so it is not read`;
  const machines = unanswered.get(tend) ?? new Map<string, string>();
  unanswered.set(tend, machines.set(machine, why));
  return why;
};

// A read of another machine is a read: it answers within FAR_READ_MS or says why it did not, and an answer after that is not used.
export const askedOn = async <T>(
  tend: Tend,
  machine: string,
  call: string,
  input: Json,
  what: string,
  shape: Decoder<T>,
): Promise<AskedFar<T>> => {
  const before = unanswered.get(tend)?.get(machine);
  if (before !== undefined) return { kind: "unread", why: before };
  return within(
    tend.world.clock,
    FAR_READ_MS,
    tend.onMachine(machine, call, input).then(
      (answer) =>
        askedOf(machine, toolkitOf(call as CallName), what, shape, answer),
      (error: unknown): AskedFar<T> => ({
        kind: "unread",
        why: `${placeWordsOf(machine)} did not answer: ${thrownWords(error)}`,
      }),
    ),
    (): AskedFar<T> => ({
      kind: "unread",
      why: lateOn(tend, machine),
    }),
  );
};
