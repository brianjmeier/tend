import { createHash } from "node:crypto"
import { Effect, Schema } from "effect"
import type {
  ContextDefinition,
  ContextSessionCreateHandler,
} from "tend"
import { defineContextCommand } from "tend"
import {
  createWorkerLaunchResolver,
  createWorkerSessionInput,
  WORKERS_CONTEXT_ID,
  type WorkerHarnessAdapter,
  type WorkerWorkspaceProvisioner,
} from "./worker-session"

export interface CreateWorkersContextDefinitionOptions {
  readonly adapter: WorkerHarnessAdapter
  readonly createId?: () => string
  readonly provisionWorkspace: WorkerWorkspaceProvisioner
}

export const createWorkersContextDefinition = ({
  adapter,
  createId,
  provisionWorkspace,
}: CreateWorkersContextDefinitionOptions): ContextDefinition => ({
  id: WORKERS_CONTEXT_ID,
  title: "Workers",
  commands: [
    defineContextCommand({
      id: "create-task",
      description: "Delegate a task to a new isolated Workers session.",
      input: Schema.Struct({
        task: Schema.String.pipe(
          Schema.filter(
            (value) =>
              value.length > 0 &&
              value.length <= 4_000 &&
              value.trim() === value &&
              !value.includes("\0"),
            { message: () => "must be a bounded task" },
          ),
        ),
      }),
      output: Schema.Struct({
        sessionId: Schema.String,
      }),
      run: ({ caller, input, invocationId, toolkit }) => {
        const sessionId = `worker-${createHash("sha256")
          .update(caller.sessionId)
          .update("\0")
          .update(invocationId)
          .digest("hex")
          .slice(0, 24)}`
        return toolkit.sessions
          .create(
            createWorkerSessionInput({
              adapter,
              id: sessionId,
              task: input.task,
            }),
          )
          .pipe(
            Effect.map((session) => ({
              sessionId: session.id,
            })),
          )
      },
    }),
  ],
  onSessionCreate: createWorkerLaunchResolver(
    provisionWorkspace,
  ) satisfies ContextSessionCreateHandler,
  setup: ({ sessions, setPresentation }) =>
    setPresentation({
      status: { text: "Ready", tone: "positive" },
      text: [
        "Start a worker in a new shallow clone of the configured repository.",
        "Worker workspaces remain on disk so their history can be inspected later.",
      ],
      actions: [
        {
          id: "start-worker",
          label: "Start worker",
          run: () =>
            sessions
              .create(
                createWorkerSessionInput({ adapter, createId }),
              )
              .pipe(Effect.asVoid),
        },
      ],
    }),
})
