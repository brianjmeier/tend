import type { MachineId, Output } from "../../world/src/index"

export type Lane = "control" | "streams" | "bulk"

export const LANES: readonly Lane[] = ["control", "streams", "bulk"]

export type LinkFault =
  | { readonly kind: "signed-out" }
  | { readonly kind: "unreachable" }
  | { readonly kind: "refused"; readonly why: string }

export type Outgoing = {
  send(bytes: Uint8Array): Promise<{ readonly kind: "sent" } | LinkFault>
  close(): Promise<void>
}

export type Channel = {
  readonly incoming: ReadableStream<Uint8Array>
  readonly outgoing: Outgoing
}

export type FarEnd = {
  readonly lane: Lane
  readonly channel: Channel
}

export type FarEnds = ReadableStream<FarEnd>

export type Pipe = {
  open(machine: MachineId, lane: Lane, signal: AbortSignal | null): Promise<{ readonly kind: "opened"; readonly channel: Channel } | LinkFault>
  run(machine: MachineId, script: Uint8Array, signal: AbortSignal | null): Promise<{ readonly kind: "ran"; readonly output: Output } | LinkFault>
}
