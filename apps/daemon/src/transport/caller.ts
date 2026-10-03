
import type { ProcedureExecutionContext } from "./daemon-server"

export type PairedPhone = { readonly deviceId: string; readonly name: string }

export type Caller =
  | { readonly kind: "user" }
  | ({ readonly kind: "device" } & PairedPhone)
  | { readonly kind: "agent"; readonly sessionId: string }
  | { readonly kind: "station"; readonly stationId: string }

const USER: Caller = { kind: "user" }

export const callerOf = (execution: ProcedureExecutionContext | undefined): Caller =>
  execution?.caller ?? USER

export const isPerson = (caller: Caller): boolean =>
  caller.kind === "user" || caller.kind === "device"
