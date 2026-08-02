import { randomUUID } from "node:crypto"
import { Effect } from "effect"

export const WORKERS_CONTEXT_ID = "workers"

export interface WorkerHarnessRequest {
  readonly sessionId: string
  readonly task?: string
}

export interface WorkerHarnessLaunch {
  readonly executable: string
  readonly args: readonly string[]
  readonly env?: Readonly<Record<string, string>>
}

export interface WorkerHarnessAdapter {
  readonly launch: (request: WorkerHarnessRequest) => WorkerHarnessLaunch
}

export interface WorkerSessionInput {
  readonly id: string
  readonly contextId: typeof WORKERS_CONTEXT_ID
  readonly displayName: string
  readonly launch: WorkerHarnessLaunch
}

export interface WorkerLaunchRequest {
  readonly sessionId: string
  readonly contextId: string
  readonly repositoryPath: string
  readonly requestedLaunch: WorkerHarnessLaunch & { readonly cwd?: string }
}

export type WorkerWorkspaceProvisioner = (request: {
  readonly repositoryPath: string
  readonly sessionId: string
}) => Promise<string>

export interface CreateWorkerSessionInputOptions {
  readonly adapter: WorkerHarnessAdapter
  readonly createId?: () => string
  readonly id?: string
  readonly task?: string
}

/**
 * The card leads with the work, not the hash: a tasked worker is named after
 * its task (the id stays the permanent identity underneath), and a bare one
 * gets a short readable handle until someone renames it or hands it a task.
 * The display name is bounded single-line text (≤80), so the task is
 * flattened and truncated to fit.
 */
const workerDisplayName = (id: string, task?: string): string => {
  const fromTask = task?.replace(/\s+/g, " ").trim().slice(0, 80)
  if (fromTask !== undefined && fromTask.length > 0) return fromTask
  return `worker ${id.slice("worker-".length, "worker-".length + 8)}`
}

export const createWorkerSessionInput = ({
  adapter,
  createId = randomUUID,
  id: requestedId,
  task,
}: CreateWorkerSessionInputOptions): WorkerSessionInput => {
  const id = requestedId ?? `worker-${createId()}`
  return {
    id,
    contextId: WORKERS_CONTEXT_ID,
    displayName: workerDisplayName(id, task),
    launch: adapter.launch({
      sessionId: id,
      ...(task === undefined ? {} : { task }),
    }),
  }
}

export const createWorkerLaunchResolver = (
  provisionWorkspace: WorkerWorkspaceProvisioner,
) =>
  ({
    repositoryPath,
    requestedLaunch,
    sessionId,
  }: WorkerLaunchRequest): Effect.Effect<
    WorkerHarnessLaunch & { readonly cwd: string },
    unknown
  > =>
    Effect.tryPromise({
      try: () => provisionWorkspace({ repositoryPath, sessionId }),
      catch: (cause) => cause,
    }).pipe(
      Effect.map((cwd) => ({
        ...requestedLaunch,
        cwd,
      })),
    )
