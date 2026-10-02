import type { WorkerSummary, WorkersProjection } from "./controller"
import type { Ask } from "./lib/asks"
import { NO_FOLDERS, slotsIn, type FolderRecord } from "./folders/worker-folders"
import type { DayWorkerFolder, DayWorkerLifecycle, DayWorkerLifecycleFact, DayWorkerTidy } from "./lib/day-worker-feed"
import type { HeldProposal } from "./tidy-proposals"
import type { ScreenSession } from "./view-model"
import { workersScreen } from "./view-model"
import { topRowsOf, type WorkerRow } from "./view-model-rows"

const lifeOf = (worker: WorkerSummary | undefined, session: ScreenSession | undefined): DayWorkerLifecycle => {
  if (worker?.retirement !== undefined) return "retired"
  if (worker === undefined) {
    if (session?.conversation?.status === "waiting") return "dialog-waiting"
    if (session?.conversation?.status === "running" || session?.conversation?.status === "compacting" || session?.conversation?.status === "stopping") return "running"
    if (session?.conversation?.status === "idle" || session?.conversation?.status === "exited") return "resting"
    if (session?.conversation?.status === "failed") return "failed"
    return "unknown"
  }
  if (worker.state === "departed") return "unknown"
  if (worker.state === "archived") return "unknown"
  if (worker.state === "running" && session?.conversation?.status === "waiting") return "dialog-waiting"
  if ((worker.state === "running" || worker.state === "resting") && session?.conversation?.status === "failed") return "failed"
  return worker.state
}

const rosterFactsOf = (worker: WorkerSummary) => ({
  role: worker.role,
  supervisor: worker.supervisor,
  root: worker.root,
  depth: worker.depth,
  goal: worker.goal,
  ...(worker.createdAt === undefined ? {} : { createdAt: worker.createdAt }),
  ...(worker.failure === undefined ? {} : { failure: worker.failure }),
  ...(worker.outcome === undefined ? {} : { outcome: worker.outcome }),
  ...(worker.done === undefined ? {} : { done: worker.done }),
  ...(worker.retirement === undefined ? {} : { retirement: worker.retirement }),
})

const factOf = (row: WorkerRow, workers: ReadonlyMap<string, WorkerSummary>, sessions: ReadonlyMap<string, ScreenSession>, seen: Set<string>): DayWorkerLifecycleFact[] => {
  const children = row.children.flatMap((child) => factOf(child, workers, sessions, seen))
  const worker = workers.get(row.slot)
  const session = row.sessionId === null ? undefined : sessions.get(row.sessionId)
  if (worker === undefined && row.sessionId === null && !row.slot.startsWith("session:")) return children
  if (worker !== undefined) seen.add(worker.slot)
  return [{
    slot: row.slot,
    sessionId: row.sessionId,
    title: row.name,
    work: row.work,
    ownNeeds: row.own.work === "needs",
    word: row.own.word,
    hand: row.hand ?? "",
    at: row.lastActiveAt ?? row.at,
    lifecycle: lifeOf(worker, session),
    ...(session?.lastActiveAt === undefined ? {} : { signalAt: session.lastActiveAt }),
    ...(session?.inputRevision === undefined ? {} : { inputRevision: session.inputRevision }),
    ...(worker === undefined ? {} : rosterFactsOf(worker)),
    children,
  }]
}

/** Archived and temporarily absent workers have no page row. Their roster
 * slots still publish so Day can distinguish a tombstone from uncertainty. */
const unseenFactOf = (worker: WorkerSummary): DayWorkerLifecycleFact => {
  const lifecycle = lifeOf(worker, undefined)
  return {
    slot: worker.slot,
    sessionId: worker.sessionId,
    title: worker.goal,
    work: lifecycle === "failed" ? "needs" : lifecycle === "pending" ? "working" : "done",
    ownNeeds: lifecycle === "failed",
    word: lifecycle === "failed" ? "launch failed" : lifecycle === "pending" ? "starting" : lifecycle === "retired" ? "retired" : "unknown",
    hand: worker.failure?.message ?? worker.outcome?.summary ?? "",
    at: worker.failure?.at ?? worker.outcome?.at ?? worker.createdAt ?? null,
    lifecycle,
    ...rosterFactsOf(worker),
    children: [],
  }
}

/** Each fact wearing the tidy proposals Workers holds for its slot and the name of the folder it is filed in, all the way down. */
const dressed = (facts: readonly DayWorkerLifecycleFact[], tidies: ReadonlyMap<string, readonly DayWorkerTidy[]>, folders: ReadonlyMap<string, string>): DayWorkerLifecycleFact[] =>
  facts.map((fact) => {
    const tidy = tidies.get(fact.slot)
    const folder = folders.get(fact.slot)
    return { ...fact, ...(tidy === undefined ? {} : { tidy }), ...(folder === undefined ? {} : { folder }), children: dressed(fact.children, tidies, folders) }
  })

const tidyBySlot = (proposals: readonly HeldProposal[]): Map<string, DayWorkerTidy[]> => {
  const bySlot = new Map<string, DayWorkerTidy[]>()
  for (const { id, kind, state, slot } of proposals) bySlot.set(slot, [...(bySlot.get(slot) ?? []), { id, kind, state }])
  return bySlot
}

const folderBySlot = (record: FolderRecord): Map<string, string> => {
  const labels = new Map(record.folders.map((folder) => [folder.id, folder.label]))
  return new Map(Object.entries(record.filed).flatMap(([slot, filing]) => {
    const label = labels.get(filing.folder)
    return label === undefined ? [] : [[slot, label] as const]
  }))
}

/** Brian's ruling (2026-09-30): Workers publishes its folders to Day — each by the name Brian sees, with the slots it holds in order. */
export const dayFoldersOf = (record: FolderRecord): DayWorkerFolder[] =>
  record.folders.map((folder) => ({ id: folder.id, name: folder.label, workers: [...slotsIn(record, folder.id)] }))

/** The same row rules Workers uses on its own page, before any Day placement. */
export const dayFactsOf = (projection: WorkersProjection, sessions: readonly ScreenSession[], asks: readonly Ask[], now: number, proposals: readonly HeldProposal[] = [], folders: FolderRecord = NO_FOLDERS): DayWorkerLifecycleFact[] => {
  const workers = new Map(projection.workers.map((worker) => [worker.slot, worker]))
  const bySession = new Map(sessions.map((session) => [session.id, session]))
  const seen = new Set<string>()
  const rows = topRowsOf(workersScreen(projection, sessions), projection.workers, sessions, {}, {}, now, null, asks)
    .flatMap((row) => factOf(row, workers, bySession, seen))
  return dressed([...rows, ...projection.workers.filter((worker) => !seen.has(worker.slot)).map(unseenFactOf)], tidyBySlot(proposals), folderBySlot(folders))
}
