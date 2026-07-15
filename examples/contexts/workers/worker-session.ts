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
