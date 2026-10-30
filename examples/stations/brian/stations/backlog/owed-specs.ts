import { isRecord } from "./lib/decode"
import { flowKindOf } from "./lib/item-shapes"

const SPEC_ATTEMPTS = 5
const FIRST_RETRY_MS = 60_000

export type OwedSpec = {
  ticket: { id: string; title: string }
  flow: "file" | "build"
  repository: string
  notes: string
  project: string | null
  attempts: number
  nextAt: number
  why: string
}

export type Owing = Pick<OwedSpec, "ticket" | "flow" | "repository" | "notes" | "project">

export type OwedSpecs = {
  due: () => readonly OwedSpec[]
  stalledOf: (ticket: string) => string | null
  owe: (spec: Owing) => Promise<void>
  failed: (ticket: string, why: string) => Promise<void>
  retry: (ticket: string) => Promise<void>
  remove: (tickets: readonly string[]) => Promise<void>
  tickets: () => readonly string[]
}

type OwedSave = (owed: readonly OwedSpec[]) => Promise<void>

type StoredOwedSpec = Omit<OwedSpec, "flow"> & { flow: OwedSpec["flow"] | "interview" }

const isOwedSpec = (value: unknown): value is StoredOwedSpec =>
  isRecord(value) && isRecord(value.ticket) && typeof value.ticket.id === "string" && value.ticket.id !== "" && typeof value.ticket.title === "string"
  && (value.flow === "file" || value.flow === "interview" || value.flow === "build") && typeof value.repository === "string" && typeof value.notes === "string"
  && (value.project === null || typeof value.project === "string") && Number.isInteger(value.attempts) && Number.isFinite(value.nextAt) && typeof value.why === "string"

export const decodeOwedSpecs = (value: unknown): OwedSpec[] => (Array.isArray(value) ? value.filter(isOwedSpec).map((spec): OwedSpec => ({ ...spec, flow: flowKindOf(spec.flow) })) : [])

const isStalled = (spec: OwedSpec) => spec.attempts >= SPEC_ATTEMPTS

export const owedSpecsOf = (initial: readonly OwedSpec[], save: OwedSave, now: () => number): OwedSpecs => {
  const held = new Map(initial.map((spec) => [spec.ticket.id, spec]))
  const saved = () => save([...held.values()])
  return {
    due: () => [...held.values()].filter((spec) => !isStalled(spec) && spec.nextAt <= now()),
    stalledOf: (ticket) => {
      const spec = held.get(ticket)
      return spec !== undefined && isStalled(spec) ? spec.why : null
    },
    owe: async (spec) => {
      if (held.has(spec.ticket.id)) return
      held.set(spec.ticket.id, { ...spec, attempts: 0, nextAt: now(), why: "" })
      await saved()
    },
    failed: async (ticket, why) => {
      const spec = held.get(ticket)
      if (spec === undefined) return
      const attempts = spec.attempts + 1
      held.set(ticket, { ...spec, attempts, nextAt: now() + FIRST_RETRY_MS * 2 ** (attempts - 1), why })
      await saved()
    },
    retry: async (ticket) => {
      const spec = held.get(ticket)
      if (spec === undefined) throw new Error(`No spec is owed on ${ticket}.`)
      if (!isStalled(spec)) throw new Error(`${ticket}'s spec is still being tried; Retry waits until it gives up.`)
      held.set(ticket, { ...spec, attempts: 0, nextAt: now(), why: "" })
      await saved()
    },
    remove: async (tickets) => {
      const removed = tickets.filter((ticket) => held.delete(ticket))
      if (removed.length === 0) return
      await saved()
    },
    tickets: () => [...held.keys()],
  }
}
