import type { ArchivedLine, Hand, TendyId } from "../../protocol/src/index"
import { ageOf } from "./fill"
import type { Data } from "./index"
import { compareMatches, exactIdentity, searchScorer } from "./search-match"

export const NOT_KEPT = "Archived before Tend kept what a restore needs"

export type Restore = { readonly kind: "offered" } | { readonly kind: "notKept"; readonly words: string }

export type ArchivedRowView = {
  readonly id: TendyId
  readonly name: string
  readonly why: string | null
  readonly meta: string
  readonly restore: Restore
}

export type ArchiveView = { readonly sub: string; readonly empty: boolean; readonly rows: readonly ArchivedRowView[] }

type Row = { readonly view: ArchivedRowView; readonly role: string; readonly endedAt: number }

const NO_LONGER_HERE = "a Tendy no longer here"

const byWhom = (line: ArchivedLine, nameOf: (tendy: TendyId) => string): string => {
  const by: Hand = line.endedBy
  if (by.kind === "person") return "by you"
  if (by.kind === "tend") return "by Tend"
  if (by.kind === "machine") return `by ${by.machine}`
  return by.tendy === line.id ? "by itself" : `by ${nameOf(by.tendy)}`
}

const searched = (rows: readonly Row[], query: string): readonly Row[] => {
  const score = searchScorer(query)
  const isNamed = exactIdentity(query)
  const matched = rows
    .flatMap((row) => {
      const match = score(row.view.name, row.view.why ?? "", [row.role, row.view.id])
      return match === null ? [] : [{ row, match }]
    })
    .sort((a, b) => compareMatches(a.match, b.match))
    .map(({ row }) => row)
  const named = matched.filter((row) => isNamed([row.view.name, row.view.id]))
  return named.length > 0 ? named : matched
}

export const archiveView = (lines: readonly ArchivedLine[], data: Pick<Data, "roles" | "tendies">, now: number, query: string): ArchiveView => {
  const names = new Map<TendyId, string>([...lines.map((line) => [line.id, line.name] as const), ...data.tendies.map((tendy) => [tendy.id, tendy.name] as const)])
  const nameOf = (tendy: TendyId): string => names.get(tendy) ?? NO_LONGER_HERE
  const roleOf = (line: ArchivedLine): string => data.roles.find((role) => role.id === line.role)?.name ?? line.role
  const rows = lines.map((line): Row => {
    const role = roleOf(line)
    return {
      role,
      endedAt: Date.parse(line.endedAt),
      view: {
        id: line.id,
        name: line.name,
        why: line.why,
        meta: `${role} · archived ${ageOf(line.endedAt, now)} ago ${byWhom(line, nameOf)}`,
        restore: line.kept ? { kind: "offered" } : { kind: "notKept", words: NOT_KEPT },
      },
    }
  })
  const newest = [...rows].sort((a, b) => b.endedAt - a.endedAt)
  const shown = query.trim().length === 0 ? newest : searched(newest, query)
  return { sub: `${lines.length} archived`, empty: lines.length === 0, rows: shown.map(({ view }) => view) }
}
