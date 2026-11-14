import type { ActionId, Answered, At, Hand, Json, SessionId, WorkState } from "../../protocol/src/index"
import type { MonitorId } from "./ids"
import type { GatedCall } from "./ports"

export type Event =
  | { readonly kind: "started" }
  | { readonly kind: "tick"; readonly at: At }
  | { readonly kind: "mail"; readonly from: Hand; readonly body: string }
  | { readonly kind: "pressed"; readonly action: ActionId; readonly input: Json; readonly by: Hand }
  | { readonly kind: "answered"; readonly answered: Answered }
  | { readonly kind: "sessionChanged"; readonly session: SessionId; readonly state: WorkState }
  | { readonly kind: "judge"; readonly call: GatedCall }
  | { readonly kind: "monitor"; readonly monitor: MonitorId; readonly value: Json }

export type EventKind = Event["kind"]

export const EVENT_KINDS: readonly EventKind[] = ["started", "tick", "mail", "pressed", "answered", "sessionChanged", "judge", "monitor"]

declare const REPORT: unique symbol

export type Report = string & { readonly [REPORT]: true }

export const REPORT_CHARS = 2000

export const report = (words: string): Report => [...words].slice(0, REPORT_CHARS).join("") as Report

export type Work = { readonly title: string; readonly brief: string; readonly report: Report | null }

const WORD = /[A-Za-z0-9.:_-]+/g

export const briefNames = (brief: string, call: string): boolean => {
  if (brief.includes(`\`${call}\``)) return true
  if (/^[a-z]+$/.test(call)) return false
  return (brief.match(WORD) ?? []).some((word) => word.replace(/[.:_-]+$/, "") === call)
}

export type When =
  | { readonly kind: "at"; readonly at: At }
  | { readonly kind: "every"; readonly everyMs: number }
  | { readonly kind: "check"; readonly everyMs: number; readonly call: string; readonly input: Json }

export type Then = { readonly kind: "wake"; readonly to: SessionId; readonly body: string }

export type MonitorSpec = { readonly when: When; readonly then: Then }

export type Monitored = { readonly id: MonitorId; readonly spec: MonitorSpec }
