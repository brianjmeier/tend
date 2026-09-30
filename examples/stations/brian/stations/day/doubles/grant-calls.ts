import { createHash } from "node:crypto"
import { readdir } from "node:fs/promises"
import { join } from "node:path"

import type { GrantCallSummary, GrantCallsAnswer, GrantCallsInput } from "tend"

import { ensurePrivateDirectory, readPrivateJson, syncPrivateDirectory, writePrivateJson } from "../lib/private-state"
import type { PlanningClock, PlanningDay } from "../time"

const PRIVATE = "Day's grant-call archive is not private owned state."
const SHAPE = "Day's grant-call archive is malformed."
const CURSOR = "cursor.json"
const PAGE = /^page-[a-f0-9]{64}\.json$/
const PAGE_LIMIT = 1_000
type StoredPage = { after: string | null; calls: GrantCallSummary[] }
type CrashSeams = { afterPageSync?: () => void | Promise<void>; afterCursorWrite?: () => void | Promise<void> }

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const callOf = (value: unknown): GrantCallSummary => {
  if (!record(value) ||
      ![value.id, value.grantId, value.epoch, value.sessionId, value.operation, value.resource, value.inputHash]
        .every((part) => typeof part === "string" && part.length > 0) ||
      typeof value.at !== "string" || !Number.isFinite(Date.parse(value.at)) ||
      !["admitted", "succeeded", "refused", "unknown"].includes(value.outcome as string)) throw new Error(SHAPE)
  return value as GrantCallSummary
}

const pageOf = (value: unknown): StoredPage => {
  if (!record(value) || value.version !== 2 ||
      !(value.after === null || typeof value.after === "string" && value.after.length > 0) ||
      !Array.isArray(value.calls) || value.calls.length < 1 || value.calls.length > 100) throw new Error(SHAPE)
  return { after: value.after as string | null, calls: value.calls.map(callOf) }
}

/** Admission facts are immutable; only an admitted outcome can finish. */
const assertProgression = (prior: GrantCallSummary, next: GrantCallSummary): void => {
  if (prior.id !== next.id || prior.grantId !== next.grantId || prior.epoch !== next.epoch ||
      prior.sessionId !== next.sessionId || prior.operation !== next.operation ||
      prior.resource !== next.resource || prior.at !== next.at || prior.inputHash !== next.inputHash ||
      prior.outcome !== "admitted" && prior.outcome !== next.outcome) throw new Error(SHAPE)
}

/** Day's private projection of the issuer journal. New pages are written before
 * advancing the cursor; pages with admitted calls are reread until they finish.
 * Replaying a page after a crash merges by call id and exact outcome progression. */
export const createGrantCallArchive = (root: string, clock: PlanningClock, crashSeams: CrashSeams = {}) => {
  const byId = new Map<string, GrantCallSummary>()
  const byEpoch = new Map<string, GrantCallSummary[]>()
  const byDay = new Map<PlanningDay, GrantCallSummary[]>()
  const locations = new Map<string, { epochIndex: number; dayIndex: number; day: PlanningDay }>()
  const pending = new Map<string, StoredPage>()
  let directory: string | undefined
  let after: string | undefined
  let initialized = false
  let queue: Promise<void> = Promise.resolve()

  const add = (call: GrantCallSummary): void => {
    const prior = byId.get(call.id)
    if (prior !== undefined) {
      assertProgression(prior, call)
      if (prior.outcome !== call.outcome) {
        byId.set(call.id, call)
        const location = locations.get(call.id)!
        byEpoch.get(call.epoch)![location.epochIndex] = call
        byDay.get(location.day)![location.dayIndex] = call
      }
      return
    }
    byId.set(call.id, call)
    const epoch = byEpoch.get(call.epoch) ?? []
    const epochIndex = epoch.length
    epoch.push(call)
    byEpoch.set(call.epoch, epoch)
    const day = clock.dayOf(Date.parse(call.at))
    const dated = byDay.get(day) ?? []
    const dayIndex = dated.length
    dated.push(call)
    byDay.set(day, dated)
    locations.set(call.id, { epochIndex, dayIndex, day })
  }

  const initialize = async (): Promise<string> => {
    if (initialized) return directory!
    const safe = await ensurePrivateDirectory(root, PRIVATE)
    const pages = new Map<string | null, { name: string; page: StoredPage }>()
    for (const name of (await readdir(safe)).filter((name) => PAGE.test(name))) {
      const value = await readPrivateJson(join(safe, name), { maxBytes: 1_048_576, stateError: PRIVATE, shapeError: SHAPE })
      const page = pageOf(value)
      if (`page-${createHash("sha256").update(page.calls[0]!.id).digest("hex")}.json` !== name || pages.has(page.after)) throw new Error(SHAPE)
      pages.set(page.after, { name, page })
    }
    const seen = new Set<string>()
    const boundaries = new Set<string>()
    let predecessor: string | null = null
    let visited = 0
    for (let link = pages.get(predecessor); link !== undefined; link = pages.get(predecessor)) {
      visited += 1
      for (const call of link.page.calls) {
        if (seen.has(call.id)) throw new Error(SHAPE)
        seen.add(call.id)
        add(call)
      }
      if (link.page.calls.some((call) => call.outcome === "admitted")) pending.set(link.name, link.page)
      predecessor = link.page.calls.at(-1)!.id
      boundaries.add(predecessor)
    }
    if (visited !== pages.size) throw new Error(SHAPE)
    const cursor = await readPrivateJson(join(safe, CURSOR), { maxBytes: 1_024, stateError: PRIVATE, shapeError: SHAPE })
    if (cursor !== undefined) {
      if (!record(cursor) || typeof cursor.after !== "string" || cursor.after.length === 0 || !boundaries.has(cursor.after)) throw new Error(SHAPE)
      after = cursor.after
    }
    directory = safe
    initialized = true
    return safe
  }

  const refreshPending = async (safe: string, read: (input?: GrantCallsInput) => Promise<GrantCallsAnswer>): Promise<void> => {
    for (const [name, stored] of pending) {
      const page = await read(stored.after === null ? { limit: 100 } : { after: stored.after, limit: 100 })
      if (!Array.isArray(page.calls) || page.calls.length < stored.calls.length || page.calls.length > 100) throw new Error(SHAPE)
      const latest = stored.calls.map((call, index) => {
        const updated = callOf(page.calls[index])
        assertProgression(call, updated)
        return updated
      })
      if (latest.some((call, index) => call.outcome !== stored.calls[index]!.outcome)) {
        await writePrivateJson(safe, name, { version: 2, after: stored.after, calls: latest })
        await syncPrivateDirectory(safe, PRIVATE)
      }
      for (const call of latest) add(call)
      if (latest.some((call) => call.outcome === "admitted")) pending.set(name, { after: stored.after, calls: latest })
      else pending.delete(name)
    }
  }

  const readTail = async (read: (input?: GrantCallsInput) => Promise<GrantCallsAnswer>): Promise<void> => {
    const safe = await initialize()
    await refreshPending(safe, read)
    for (let pageNumber = 0; pageNumber < PAGE_LIMIT; pageNumber += 1) {
      const before = after
      const page = await read(before === undefined ? { limit: 100 } : { after: before, limit: 100 })
      if (!Array.isArray(page.calls) || page.calls.length > 100 ||
          (page.next !== null && (page.calls.length === 0 || page.next !== page.calls.at(-1)?.id))) throw new Error(SHAPE)
      const calls = page.calls.map(callOf)
      if (calls.length > 0) {
        const last = calls.at(-1)!.id
        if (last === before) throw new Error("Day's grant-call read did not advance.")
        for (const call of calls) {
          const prior = byId.get(call.id)
          if (prior !== undefined) assertProgression(prior, call)
        }
        const name = `page-${createHash("sha256").update(calls[0]!.id).digest("hex")}.json`
        const stored = { after: before ?? null, calls }
        await writePrivateJson(safe, name, { version: 2, ...stored })
        await syncPrivateDirectory(safe, PRIVATE)
        await crashSeams.afterPageSync?.()
        await writePrivateJson(safe, CURSOR, { after: last })
        await crashSeams.afterCursorWrite?.()
        await syncPrivateDirectory(safe, PRIVATE)
        for (const call of calls) add(call)
        if (calls.some((call) => call.outcome === "admitted")) pending.set(name, stored)
        else pending.delete(name)
        after = last
      }
      if (page.next === null) return
    }
    throw new Error("Day's grant-call catch-up exceeded 1,000 pages; the saved cursor will resume on the next pass.")
  }

  return {
    sync(read: (input?: GrantCallsInput) => Promise<GrantCallsAnswer>): Promise<void> {
      const result = queue.then(() => readTail(read))
      queue = result.catch(() => {})
      return result
    },
    forEpoch: (epoch: string): readonly GrantCallSummary[] => byEpoch.get(epoch) ?? [],
    forDay: (day: PlanningDay): readonly GrantCallSummary[] => byDay.get(day) ?? [],
    dayCounts: (): { day: PlanningDay; count: number }[] =>
      [...byDay].map(([day, calls]) => ({ day, count: calls.length })).sort((a, b) => a.day.localeCompare(b.day)),
  }
}
