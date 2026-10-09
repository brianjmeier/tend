import type { LogGroup, LogGroupListing } from "../../tend/src/index"
import { isRecord } from "./wire-vocabulary"

const refused = (): never => { throw new Error("The log groups listing was refused.") }
const text = (value: unknown): string => typeof value === "string" ? value : refused()
const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : refused()
const list = (value: unknown): readonly unknown[] => Array.isArray(value) ? value : refused()
const KINDS = new Set(["error", "threw", "git", "stall"])

const decodeGroup = (value: unknown): LogGroup => {
  const group = record(value)
  const kind = text(group.kind)
  if (!KINDS.has(kind) || typeof group.count !== "number" || !Number.isSafeInteger(group.count) || group.count < 1) refused()
  return { key: text(group.key), kind: kind as LogGroup["kind"], message: text(group.message), detail: list(group.detail).map(text),
    count: group.count as number, firstAt: text(group.firstAt), lastAt: text(group.lastAt) }
}

export const decodeLogGroupListing = (value: unknown): LogGroupListing => {
  const listing = record(value)
  return {
    hosts: list(listing.hosts).map((entry) => {
      const host = record(entry)
      if (typeof host.local !== "boolean") refused()
      return { machine: text(host.machine), local: host.local as boolean, groups: list(host.groups).map(decodeGroup) }
    }),
    unreachable: list(listing.unreachable).map((entry) => {
      const unreachable = record(entry)
      return { machineId: text(unreachable.machineId), detail: text(unreachable.detail) }
    }),
  }
}
