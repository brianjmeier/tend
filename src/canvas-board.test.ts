import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"

import {
  makeJsonArtifactStore,
  makeJsonSessionRegistryStore,
  startTendRuntime,
} from "./index"
import { compileBoardDocument } from "./board"
import type { ArtifactJsonValue } from "./artifact"

/* The successor board's whole loop, through the real runtime: the agent draws
   a canvas board, the user hands marks back over the marks rail, the document
   absorbs them (author stamped, erasure honored), and the session is told with
   counts only — the same path the daemon serves the UI over its socket, minus
   the HTTP framing. */

test("the canvas board round trip: agent draws, user hands marks back, the agent is told", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-canvas-board-"))
  const contextsDirectory = join(root, "contexts")
  const sentInputs: Array<readonly [string, string]> = []
  const liveAttachments = new Set<string>()
  try {
    await mkdir(contextsDirectory)
    await mkdir(join(contextsDirectory, "workers"))
    await writeFile(
      join(contextsDirectory, "workers", "tend.context.ts"),
      [
        `import { defineContext } from "tend"`,
        `export default defineContext({ id: "workers", title: "Workers" })`,
      ].join("\n"),
    )
    const outcome = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const active = yield* startTendRuntime({
            stateRoot: join(root, "state-root"),
            contextsDirectory,
            artifacts: {
              store: makeJsonArtifactStore(join(root, "artifacts.json")),
            },
            sessions: {
              generateId: () => "unused",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                close: (attachmentId) =>
                  Effect.sync(() => {
                    liveAttachments.delete(attachmentId)
                  }),
                create: ({ zellijSessionId }) =>
                  Effect.sync(() => {
                    liveAttachments.add(zellijSessionId)
                  }),
                list: Effect.sync(() => new Set(liveAttachments)),
                sendInput: (transportSessionId, input) =>
                  Effect.sync(() => {
                    sentInputs.push([transportSessionId, input])
                  }),
              },
            },
          })
          yield* active.toolkit.sessions.create({
            id: "sketcher",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          // The agent's side: the reserved board is one canvas — the document
          // the pi profile's board_update builds, compiled here through the
          // daemon's own compiler to prove the two speak the same shape.
          const boardDocument = compileBoardDocument([
            {
              type: "canvas",
              properties: {
                actionId: "canvas.hand-back",
                label: "sketching together",
                elements: [
                  { kind: "rect", x: 60, y: 90, w: 180, h: 90, author: "agent" },
                  { kind: "text", x: 40, y: 28, text: "your move", size: 20, author: "agent" },
                ],
              },
            },
          ])
          yield* active.manageAgentArtifact({
            callerSessionId: "sketcher",
            action: "create",
            artifactId: "board",
            title: "Board",
            document: boardDocument,
          })
          // The user's side: erase the rect, add a stroke and a note. The
          // second element claims to be the agent's — the rail must not
          // believe it.
          const result = yield* active.applyArtifactCanvasMarks("sketcher", {
            artifactId: "board",
            artifactRevision: 1,
            componentId: "c0",
            actionId: "canvas.hand-back",
            add: [
              { kind: "stroke", points: [[10, 10], [50, 60]], color: "#b3372f" },
              { kind: "text", x: 5, y: 5, text: "here", author: "agent" },
            ],
            removeIndexes: [0],
          })
          const artifacts = yield* active.inspectArtifacts("sketcher")
          const wrongAction = yield* active
            .applyArtifactCanvasMarks("sketcher", {
              artifactId: "board",
              artifactRevision: result.revision,
              componentId: "c0",
              actionId: "not-the-declared-action",
              add: [],
              removeIndexes: [],
            })
            .pipe(Effect.either)
          const staleRevision = yield* active
            .applyArtifactCanvasMarks("sketcher", {
              artifactId: "board",
              artifactRevision: 1,
              componentId: "c0",
              actionId: "canvas.hand-back",
              add: [],
              removeIndexes: [],
            })
            .pipe(Effect.either)
          const badElement = yield* active
            .applyArtifactCanvasMarks("sketcher", {
              artifactId: "board",
              artifactRevision: result.revision,
              componentId: "c0",
              actionId: "canvas.hand-back",
              add: [{ kind: "scribble", points: [[1, 1], [2, 2]] }],
              removeIndexes: [],
            })
            .pipe(Effect.either)
          return { artifacts, badElement, result, staleRevision, wrongAction }
        }),
      ),
    )

    expect(outcome.result).toEqual({ revision: 2, delivered: true })

    // The notice reaches the session as bounded input: counts, not marks.
    const notice = sentInputs.find(([, input]) =>
      input.startsWith("[Tend artifact interaction] "),
    )
    expect(notice).toBeDefined()
    expect(
      JSON.parse(notice![1].slice("[Tend artifact interaction] ".length)),
    ).toEqual({
      artifactId: "board",
      artifactRevision: 2,
      componentId: "c0",
      actionId: "canvas.hand-back",
      data: { added: 2, removed: 1 },
    })

    // The document absorbed the marks: the erased rect is gone, and BOTH new
    // elements wear author "user" — including the one that claimed otherwise.
    const board = outcome.artifacts.find(
      (artifact) => artifact.artifactId === "board",
    )
    const canvas = board?.document.components.find(
      (component) => component.type === "canvas",
    )
    expect(canvas?.properties?.elements as readonly ArtifactJsonValue[]).toEqual([
      { kind: "text", x: 40, y: 28, text: "your move", size: 20, author: "agent" },
      { kind: "stroke", points: [[10, 10], [50, 60]], color: "#b3372f", author: "user" },
      { kind: "text", x: 5, y: 5, text: "here", author: "user" },
    ])

    // The rail refuses what the guard rails exist for.
    expect(outcome.wrongAction._tag).toBe("Left")
    expect(outcome.staleRevision._tag).toBe("Left")
    expect(outcome.badElement._tag).toBe("Left")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
