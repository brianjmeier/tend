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
  // The region's surface is this context's own composition: a handwritten line
  // saying what a worker is — drawn, because that is where anything a reader
  // reads lives now — and the typed button beside it. Tend renders both in its
  // own voice; the copy, the pairing and the placement are the context's.
  setup: ({ sessions, setPresentation }) =>
    setPresentation({
      status: { text: "Ready", tone: "positive" },
      components: [
        {
          type: "row",
          children: [
            {
              type: "canvas",
              properties: {
                elements: [
                  {
                    kind: "text",
                    x: 12,
                    y: 28,
                    text: "spin one up — each gets its own workspace",
                    size: 14,
                    color: "#1a1a1a",
                    author: "agent",
                  },
                ],
                width: 420,
                height: 100,
              },
            },
            {
              type: "button",
              properties: {
                label: "Start worker",
                actionId: "start-worker",
              },
            },
          ],
        },
      ],
      actions: [
        {
          id: "start-worker",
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
