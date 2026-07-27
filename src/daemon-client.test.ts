import { expect, test } from "bun:test"
import { Effect, Option } from "effect"
import {
  decodeContextBuilderSessionResponse,
  makeCanvasEventDecoder,
} from "./daemon-client"
import { TEND_BUILD_ID } from "./wire-vocabulary"

const hello = {
  protocolVersion: 1,
  type: "hello",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  buildId: TEND_BUILD_ID,
  sequence: 0,
} as const

const snapshot = (sequence: number, revision: number) => ({
  protocolVersion: 1,
  type: "snapshot",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence,
  snapshot: { revision, contexts: [] },
})

const status = (
  sequence: number,
  value: "starting" | "ready" | "unavailable",
) => ({
  protocolVersion: 1,
  type: "status",
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence,
  status: value,
  ...(value === "unavailable"
    ? {
        issue: {
          code: "daemon-unavailable",
          message: "The Tend daemon is unavailable.",
        },
      }
    : {}),
})

test("the client accepts only the exact safe Context Builder view", async () => {
  const decoded = await Effect.runPromise(
    decodeContextBuilderSessionResponse({
      protocolVersion: 1,
      ok: true,
      result: {
        id: "context-builder",
        name: "Context Builder",
        attachmentId: "tend-builder-1",
      },
    }),
  )

  expect(decoded).toEqual({
    id: "context-builder",
    name: "Context Builder",
    attachmentId: "tend-builder-1",
  })
  expect(Object.isFrozen(decoded)).toBe(true)

  const unsafe = await Effect.runPromise(
    decodeContextBuilderSessionResponse({
      protocolVersion: 1,
      ok: true,
      result: {
        id: "context-builder",
        name: "Context Builder",
        attachmentId: "tend-builder-1",
        contextId: "__tend_context_builder__",
      },
    }).pipe(Effect.either),
  )
  expect(unsafe).toMatchObject({
    _tag: "Left",
    left: {
      code: "protocol-unavailable",
      message: "The Tend protocol is unavailable.",
    },
  })
})

test("the canvas protocol accepts only exact ordered events from one stream identity", async () => {
  const decoder = makeCanvasEventDecoder()

  const decodedHello = await Effect.runPromise(decoder(hello))
  const decodedStatus = await Effect.runPromise(decoder(status(1, "ready")))
  const decodedSnapshot = await Effect.runPromise(decoder(snapshot(2, 0)))

  expect(Option.isNone(decodedHello)).toBe(true)
  expect(Option.isNone(decodedStatus)).toBe(true)
  expect(Option.getOrThrow(decodedSnapshot)).toEqual({
    revision: 0,
    contexts: [],
  })
  expect(Object.isFrozen(Option.getOrThrow(decodedSnapshot))).toBe(true)

  const invalidEvents = [
    { ...hello, extra: true },
    snapshot(1, 0),
    { ...snapshot(3, 1), daemonInstanceId: "daemon-2" },
    { ...snapshot(3, 1), streamId: "stream-2" },
    {
      ...snapshot(3, 1),
      snapshot: {
        revision: 1,
        contexts: [
          {
            id: "workers",
            title: "Workers",
            availability: "unavailable",
            sessions: [],
            issue: {
              code: "context-reload-failed",
              message: "/private/raw/context/build failed",
            },
          },
        ],
      },
    },
    snapshot(4, 1),
  ]
  for (const event of invalidEvents) {
    const fresh = makeCanvasEventDecoder()
    if (event.type === "snapshot" && event.sequence !== 1) {
      await Effect.runPromise(fresh(hello))
      await Effect.runPromise(fresh(status(1, "ready")))
      await Effect.runPromise(fresh(snapshot(2, 0)))
    }
    const result = await Effect.runPromise(
      fresh(event).pipe(Effect.either),
    )
    expect(result).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "SessionOperationError",
        code: "protocol-unavailable",
        message: "The Tend protocol is unavailable.",
      },
    })
  }
})

test("the canvas protocol requires one opaque attachment identity for every session", async () => {
  const event = {
    ...snapshot(2, 1),
    snapshot: {
      revision: 1,
      contexts: [
        {
          id: "workers",
          title: "Workers",
          availability: "active",
          sessions: [
            {
              id: "session-1",
              attachmentId: "opaque-attachment-1",
              lifecycle: "alive",
            },
          ],
        },
      ],
    },
  }
  const decode = makeCanvasEventDecoder()
  await Effect.runPromise(decode(hello))
  await Effect.runPromise(decode(status(1, "ready")))

  const decoded = Option.getOrThrow(
    await Effect.runPromise(decode(event)),
  )

  expect(decoded.contexts[0]?.sessions[0]).toEqual({
    id: "session-1",
    attachmentId: "opaque-attachment-1",
    lifecycle: "alive",
  })
  expect(Object.isFrozen(decoded.contexts[0]?.sessions[0])).toBe(true)

  for (const attachmentId of [
    undefined,
    "",
    " padded ",
    "unsafe/attachment",
    "a".repeat(129),
  ]) {
    const fresh = makeCanvasEventDecoder()
    await Effect.runPromise(fresh(hello))
    await Effect.runPromise(fresh(status(1, "ready")))
    const invalid = {
      ...event,
      snapshot: {
        ...event.snapshot,
        contexts: [
          {
            ...event.snapshot.contexts[0],
            sessions: [
              {
                id: "session-1",
                ...(attachmentId === undefined
                  ? {}
                  : { attachmentId }),
                lifecycle: "alive",
              },
            ],
          },
        ],
      },
    }
    const result = await Effect.runPromise(
      fresh(invalid).pipe(Effect.either),
    )
    expect(result).toMatchObject({
      _tag: "Left",
      left: {
        code: "protocol-unavailable",
        message: "The Tend protocol is unavailable.",
      },
    })
  }
})

test("the canvas protocol exposes immutable action metadata but never handlers", async () => {
  const event = {
    ...snapshot(2, 1),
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
            status: { text: "Ready", tone: "positive" as const },
            text: ["Review incoming pull requests."],
            actions: [{ id: "review-next", label: "Review next" }],
          },
        },
      ],
    },
  }
  const decode = makeCanvasEventDecoder()
  await Effect.runPromise(decode(hello))
  await Effect.runPromise(decode(status(1, "ready")))

  const decoded = Option.getOrThrow(
    await Effect.runPromise(decode(event)),
  )
  const presentation = decoded.contexts[0]?.presentation
  expect(presentation).toEqual(event.snapshot.contexts[0]?.presentation)
  expect(Object.isFrozen(presentation)).toBe(true)
  expect(Object.isFrozen(presentation?.status)).toBe(true)
  expect(Object.isFrozen(presentation?.text)).toBe(true)
  expect(Object.isFrozen(presentation?.actions)).toBe(true)
  expect(Object.isFrozen(presentation?.actions[0])).toBe(true)

  const unsafeEvent = {
    ...event,
    snapshot: {
      ...event.snapshot,
      contexts: [
        {
          ...event.snapshot.contexts[0],
          presentation: {
            ...event.snapshot.contexts[0]!.presentation,
            actions: [
              {
                ...event.snapshot.contexts[0]!.presentation.actions[0],
                run: "private handler source",
              },
            ],
          },
        },
      ],
    },
  }
  const unsafeDecoder = makeCanvasEventDecoder()
  await Effect.runPromise(unsafeDecoder(hello))
  await Effect.runPromise(unsafeDecoder(status(1, "ready")))
  const result = await Effect.runPromise(
    unsafeDecoder(unsafeEvent).pipe(Effect.either),
  )
  expect(result).toMatchObject({
    _tag: "Left",
    left: {
      code: "protocol-unavailable",
      message: "The Tend protocol is unavailable.",
    },
  })
})
