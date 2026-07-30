import { describe, expect, test } from "bun:test"

import {
  createCanvasStreamConsumer,
  type CanvasStreamHandlers,
} from "./canvas-stream"
import { createTauriTendClient, type NativeInvoke } from "./tauri-client"
import {
  CONTEXT_ISSUE_SAFE_MESSAGES,
  DAEMON_STATUS_ISSUE_SAFE_MESSAGES,
  SESSION_ISSUE_SAFE_MESSAGES,
} from "./issue-copy"
import {
  COMPILED_ROOT_COMPONENTS,
  CONTEXT_ISSUE_WIRE_MESSAGES,
  DAEMON_STATUS_ISSUE_WIRE_MESSAGES,
  MAXIMUM_INTAKE_COMPONENTS,
  MAXIMUM_PRESENTATION_COMPONENTS,
  SESSION_ISSUE_WIRE_MESSAGES,
  TEND_BUILD_ID,
} from "../../src/wire-vocabulary"

/* The renderer's two jobs at the boundary: refuse anything the wire did not
   promise, and never show a person the daemon's words. These check the second
   one, and that it comes out the same whichever path the fault arrived by. */

describe("the safe copy covers the wire vocabulary", () => {
  test.each([
    ["a context issue", CONTEXT_ISSUE_WIRE_MESSAGES, CONTEXT_ISSUE_SAFE_MESSAGES],
    ["a session issue", SESSION_ISSUE_WIRE_MESSAGES, SESSION_ISSUE_SAFE_MESSAGES],
    [
      "a daemon status issue",
      DAEMON_STATUS_ISSUE_WIRE_MESSAGES,
      DAEMON_STATUS_ISSUE_SAFE_MESSAGES,
    ],
  ])("%s has a sentence for every code", (_name, wire, safe) => {
    expect(Object.keys(safe).sort()).toEqual(Object.keys(wire).sort())
  })

  // If a safe sentence ever equals its wire sentence, the translation has
  // quietly stopped happening and daemon text is reaching the screen.
  test.each([
    ["a context issue", CONTEXT_ISSUE_WIRE_MESSAGES, CONTEXT_ISSUE_SAFE_MESSAGES],
    ["a session issue", SESSION_ISSUE_WIRE_MESSAGES, SESSION_ISSUE_SAFE_MESSAGES],
    [
      "a daemon status issue",
      DAEMON_STATUS_ISSUE_WIRE_MESSAGES,
      DAEMON_STATUS_ISSUE_SAFE_MESSAGES,
    ],
  ])("%s never reads back the wire's words", (_name, wire, safe) => {
    for (const [code, wireMessage] of Object.entries(wire)) {
      expect(safe[code as keyof typeof safe]).not.toBe(wireMessage)
    }
  })
})

const encoder = new TextEncoder()

const feed = (events: readonly unknown[]) => {
  const received: {
    snapshots: unknown[]
    unavailable: unknown[]
    protocolFailures: number
    buildSkews: string[]
  } = { snapshots: [], unavailable: [], protocolFailures: 0, buildSkews: [] }
  const handlers: CanvasStreamHandlers = {
    onSnapshot: (snapshot) => received.snapshots.push(snapshot),
    onUnavailable: (issue) => received.unavailable.push(issue),
    onProtocolFailure: () => {
      received.protocolFailures += 1
    },
    onBuildSkew: (buildId) => received.buildSkews.push(buildId),
    onClosed: () => undefined,
  }
  const consumer = createCanvasStreamConsumer(handlers)
  consumer.receive({
    kind: "chunk",
    bytes: Array.from(
      encoder.encode(
        events.map((event) => JSON.stringify(event)).join("\n") + "\n",
      ),
    ),
  })
  return received
}

const hello = {
  protocolVersion: 1,
  type: "hello",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  buildId: TEND_BUILD_ID,
  sequence: 0,
}

const ready = {
  protocolVersion: 1,
  type: "status",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence: 1,
  status: "ready",
}

const snapshotWith = (session: unknown, sequence = 2) => ({
  protocolVersion: 1,
  type: "snapshot",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence,
  snapshot: {
    revision: 1,
    contexts: [
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [session],
      },
    ],
  },
})

const sessionViewClient = (issue: { code: string; message: string }) => {
  const invoke: NativeInvoke = async () => ({
    status: 200,
    contentType: "application/json; charset=utf-8",
    body: Array.from(
      encoder.encode(
        JSON.stringify({
          protocolVersion: 1,
          ok: true,
          result: {
            id: "fix-login",
            attachmentId: "attachment-fix-login",
            contextId: "workers",
            archived: true,
            issue,
          },
        }),
      ),
    ),
  })
  return createTauriTendClient(invoke)
}

/* The regression this suite exists for. A session's issue reaches the renderer
   two ways — inline on the canvas snapshot, and on the session view a mutation
   answers with — and for a while those two paths translated the same code into
   different sentences, because each kept its own table under the same name. The
   fault is one fault; it has to read the same either way. */
describe("both paths report a session issue the same way", () => {
  test.each(Object.entries(SESSION_ISSUE_WIRE_MESSAGES))(
    "%s",
    async (code, wireMessage) => {
      const viaSnapshot = feed([
        hello,
        ready,
        snapshotWith({
          id: "fix-login",
          attachmentId: "attachment-fix-login",
          issue: { code, message: wireMessage },
        }),
      ])
      const snapshot = viaSnapshot.snapshots[0] as {
        contexts: readonly {
          sessions: readonly { issue?: { code: string; message: string } }[]
        }[]
      }
      const fromSnapshot = snapshot.contexts[0]?.sessions[0]?.issue

      const view = await sessionViewClient({
        code,
        message: wireMessage,
      }).archiveSession("fix-login")

      expect(fromSnapshot).toEqual({
        code,
        message: SESSION_ISSUE_SAFE_MESSAGES[
          code as keyof typeof SESSION_ISSUE_SAFE_MESSAGES
        ],
      })
      expect(view.issue as unknown).toEqual(fromSnapshot)
    },
  )
})

/* The daemon caps what a context authored; what arrives is those components
   inside the compiler's root stack. These pin the arithmetic behaviorally, so
   raising the cap in the vocabulary is enough and nothing has to be remembered
   here. */
const documentOf = (components: number) => ({
  version: 1,
  rootComponentId: "root",
  components: [
    {
      id: "root",
      type: "stack",
      children: Array.from({ length: components - 1 }, (_, at) => `c${at}`),
    },
    ...Array.from({ length: components - 1 }, (_, at) => ({
      id: `c${at}`,
      type: "checkbox",
      properties: { label: `block ${at}`, binding: `b${at}` },
    })),
  ],
  data: {},
})

const presentationSnapshot = (components: number) => ({
  protocolVersion: 1,
  type: "snapshot",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence: 2,
  snapshot: {
    revision: 1,
    contexts: [
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [],
        presentation: {
          revision: 1,
          text: [],
          actions: [],
          document: documentOf(components),
        },
      },
    ],
  },
})

const intakeSnapshot = (components: number) => ({
  protocolVersion: 1,
  type: "snapshot",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence: 2,
  snapshot: {
    revision: 1,
    contexts: [
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [],
        intake: { revision: 1, document: documentOf(components) },
      },
    ],
  },
})

describe("the arriving document cap is the authored cap plus the root stack", () => {
  const presentationLimit =
    MAXIMUM_PRESENTATION_COMPONENTS + COMPILED_ROOT_COMPONENTS
  const intakeLimit = MAXIMUM_INTAKE_COMPONENTS + COMPILED_ROOT_COMPONENTS

  test("a presentation at the limit is accepted", () => {
    const received = feed([hello, ready, presentationSnapshot(presentationLimit)])
    expect(received.protocolFailures).toBe(0)
    expect(received.snapshots).toHaveLength(1)
  })

  test("a presentation one component over is refused", () => {
    const received = feed([
      hello,
      ready,
      presentationSnapshot(presentationLimit + 1),
    ])
    expect(received.protocolFailures).toBe(1)
    expect(received.snapshots).toEqual([])
  })

  test("an intake at the limit is accepted", () => {
    const received = feed([hello, ready, intakeSnapshot(intakeLimit)])
    expect(received.protocolFailures).toBe(0)
    expect(received.snapshots).toHaveLength(1)
  })

  test("an intake one component over is refused", () => {
    const received = feed([hello, ready, intakeSnapshot(intakeLimit + 1)])
    expect(received.protocolFailures).toBe(1)
    expect(received.snapshots).toEqual([])
  })
})


/* The context issue's `detail` is the one sentence written in a context file
   that reaches the canvas. These pin the three things that make that safe: the
   renderer still speaks its own copy, the detail arrives only when it is
   something the daemon would have sent, and a malformed one is a protocol
   violation rather than a field to quietly drop. */
const snapshotWithContextIssue = (issue: unknown) => ({
  protocolVersion: 1,
  type: "snapshot",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence: 2,
  snapshot: {
    revision: 1,
    contexts: [
      {
        id: "workers",
        title: "Workers",
        availability: "active",
        sessions: [],
        issue,
      },
    ],
  },
})

test("a context issue detail rides beside the renderer's own sentence", () => {
  const received = feed([
    hello,
    ready,
    snapshotWithContextIssue({
      code: "context-reload-failed",
      message: CONTEXT_ISSUE_WIRE_MESSAGES["context-reload-failed"],
      detail: "commands[0].id is missing",
    }),
  ])

  expect(received.protocolFailures).toBe(0)
  const [snapshot] = received.snapshots as ReadonlyArray<{
    contexts: ReadonlyArray<{ issue?: { message: string; detail?: string } }>
  }>
  const issue = snapshot?.contexts[0]?.issue
  // The copy is still the renderer's, keyed by code — never the daemon's words.
  expect(issue?.message).toBe(
    CONTEXT_ISSUE_SAFE_MESSAGES["context-reload-failed"],
  )
  expect(issue?.message).not.toBe(
    CONTEXT_ISSUE_WIRE_MESSAGES["context-reload-failed"],
  )
  // And the author's sentence arrives intact beside it.
  expect(issue?.detail).toBe("commands[0].id is missing")
})

test("a context issue without a detail is unchanged", () => {
  const received = feed([
    hello,
    ready,
    snapshotWithContextIssue({
      code: "context-reload-failed",
      message: CONTEXT_ISSUE_WIRE_MESSAGES["context-reload-failed"],
    }),
  ])

  expect(received.protocolFailures).toBe(0)
  const [snapshot] = received.snapshots as ReadonlyArray<{
    contexts: ReadonlyArray<{ issue?: { detail?: string } }>
  }>
  expect(snapshot?.contexts[0]?.issue).not.toHaveProperty("detail")
})

test("a detail the daemon would never have sent fails the stream", () => {
  for (const detail of [
    "",
    " padded ",
    "x".repeat(241),
    "two\nlines",
    "escape\u001b[31m",
    42,
  ]) {
    const received = feed([
      hello,
      ready,
      snapshotWithContextIssue({
        code: "context-reload-failed",
        message: CONTEXT_ISSUE_WIRE_MESSAGES["context-reload-failed"],
        detail,
      }),
    ])

    // Not "drop the detail and carry on": the daemon bounds this before it
    // sends, so a detail that fails here did not come from our daemon.
    expect(received.protocolFailures).toBe(1)
    expect(received.snapshots).toHaveLength(0)
  }
})
