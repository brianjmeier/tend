import type { At, CallKind, GatedCall, Json, RoleId, TendyId } from "tend"

export type On = "command" | "tool" | CallKind

export const ONS: readonly On[] = ["command", "tool", "edit", "read", "mcp", "web", "other"]

export type Grants = { readonly kind: "allow" | "refuse"; readonly on: On; readonly pattern: string } | { readonly kind: "readOnlyGit" }

export type Scope =
  | { readonly kind: "everyone" }
  | { readonly kind: "garden"; readonly garden: TendyId }
  | { readonly kind: "role"; readonly role: RoleId }
  | { readonly kind: "project"; readonly project: string }

export type Decision = {
  readonly id: string
  readonly says: string
  readonly grants: Grants
  readonly scope: Scope
  readonly until: At
  readonly savedAt: At
  readonly replaces: readonly string[]
}

export type Read = { readonly decisions: readonly Decision[]; readonly skipped: readonly string[] }

type Fields = { readonly [field: string]: Json }

const isFields = (value: Json | undefined): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value)

const isText = (value: Json | undefined): value is string => typeof value === "string" && value.trim() !== ""

const isStamp = (value: Json | undefined): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value))

const grantsOf = (value: Json | undefined): Grants | string => {
  if (!isFields(value)) return "grants is not an object"
  if (value.kind === "readOnlyGit") return { kind: "readOnlyGit" }
  if (value.kind !== "allow" && value.kind !== "refuse") return "grants.kind is none of allow, refuse, readOnlyGit"
  if (!ONS.includes(value.on as On)) return `grants.on is none of ${ONS.join(", ")}`
  if (!isText(value.pattern)) return "grants.pattern is not a pattern"
  return { kind: value.kind, on: value.on as On, pattern: value.pattern }
}

export const scopeOf = (kind: Json | undefined, within: Json | undefined): Scope | string => {
  if (kind === "everyone") return { kind: "everyone" }
  if (!isText(within)) return `a ${String(kind)} scope names what it is for`
  if (kind === "garden") return within.startsWith("t-") ? { kind: "garden", garden: within as TendyId } : `${within} is not a Tendy's id`
  if (kind === "role") return { kind: "role", role: within as RoleId }
  if (kind === "project") return { kind: "project", project: within }
  return "scope.kind is none of everyone, garden, role, project"
}

const SCOPED: readonly string[] = ["garden", "role", "project"]

const storedScope = (value: Json | undefined): Scope | string => {
  if (!isFields(value)) return "scope is not an object"
  const field = typeof value.kind === "string" && SCOPED.includes(value.kind) ? value.kind : "within"
  return scopeOf(value.kind, value[field])
}

const decisionOf = (value: Json): Decision | string => {
  if (!isFields(value)) return "it is not an object"
  if (!isText(value.id)) return "it has no id"
  if (typeof value.says !== "string") return "says is not text"
  if (!isStamp(value.until) || !isStamp(value.savedAt)) return "until or savedAt is not a date and time"
  if (!Array.isArray(value.replaces) || !value.replaces.every(isText)) return "replaces is not a list of ids"
  const grants = grantsOf(value.grants)
  if (typeof grants === "string") return grants
  const scope = storedScope(value.scope)
  if (typeof scope === "string") return scope
  return { id: value.id, says: value.says, grants, scope, until: value.until, savedAt: value.savedAt, replaces: value.replaces as string[] }
}

const named = (value: Json, at: number): string => (isFields(value) && isText(value.id) ? `${value.id} (entry ${at + 1})` : `entry ${at + 1}`)

export const readDecisions = (stored: Json | null): Read => {
  if (stored === null) return { decisions: [], skipped: [] }
  if (!Array.isArray(stored)) return { decisions: [], skipped: ["the store's decisions are not a list, so none applies"] }
  const decisions: Decision[] = []
  const skipped: string[] = []
  stored.forEach((value, at) => {
    const decision = decisionOf(value)
    if (typeof decision === "string") skipped.push(`${named(value, at)} is skipped: ${decision}`)
    else decisions.push(decision)
  })
  return { decisions, skipped }
}

export const inForce = (decision: Decision, at: At): boolean => Date.parse(decision.until) > Date.parse(at)

const covers = (scope: Scope, call: GatedCall, project: string | null): boolean => {
  if (scope.kind === "everyone") return true
  if (scope.kind === "role") return call.caller.role === scope.role
  if (scope.kind === "project") return project === scope.project
  const who = call.caller.who
  return call.caller.garden === scope.garden || (who.kind === "tendy" && who.tendy === scope.garden)
}

export const standing = (decisions: readonly Decision[], call: GatedCall, project: string | null): readonly Decision[] =>
  decisions.filter((decision) => inForce(decision, call.at) && covers(decision.scope, call, project))

const sameScope = (a: Scope, b: Scope): boolean => JSON.stringify(a) === JSON.stringify(b)

export const replacementRefusal = (scope: Scope, replaces: readonly string[], stored: readonly Decision[]): string | null => {
  const reasons = replaces.flatMap((id) => {
    const found = stored.find((decision) => decision.id === id)
    if (found === undefined) return [`${id} is no saved decision: read them with safety-rules.decisions`]
    if (scope.kind === "project" && !sameScope(found.scope, scope)) return [`${id} is not a decision of the project ${scope.project}: a project's decision replaces only that project's`]
    return []
  })
  return reasons[0] ?? null
}
