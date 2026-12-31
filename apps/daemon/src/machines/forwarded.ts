import {
  decodeWith,
  machineFaultWords,
  olderProcedureWords,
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
import {
  within,
  type Clock,
  type MachineId,
} from "../../../../packages/world/src/index";
import type { Link } from "../link/index";
import type { Read, ReadError } from "../serve/index";

export type Sent<A> =
  | { readonly kind: "answered"; readonly value: A }
  | { readonly kind: "refused"; readonly refusal: Refusal };

type Patience = {
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  readonly limitMs: number | null;
};

const LATE = { kind: "late" } as const;

const inTime = async (
  { clock, limitMs }: Patience,
  signal: AbortSignal,
  ask: (signal: AbortSignal) => ReturnType<Link["request"]>,
): Promise<Awaited<ReturnType<Link["request"]>> | typeof LATE> => {
  if (limitMs === null) return ask(signal);
  const letGo = new AbortController();
  return within<Awaited<ReturnType<Link["request"]>> | typeof LATE>(
    clock,
    limitMs,
    ask(AbortSignal.any([signal, letGo.signal])),
    () => {
      letGo.abort();
      return LATE;
    },
  );
};

const reasonOf = (link: Link, why: string): MachineReason => {
  const state = link.state();
  if (state.kind === "signed-out") return { kind: "signedOut" };
  if (state.kind === "connected") return { kind: "refused", why };
  return { kind: "unreachable" };
};

export const endedRefusal = (name: string, machine: MachineId): Refusal =>
  refusal("gone", `${name} has ended on ${machine}`);

const PICKER: readonly ProcedureName[] = ["tendy.options", "tendy.pick"];
const ON_LINK = new Map<string, string>(
  PICKER.map((name) => [name, `${name}.routes`]),
);
const ON_SOCKET = new Map([...ON_LINK].map(([name, peer]) => [peer, name]));

export const peerProcedure = (name: string): string =>
  ON_LINK.get(name) ?? name;
export const socketProcedure = (name: string): string =>
  ON_SOCKET.get(name) ?? name;

export const unservedWords = (procedure: string): string =>
  `this machine serves no ${procedure} over its link`;

const olderThere = (to: MachineId, name: string): Refusal =>
  refusal({ kind: "unknown", closest: [] }, olderProcedureWords(to, name));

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
  patience: Patience,
): Promise<Sent<A>> => {
  const { clock } = patience;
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
  const procedure = peerProcedure(name);
  const sent = await inTime(patience, signal, (asking) =>
    reached.request(id, by, procedure, input, asking),
  );
  if (sent.kind === "late")
    return {
      kind: "refused",
      refusal: machineRefusal({
        id: to,
        procedure: name,
        reason: { kind: "deadline" },
        waited: clock.now() - began,
      }),
    };
  if (sent.kind === "fault") {
    const reason = reasonOf(reached, sent.fault.reason);
    if (
      reason.kind === "refused" &&
      reason.why.startsWith(`${unservedWords(procedure)}:`)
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
  if (refusing.kind.kind !== "machine") return "unknown";
  return refusing.kind.fault.reason.kind === "refused" ? "failed" : "machine";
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
      error: words<ReadError>([
        "unknown",
        "gone",
        "machine",
        "failed",
        "invalid",
      ]),
      why: text,
    },
  });
