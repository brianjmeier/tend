import { join } from "node:path"

import { couldNotVerify, retentionOf, type CloneRetention } from "./lib/clone-retention"
import { messageOf } from "./lib/errors"
import { WorkspacePreservedError, type ManagedWorkspaces } from "./lib/managed-workspaces"
import type { RosterEntry } from "./lib/roster-entry"
import { builderName, isClosed, type State } from "./memory"

export type KeptClone = { slot: string; label: string; reason: string }

export type Freed = { freed: number; bytes: number }

export type CloneSweepIo = {
  clones: ManagedWorkspaces
  root: string
  entries: () => Promise<readonly RosterEntry[]>
  peerEntries: () => Promise<readonly RosterEntry[]>
  sizeOf: (dir: string) => Promise<number | null>
  archive: (session: string) => Promise<void>
  settle: (archived: readonly string[]) => Promise<void>
}

type Board = readonly { id: string }[]

const MEASURED_AT_ONCE = 8

const BRIEFED_CASE = /^(R-\d+) — /

const briefedCaseOf = (entry: RosterEntry): string | null => BRIEFED_CASE.exec(entry.goal)?.[1] ?? null

export const finishedBuilders = (state: State, board: Board, working: (session: string) => boolean, entries: readonly RosterEntry[]): readonly string[] => {
  const isIdle = (session: string): boolean => !working(session) && board.some((standing) => standing.id === session)
  const named = state.cases.flatMap((held) => isClosed(held.phase) && held.builder !== null ? [held.builder] : [])
  const building = new Set(state.cases.flatMap((held) => !isClosed(held.phase) && held.builder !== null ? [held.builder] : []))
  const briefed = entries.flatMap((entry) => {
    const id = briefedCaseOf(entry)
    const held = id === null ? undefined : state.cases.find((candidate) => candidate.id === id)
    return held !== undefined && isClosed(held.phase) && entry.archived !== true && entry.sessionId !== undefined ? [entry.sessionId] : []
  })
  return [...new Set([...named, ...briefed])].filter((session) => isIdle(session) && !building.has(session) && session !== state.keeper)
}

const ownsClone = (entry: RosterEntry): boolean => entry.workspace?.mode === "isolated"

const isLeaving = (entry: RosterEntry, board: Board): boolean => {
  if (!ownsClone(entry) || entry.cloneRetention !== undefined) return false
  const session = entry.sessionId
  return entry.archived === true || entry.departed === true || (session !== undefined && !board.some((standing) => standing.id === session))
}

const references = (entry: RosterEntry, slot: string, dir: string): boolean => {
  const workspace = entry.workspace
  if (workspace?.mode === "inherited" && workspace.clone.slot === slot) return true
  return workspace !== undefined && "cwd" in workspace && (workspace.cwd === dir || workspace.cwd.startsWith(`${dir}/`))
}

const keptWords = (retention: CloneRetention): string => `kept: ${retention.fragment}`

export const createCloneSweep = () => {
  const measured = new Map<string, number | null>()
  const bareKept = new Map<string, CloneRetention>()

  const measure = async (io: CloneSweepIo, slots: readonly string[]): Promise<void> => {
    const fresh = slots.filter((slot) => !measured.has(slot))
    for (let at = 0; at < fresh.length; at += MEASURED_AT_ONCE) {
      const batch = fresh.slice(at, at + MEASURED_AT_ONCE)
      const sizes = await Promise.all(batch.map((slot) => io.sizeOf(join(io.root, slot)).catch(() => null)))
      batch.forEach((slot, index) => measured.set(slot, sizes[index] ?? null))
    }
  }

  const bareOf = async (io: CloneSweepIo, listed: readonly string[], own: readonly RosterEntry[]): Promise<readonly string[]> => {
    const all = [...own, ...(await io.peerEntries())]
    return listed.filter((slot) => !own.some((entry) => entry.slot === slot) && !all.some((entry) => references(entry, slot, join(io.root, slot))))
  }

  const removeBare = async (io: CloneSweepIo, slot: string): Promise<void> => {
    try { await io.clones.remove(slot) }
    catch (error) {
      bareKept.set(slot, error instanceof WorkspacePreservedError
        ? { fragment: error.assessment.fragment, sentence: error.assessment.reason }
        : couldNotVerify(messageOf(error)))
    }
  }

  const tally = (listed: readonly string[], own: readonly RosterEntry[]): Freed => {
    const there = new Set(listed)
    let freed = 0
    let bytes = 0
    for (const [slot, size] of measured) {
      const kept = bareKept.has(slot) || own.some((entry) => entry.slot === slot && entry.cloneRetention !== undefined)
      if (there.has(slot) && !kept) continue
      measured.delete(slot)
      if (there.has(slot)) continue
      freed += 1
      bytes += size ?? 0
    }
    return { freed, bytes }
  }

  const run = async (io: CloneSweepIo, state: State, board: Board, working: (session: string) => boolean): Promise<Freed> => {
    const listed = await io.clones.list()
    const before = await io.entries()
    const freed = tally(listed, before)
    const finishing = finishedBuilders(state, board, working, before)
    const finishingSlots = before.flatMap((entry) => entry.sessionId !== undefined && finishing.includes(entry.sessionId) && ownsClone(entry) ? [entry.slot] : [])
    const bare = (await bareOf(io, listed, before)).filter((slot) => !bareKept.has(slot))
    const leaving = before.flatMap((entry) => isLeaving(entry, board) && listed.includes(entry.slot) ? [entry.slot] : [])
    await measure(io, [...finishingSlots, ...leaving, ...bare].filter((slot) => listed.includes(slot)))
    for (const session of finishing) await io.archive(session)
    for (const slot of bare) await removeBare(io, slot)
    await io.settle(finishing)
    return freed
  }

  const keptOf = async (io: CloneSweepIo, state: State): Promise<readonly KeptClone[]> => {
    const listed = new Set(await io.clones.list())
    const labelOf = (entry: RosterEntry): string => {
      const held = state.cases.find((candidate) => candidate.builder !== null && candidate.builder === entry.sessionId)
      return held === undefined ? entry.slot : builderName(held)
    }
    const fromRoster = (await io.entries()).flatMap((entry) => {
      const retention = entry.cloneRetention
      if (retention === undefined || !ownsClone(entry) || !listed.has(entry.slot)) return []
      return [{ slot: entry.slot, label: labelOf(entry), reason: keptWords(retentionOf(retention)) }]
    })
    const bare = [...bareKept].flatMap(([slot, retention]) => listed.has(slot) ? [{ slot, label: slot, reason: keptWords(retention) }] : [])
    return [...fromRoster, ...bare]
  }

  return { run, keptOf }
}
export const CLONE_SWEEP_EVERY_MS = 10 * 60 * 1000
