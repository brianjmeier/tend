import { kindRefusal, type At, type CallKind, type GatedCall, type Json, type RoleId } from "tend"

export type On = "command" | "tool" | CallKind

export const ONS: readonly On[] = ["command", "tool", "edit", "read", "mcp", "web", "other"]

const ON_WORDS: Readonly<Record<On, string>> = { command: "Commands", tool: "Tend's tools", edit: "File edits", read: "File reads", mcp: "MCP tools", web: "Web requests", other: "Other calls" }

export const ON_OPTIONS = ONS.map((on) => ({ value: on, words: ON_WORDS[on] }))

export type Grants = { readonly kind: "allow" | "refuse"; readonly on: On; readonly pattern: string } | { readonly kind: "readOnlyGit" }

export type Decision = {
  readonly says: string
  readonly grants: Grants
  readonly role: RoleId | null
  readonly until: At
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
  if (!isText(value.pattern)) return "grants.pattern needs a pattern"
  return { kind: value.kind, on: value.on as On, pattern: value.pattern }
}

const decisionOf = (value: Json): Decision | string => {
  if (!isFields(value)) return "it is not an object"
  if (!isText(value.says)) return "says needs words"
  if (!isStamp(value.until)) return "until needs a date and time, like 2027-01-31T17:00:00Z"
  if (value.role !== null && !isText(value.role)) return "role is neither a role's id nor null"
  const grants = grantsOf(value.grants)
  if (typeof grants === "string") return grants
  return { says: value.says, grants, role: value.role as RoleId | null, until: value.until }
}

const named = (value: Json, at: number): string => (isFields(value) && isText(value.says) ? `"${value.says}" (item ${at + 1})` : `item ${at + 1}`)

const MOMENT = { kind: "moment" } as const

const newRefusal = (value: Json): string | null => {
  const decision = decisionOf(value)
  if (typeof decision === "string") return decision
  const unzoned = kindRefusal(MOMENT, decision.until)
  return unzoned === null ? null : `until: ${unzoned}`
}

export const decisionsRefusal = (value: Json): string | null => {
  if (!Array.isArray(value)) return "the decisions must be a list"
  const refusals = value.flatMap((item: Json, at: number) => {
    const refusal = newRefusal(item)
    return refusal === null ? [] : [`${named(item, at)} is not a decision: ${refusal}`]
  })
  return refusals[0] ?? null
}

export const readDecisions = (items: readonly Json[]): Read => {
  const decisions: Decision[] = []
  const skipped: string[] = []
  items.forEach((value, at) => {
    const decision = decisionOf(value)
    if (typeof decision === "string") skipped.push(`${named(value, at)} is skipped: ${decision}`)
    else decisions.push(decision)
  })
  return { decisions, skipped }
}

export const inForce = (decision: Decision, at: At): boolean => Date.parse(decision.until) > Date.parse(at)

export const covers = (decision: Decision, call: GatedCall): boolean => inForce(decision, call.at) && (decision.role === null || decision.role === call.caller.role)

export const standing = (decisions: readonly Decision[], call: GatedCall): readonly Decision[] => decisions.filter((decision) => covers(decision, call))
