import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"

import {
  makeJsonArtifactStore,
  makeJsonSessionRegistryStore,
  serveTendApi,
  startTendRuntime,
} from "./index"
import { makeAgentCapabilityManager } from "./agent-bridge"
import {
  createTendPiExtension,
  type PiExtensionApi,
  type PiToolDefinition,
} from "../examples/profiles/pi-personal-subscription/pi-extension"
import { createDefaultTendWireClient } from "../examples/profiles/pi-personal-subscription/wire-client"

/* The shared-canvas loop over the live path: the same round trip
   `canvas-board.test.ts` proves against the runtime, run again through a real
   daemon-host HTTP server on a real Unix socket. The agent's side is the pi
   profile's own `board_update`/`board_look` speaking to the real wire client
   over the real capability file; the user's side is the marks route as the UI
   calls it. Only zellij and the model are fakes. */

// The harness pi gives an extension, minus everything the board tools never
// reach: a place to put tools and a place to put handlers.
const capturePiTools = (tools: PiToolDefinition[]): PiExtensionApi => ({
  registerTool: (tool) => {
    tools.push(tool)
  },
  getAllTools: () => tools.map((tool) => ({ name: tool.name })),
  on: () => {},
})

const toolNamed = (tools: readonly PiToolDefinition[], name: string) => {
  const tool = tools.find((candidate) => candidate.name === name)
  if (tool === undefined) throw new Error(`no ${name} tool was registered`)
  return tool
}

test("the shared canvas over the live socket: the pi extension draws, the marks route hands back, board_look sees it", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-canvas-live-"))
  const contextsDirectory = join(root, "contexts")
  const socketPath = join(root, "tend.sock")
  const sentInputs: Array<readonly [string, string]> = []
  const liveAttachments = new Set<string>()
  let capabilityFilePath: string | undefined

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
    const agentCapabilities = makeAgentCapabilityManager({
      directoryPath: join(root, "agent-capabilities"),
      socketPath,
    })

    const outcome = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const runtime = yield* startTendRuntime({
            stateRoot: join(root, "state-root"),
            contextsDirectory,
            artifacts: {
              store: makeJsonArtifactStore(join(root, "artifacts.json")),
            },
            sessions: {
              agentCapabilities,
              generateId: () => "live-zellij",
              store: makeJsonSessionRegistryStore(join(root, "sessions.json")),
              transport: {
                close: (attachmentId) =>
                  Effect.sync(() => {
                    liveAttachments.delete(attachmentId)
                  }),
                create: (launch) =>
                  Effect.sync(() => {
                    liveAttachments.add(launch.zellijSessionId)
                    capabilityFilePath =
                      launch.env?.TEND_AGENT_CAPABILITY_FILE
                  }),
                list: Effect.sync(() => new Set(liveAttachments)),
                sendInput: (transportSessionId, input) =>
                  Effect.sync(() => {
                    sentInputs.push([transportSessionId, input])
                  }),
              },
            },
          })
          yield* runtime.toolkit.sessions.create({
            id: "sketcher",
            contextId: "workers",
            launch: { executable: "pi", args: [] },
          })
          yield* serveTendApi({
            agentCapabilities,
            daemonInstanceId: "daemon-canvas-live",
            runtime,
            socketPath,
          })

          // The agent's side, end to end: the real extension's tools, holding
          // the real wire client, reading the capability file the daemon wrote
          // for this session and speaking HTTP over the socket.
          const tools: PiToolDefinition[] = []
          const agentClient = createDefaultTendWireClient({
            TEND_AGENT_CAPABILITY_FILE: capabilityFilePath!,
          })
          // The board is opt-in, and the default runtime would answer from
          // whatever settings file the machine running this happens to have —
          // so this loop says out loud that the board is on.
          createTendPiExtension(agentClient, {
            board: { enabled: () => true },
          })(capturePiTools(tools))
          const boardUpdate = toolNamed(tools, "board_update")
          const boardLook = toolNamed(tools, "board_look")

          const drawn = yield* Effect.promise(() =>
            boardUpdate.execute(
              "call-draw",
              {
                label: "sketching together",
                add: [
                  { kind: "text", x: 40, y: 28, text: "rev 1", size: 20, mono: true },
                  { kind: "rect", x: 60, y: 90, w: 180, h: 90, author: "agent" },
                ],
              },
              undefined,
            ),
          )

          // The user's side, as the UI calls it: no capability, just the socket.
          const postMarks = (body: unknown) =>
            Effect.promise(() =>
              fetch("http://localhost/v1/sessions/sketcher/artifacts/marks", {
                unix: socketPath,
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify(body),
              }).then(async (response) => ({
                body: (await response.json()) as unknown,
                status: response.status,
              })),
            )
          const marksRequest = {
            artifactId: "board",
            artifactRevision: 1,
            componentId: "surface",
            actionId: "canvas.hand-back",
            // The stroke claims to be the agent's — the rail must not believe
            // it — and the erasure takes the agent's rect off the canvas.
            add: [
              {
                kind: "stroke",
                points: [
                  [10, 10],
                  [50, 60],
                ],
                color: "#b3372f",
                author: "agent",
              },
            ],
            removeIndexes: [1],
          }
          const handBack = yield* postMarks(marksRequest)
          // The same request again: the revision it names is spent.
          const stale = yield* postMarks(marksRequest)

          // What the agent sees on its next look, over the same wire.
          const looked = yield* Effect.promise(() =>
            boardLook.execute("call-look", { full: true }, undefined),
          )
          const inspected = yield* Effect.promise(() =>
            agentClient.inspectArtifacts(),
          )
          return { drawn, handBack, inspected, looked, stale }
        }),
      ),
    )

    // The draw landed as revision 1 through POST /v1/agent/artifacts.
    expect(outcome.drawn.details).toEqual({
      ok: true,
      revision: 1,
      totalElements: 2,
    })

    // The hand-back landed as revision 2 and reached the session.
    expect(outcome.handBack.status).toBe(200)
    expect(outcome.handBack.body).toEqual({
      protocolVersion: 1,
      ok: true,
      result: { revision: 2, delivered: true },
    })

    // The stale replay is refused over the wire with the code the agent-side
    // client knows how to read, and the document is untouched by it.
    expect(outcome.stale.status).toBe(409)
    expect(outcome.stale.body).toEqual({
      protocolVersion: 1,
      ok: false,
      error: {
        code: "artifact-revision-conflict",
        message: "The Tend artifact revision has changed.",
      },
    })

    // The notice reached the faked zellij as bounded input: counts, not marks.
    const notice = sentInputs.find(([, input]) =>
      input.startsWith("[Tend artifact interaction] "),
    )
    expect(notice).toBeDefined()
    expect(notice![0]).toBe("tend-live-zellij")
    expect(
      JSON.parse(notice![1].slice("[Tend artifact interaction] ".length)),
    ).toEqual({
      artifactId: "board",
      artifactRevision: 2,
      componentId: "surface",
      actionId: "canvas.hand-back",
      data: { added: 1, removed: 1 },
    })

    // The document the agent reads back over GET /v1/agent/artifacts: the
    // erased rect is gone, the mono text kept its agent authorship, and the
    // stroke wears "user" however it was signed.
    const mergedElements = [
      { kind: "text", x: 40, y: 28, text: "rev 1", size: 20, mono: true, author: "agent" },
      {
        kind: "stroke",
        points: [
          [10, 10],
          [50, 60],
        ],
        color: "#b3372f",
        author: "user",
      },
    ]
    const board = (outcome.inspected as readonly {
      readonly artifactId: string
      readonly revision: number
      readonly lifecycle: string
      readonly document: {
        readonly components: readonly {
          readonly id: string
          readonly type: string
          readonly properties?: Record<string, unknown>
        }[]
      }
    }[]).find((artifact) => artifact.artifactId === "board")
    expect(board?.revision).toBe(2)
    expect(board?.lifecycle).toBe("active")
    const canvas = board?.document.components.find(
      (component) => component.type === "canvas",
    )
    expect(canvas?.id).toBe("surface")
    expect(canvas?.properties?.actionId).toBe("canvas.hand-back")
    expect(canvas?.properties?.elements).toEqual(mergedElements)

    // board_look reports the delta against what the agent's own draw left
    // behind: the user's stroke arrived, the agent's rect is gone.
    expect(outcome.looked.details).toEqual({
      ok: true,
      revision: 2,
      width: 800,
      height: 500,
      label: "sketching together",
      totalElements: 2,
      addedSinceYourLastLook: [{ index: 1, element: mergedElements[1] }],
      removedSinceYourLastLook: [
        { kind: "rect", x: 60, y: 90, w: 180, h: 90, author: "agent" },
      ],
      allElements: mergedElements.map((element, index) => ({ index, element })),
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
