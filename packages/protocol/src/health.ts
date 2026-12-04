import { at, list, struct, text, whole, words, type At } from "./decode"
import { idKind, type Id } from "./ids"

export type BuildId = Id<"BuildId">

export const BUILD_GRAMMAR = "1 to 64 letters, digits, '.', '-', '_' or '+'"

export const BuildId = idKind<BuildId>("build's name", BUILD_GRAMMAR, (text) => /^[A-Za-z0-9._+-]{1,64}$/.test(text))

export const buildOf = (version: string, digest: string): BuildId => BuildId.spelled(`${version}+${digest}`)

export const versionOfBuild = (build: string): string => build.split("+")[0]!

type Version = { readonly core: readonly number[]; readonly pre: readonly (number | string)[] }

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/

const versionOf = (text: string): Version | null => {
  const found = VERSION.exec(text)
  if (found === null) return null
  const pre = found[4] === undefined ? [] : found[4].split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part))
  return { core: [Number(found[1]), Number(found[2]), Number(found[3])], pre }
}

const order = (one: number | string, other: number | string): number => {
  if (typeof one === "number" && typeof other === "number") return one - other
  if (typeof one === "number") return -1
  if (typeof other === "number") return 1
  if (one === other) return 0
  return one < other ? -1 : 1
}

const compared = (one: Version, other: Version): number => {
  const core = one.core.map((part, at) => part - other.core[at]!).find((difference) => difference !== 0)
  if (core !== undefined) return core
  if (one.pre.length === 0 || other.pre.length === 0) return other.pre.length - one.pre.length
  const pre = one.pre.map((part, at) => (at < other.pre.length ? order(part, other.pre[at]!) : 1)).find((difference) => difference !== 0)
  return pre ?? one.pre.length - other.pre.length
}

export const newerVersion = (candidate: string, than: string): boolean => {
  const one = versionOf(candidate)
  const other = versionOf(than)
  return one !== null && other !== null && compared(one, other) > 0
}

export const newerBuild = (candidate: BuildId, than: BuildId): boolean => newerVersion(versionOfBuild(candidate), versionOfBuild(than))

export const HEALTH_PATH = "/v1/health"

export type Health = { readonly status: "ready"; readonly instance: string; readonly build: BuildId; readonly startedAt: At; readonly wire: string }

export type DaemonHealth = Omit<Health, "wire">

export const health = struct<Health>({ status: words(["ready"]), instance: text, build: BuildId, startedAt: at, wire: text })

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
