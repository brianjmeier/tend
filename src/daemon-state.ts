import type { Effect, Stream } from "effect"
import type { DaemonStatusIssue } from "./protocol"
import type { TendRuntime } from "./runtime"

export type TendDaemonState =
  | { readonly status: "starting" }
  | {
      readonly status: "unavailable"
      readonly issue: DaemonStatusIssue
    }
  | { readonly status: "ready"; readonly runtime: TendRuntime }

export interface TendDaemonStateSource {
  readonly current: Effect.Effect<TendDaemonState>
  readonly changes: Stream.Stream<TendDaemonState>
}
