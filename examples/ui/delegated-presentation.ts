import type { ContextPresenter, LifeState, RelatedSession } from "tend/kit"

type Worker = { slot: string; sessionId: string | null; supervisor: string | null; goal: string; state: string; createdAt?: string; outcome?: { at: string; summary: string }; launch?: { model?: string } }
const boardIntake: NonNullable<ReturnType<ContextPresenter>["boardIntake"]> = ({ session, board, shape }) => ({
      ...("text" in shape && typeof shape.text === "string" && shape.text.trim().length > 0 ? { prompt: shape.text.trim() } : {}),
      link: { session, board, shape: shape.id },
    })

/** The roster vocabulary belongs to the view that publishes it. */
export const presentWorkers: ContextPresenter = ({ draw }) => {
  const workers = (draw as { workers?: Worker[] } | null)?.workers
  const states: Record<string, LifeState> = { running: "working", returned: "returned", pending: "queued", failed: "broken", departed: "gone" }
  return {
    relatedSessions: !Array.isArray(workers) ? [] : workers.flatMap((worker): RelatedSession[] => worker.supervisor === null || worker.state === "archived" ? [] : [{
      id: worker.slot, parent: worker.supervisor, sessionId: worker.sessionId, title: worker.goal,
      state: states[worker.state] ?? "resting", live: worker.state === "running" || worker.state === "pending",
      ...((worker.outcome?.at ?? worker.createdAt) === undefined ? {} : { at: worker.outcome?.at ?? worker.createdAt }),
      ...(worker.outcome === undefined ? {} : { summary: worker.outcome.summary }),
      ...(worker.launch?.model === undefined ? {} : { model: worker.launch.model }),
    }]),
    boardIntake,
  }
}
