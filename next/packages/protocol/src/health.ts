import { at, list, struct, text, whole, words, type At } from "./decode"
import { idKind, type Id } from "./ids"

export type BuildId = Id<"BuildId">

export const BUILD_GRAMMAR = "1 to 64 letters, digits, '.', '-' or '_'"

export const BuildId = idKind<BuildId>("build's name", BUILD_GRAMMAR, (text) => /^[A-Za-z0-9._-]{1,64}$/.test(text))

export type Health = { readonly status: "ready"; readonly instance: string; readonly build: BuildId; readonly startedAt: At }

export const health = struct<Health>({ status: words(["ready"]), instance: text, build: BuildId, startedAt: at })

export type PhaseLength = { readonly name: string; readonly ms: number }

export type ReportedGroup = {
  readonly kind: string
  readonly reason: string
  readonly subject: string
  readonly words: string
  readonly count: number
  readonly firstSeen: At
  readonly lastSeen: At
}

export type DaemonReport = { readonly build: BuildId; readonly startedAt: At; readonly phases: readonly PhaseLength[]; readonly groups: readonly ReportedGroup[] }

export const daemonReport = struct<DaemonReport>({
  build: BuildId,
  startedAt: at,
  phases: list(struct<PhaseLength>({ name: text, ms: whole })),
  groups: list(struct<ReportedGroup>({ kind: text, reason: text, subject: text, words: text, count: whole, firstSeen: at, lastSeen: at })),
})

export type ReportAsked = { readonly machine: string }

export const reportAsked = struct<ReportAsked>({ machine: text })
