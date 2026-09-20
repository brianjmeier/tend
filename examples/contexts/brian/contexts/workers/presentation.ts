import type { ContextPresenter, ContextSessionGroup, LifeState, RelatedSession } from "tend/kit"

type Worker = { slot: string; sessionId: string | null; supervisor: string | null; goal: string; state: string; createdAt?: string; outcome?: { at: string; summary: string }; launch?: { model?: string } }
/** The folder record as the draw carries it (lib/worker-folders). */
type Folders = {
  folders?: readonly { id: string; label: string }[]
  filed?: Readonly<Record<string, { folder: string; place: number }>>
  grouping?: string
}
const boardIntake: NonNullable<ReturnType<ContextPresenter>["boardIntake"]> = ({ session, board, shape }) => ({
      ...("text" in shape && typeof shape.text === "string" && shape.text.trim().length > 0 ? { prompt: shape.text.trim() } : {}),
      link: { session, board, shape: shape.id },
    })

/**
 * The sidebar's rows, filed the way the page files them (folders, decided).
 *
 * The sidebar follows the page: the record says how the page is grouped, and
 * only `folder` puts groups in the column — every other grouping leaves the
 * sidebar the flat list it has always been. The shell draws the words and
 * files the sessions; it reads nothing else out of them.
 */
const groupingOf = (draw: { workers?: Worker[]; folders?: Folders } | null): readonly ContextSessionGroup[] | undefined => {
  const record = draw?.folders
  if (record === undefined || record.grouping !== "folder") return undefined
  const sessionOf = new Map((draw?.workers ?? []).map((worker) => [worker.slot, worker.sessionId]))
  const filed = record.filed ?? {}
  return (record.folders ?? []).map((folder) => ({
    id: folder.id,
    label: folder.label,
    sessions: Object.entries(filed)
      .filter(([, filing]) => filing.folder === folder.id)
      .sort(([, left], [, right]) => left.place - right.place)
      .flatMap(([slot]) => {
        const session = sessionOf.get(slot)
        return session === undefined || session === null ? [] : [session]
      }),
  }))
}

/** The shell's life word for a roster state; a state it does not name is at rest. */
const LIFE_OF_STATE: Readonly<Record<string, LifeState>> = { running: "working", returned: "returned", pending: "queued", failed: "broken", departed: "gone" }

const relatedSessionOf = (worker: Worker & { supervisor: string }): RelatedSession => {
  const at = worker.outcome?.at ?? worker.createdAt
  return {
    id: worker.slot, parent: worker.supervisor, sessionId: worker.sessionId, title: worker.goal,
    state: LIFE_OF_STATE[worker.state] ?? "resting", live: worker.state === "running" || worker.state === "pending",
    ...(at === undefined ? {} : { at }),
    ...(worker.outcome === undefined ? {} : { summary: worker.outcome.summary }),
    ...(worker.launch?.model === undefined ? {} : { model: worker.launch.model }),
  }
}

/** The roster vocabulary belongs to the view that publishes it. */
export const presentWorkers: ContextPresenter = ({ draw }) => {
  const held = draw as { workers?: Worker[]; folders?: Folders } | null
  const workers = held?.workers
  const isSupervised = (worker: Worker): worker is Worker & { supervisor: string } => worker.supervisor !== null && worker.state !== "archived"
  const grouping = groupingOf(held)
  return {
    relatedSessions: !Array.isArray(workers) ? [] : workers.filter(isSupervised).map(relatedSessionOf),
    ...(grouping === undefined ? {} : { grouping }),
    boardIntake,
  }
}
