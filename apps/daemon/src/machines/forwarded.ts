import {
  decodeWith,
  machineFaultWords,
  PROCEDURES,
  text,
  union,
  words,
  type Decoder,
  type Hand,
  type Shaped,
  type Json,
  type MachineFault,
  type MachineReason,
  type ProcedureName,
  type Refusal,
} from "../../../../packages/protocol/src/index";
import { refusal } from "../../../../packages/tend/src/answers";
import type { Clock, MachineId } from "../../../../packages/world/src/index";
import type { Link } from "../link/index";
import type { Read, ReadError } from "../serve/index";

export type Sent<A> =
  | { readonly kind: "answered"; readonly value: A }
  | { readonly kind: "refused"; readonly refusal: Refusal };

const reasonOf = (link: Link, why: string): MachineReason => {
  const state = link.state();
  if (state.kind === "signed-out") return { kind: "signedOut" };
  if (state.kind === "connected") return { kind: "refused", why };
  return { kind: "unreachable" };
};

export const endedRefusal = (name: string, machine: MachineId): Refusal =>
  refusal("gone", `${name} has ended on ${machine}`);

export const unservedWords = (procedure: string): string =>
  `this machine serves no ${procedure} over its link`;

const olderThere = (to: MachineId, name: string): Refusal =>
  refusal(
    { kind: "unknown", closest: [] },
    `${to} runs an older Tend, which serves no ${name}: update Tend there`,
  );

const machineRefusal = (fault: MachineFault): Refusal =>
  refusal({ kind: "machine", fault }, machineFaultWords(fault));

export const forwarded = async <A>(
  reached: Link | null,
  to: MachineId,
  id: string,
  name: string,
  input: Json,
  by: Hand,
  signal: AbortSignal,
  decoder: Decoder<A>,
  clock: Pick<Clock, "now">,
): Promise<Sent<A>> => {
  const began = clock.now();
  if (reached === null)
    return {
      kind: "refused",
      refusal: machineRefusal({
        id: to,
        procedure: name,
        reason: { kind: "unreachable" },
        waited: 0,
      }),
    };
  const sent = await reached.request(id, by, name, input, signal);
  if (sent.kind === "fault") {
    const reason = reasonOf(reached, sent.fault.reason);
    if (
      reason.kind === "refused" &&
      reason.why.startsWith(`${unservedWords(name)}:`)
    )
      return { kind: "refused", refusal: olderThere(to, name) };
    return {
      kind: "refused",
      refusal: machineRefusal({
        id: to,
        procedure: name,
        reason,
        waited: clock.now() - began,
      }),
    };
  }
  const read = decodeWith(decoder, sent.value);
  if (read.kind === "refused")
    return {
      kind: "refused",
      refusal: refusal(
        "invalid",
        `${to} answered ${name} with something this machine does not read: ${read.why}`,
      ),
    };
  return { kind: "answered", value: read.value };
};

const errorOf = (refusing: Refusal): ReadError => {
  if (refusing.kind.kind === "gone") return "gone";
  return refusing.kind.kind === "machine" ? "machine" : "unknown";
};

export const refusedAs = <A>(
  name: ProcedureName,
  refusing: Refusal,
): Read<A> => {
  const inAnswer = decodeWith(PROCEDURES[name].answer as Shaped<A>, {
    kind: "refused",
    refusal: refusing,
  });
  if (inAnswer.kind === "decoded")
    return { kind: "read", answer: inAnswer.value };
  return { kind: "refused", error: errorOf(refusing), why: refusing.why };
};

type Carried<A> = Exclude<Read<A>, { readonly kind: "waits" }>;

export const readOf = <A>(answer: Decoder<A>): Decoder<Carried<A>> =>
  union<Carried<A>>({
    read: { answer },
    refused: {
      error: words<ReadError>(["unknown", "gone", "machine", "invalid"]),
      why: text,
    },
  });
