import {
  decodeWith,
  type Answer,
  type Decoder,
  type Json,
} from "../../protocol/src/index";
import { thrownWords, within } from "../../world/src/index";
import { toolkitOf, type CallName } from "./ids";
import type { Tend } from "./tend";

export const FAR_READ_MS = 25_000;

export type AskedFar<T> =
  | { readonly kind: "read"; readonly there: T }
  | { readonly kind: "unread"; readonly why: string };

const unknownNaming = (answer: Answer): readonly string[] =>
  answer.kind === "refused" && answer.refusal.kind.kind === "unknown"
    ? answer.refusal.kind.closest
    : [];

const askedOf = <T>(
  machine: string,
  toolkit: string,
  what: string,
  shape: Decoder<T>,
  answer: Answer,
): AskedFar<T> => {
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

// A read of another machine is a read: it answers within FAR_READ_MS or says why it did not, and an answer after that is not used.
export const askedOn = <T>(
  tend: Tend,
  machine: string,
  call: string,
  input: Json,
  what: string,
  shape: Decoder<T>,
): Promise<AskedFar<T>> =>
  within(
    tend.world.clock,
    FAR_READ_MS,
    tend.onMachine(machine, call, input).then(
      (answer) =>
        askedOf(machine, toolkitOf(call as CallName), what, shape, answer),
      (error: unknown): AskedFar<T> => ({
        kind: "unread",
        why: `${machine} did not answer: ${thrownWords(error)}`,
      }),
    ),
    (): AskedFar<T> => ({
      kind: "unread",
      why: `${machine} did not answer within ${FAR_READ_MS / 1000} s, so it is not read`,
    }),
  );
