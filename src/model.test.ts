import { expect, test } from "bun:test"
import { createTendModel } from "./model"

test("replacing contexts with the same semantic state is a no-op", () => {
  const model = createTendModel()
  const first = model.replaceContexts([{ id: "workers", title: "Workers" }])
  const unchanged = model.replaceContexts([
    { id: "workers", title: "Workers" },
  ])

  expect(unchanged).toBe(first)
  expect(unchanged.revision).toBe(1)
})

test("canvas snapshots deeply freeze context failures", () => {
  const model = createTendModel()
  const snapshot = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    new Map([
      [
        "workers",
        {
          code: "context-discovery-failed" as const,
          message: "The contexts directory could not be read.",
        },
      ],
    ]),
    new Set(["workers"]),
  )

  expect(Object.isFrozen(snapshot.contexts[0]?.issue)).toBe(true)
})

test("canvas snapshots carry only immutable context presentation metadata", () => {
  const model = createTendModel()
  const snapshot = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [],
    new Map([
      [
        "workers",
        {
          revision: 1,
          status: { text: "Ready", tone: "positive" as const },
          text: ["Review incoming pull requests."],
          actions: [{ id: "review-next", label: "Review next" }],
        },
      ],
    ]),
  )

  expect(snapshot.contexts[0]).toEqual({
    id: "workers",
    title: "Workers",
    availability: "active",
    sessions: [],
    presentation: {
      revision: 1,
      status: { text: "Ready", tone: "positive" },
      text: ["Review incoming pull requests."],
      actions: [{ id: "review-next", label: "Review next" }],
    },
  })
  expect(Object.isFrozen(snapshot.contexts[0]?.presentation)).toBe(true)
  expect(Object.isFrozen(snapshot.contexts[0]?.presentation?.status)).toBe(
    true,
  )
  expect(Object.isFrozen(snapshot.contexts[0]?.presentation?.text)).toBe(true)
  expect(Object.isFrozen(snapshot.contexts[0]?.presentation?.actions)).toBe(
    true,
  )
  expect(
    Object.isFrozen(snapshot.contexts[0]?.presentation?.actions[0]),
  ).toBe(true)
})

test("canvas snapshots carry an immutable context board summary and bump on change", () => {
  const model = createTendModel()
  const first = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [],
    undefined,
    undefined,
    new Map([["workers", { revision: 1, attention: true }]]),
  )

  expect(first.contexts[0]).toEqual({
    id: "workers",
    title: "Workers",
    availability: "active",
    sessions: [],
    board: { revision: 1, attention: true },
  })
  expect(Object.isFrozen(first.contexts[0]?.board)).toBe(true)

  const unchanged = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [],
    undefined,
    undefined,
    new Map([["workers", { revision: 1, attention: true }]]),
  )
  expect(unchanged).toBe(first)

  const revised = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [],
    undefined,
    undefined,
    new Map([["workers", { revision: 2, attention: false }]]),
  )
  expect(revised.revision).toBe(first.revision + 1)
  expect(revised.contexts[0]?.board).toEqual({ revision: 2, attention: false })
})

test("canvas snapshots carry generic program activity separately from lifecycle", () => {
  const model = createTendModel()
  const snapshot = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [
      {
        id: "worker-1",
        attachmentId: "zellij-worker-1",
        contextId: "workers",
        archived: false,
        lifecycle: "alive",
        activity: "running",
      },
    ],
  )

  expect(snapshot.contexts[0]?.sessions).toEqual([
    {
      id: "worker-1",
      attachmentId: "zellij-worker-1",
      lifecycle: "alive",
      activity: "running",
    },
  ])
})

test("canvas snapshots carry agent-authored status separately from derived activity", () => {
  const model = createTendModel()
  const snapshot = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [{
      id: "worker-1",
      attachmentId: "zellij-worker-1",
      contextId: "workers",
      archived: false,
      lifecycle: "alive",
      activity: "running",
      agentStatus: "Implementing the typed status tracer",
    }],
  )

  expect(snapshot.contexts[0]?.sessions).toEqual([{
    id: "worker-1",
    attachmentId: "zellij-worker-1",
    lifecycle: "alive",
    activity: "running",
    agentStatus: "Implementing the typed status tracer",
  }])
})

test("canvas snapshots publish display-name changes without replacing stable identity", () => {
  const model = createTendModel()
  const session = {
    id: "worker-1",
    attachmentId: "zellij-worker-1",
    contextId: "workers",
    archived: false,
    lifecycle: "alive" as const,
  }
  const unnamed = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [session],
  )
  const named = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [{ ...session, displayName: "Refine session metadata" }],
  )
  const unchanged = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [{ ...session, displayName: "Refine session metadata" }],
  )

  expect(named.revision).toBe(unnamed.revision + 1)
  expect(named.contexts[0]?.sessions).toEqual([
    {
      id: "worker-1",
      displayName: "Refine session metadata",
      attachmentId: "zellij-worker-1",
      lifecycle: "alive",
    },
  ])
  expect(unchanged).toBe(named)
})

test("canvas snapshots publish bounded artifact summaries without documents", () => {
  const model = createTendModel()
  const session = {
    id: "worker-1",
    attachmentId: "zellij-worker-1",
    contextId: "workers",
    archived: false,
    lifecycle: "alive" as const,
  }
  const first = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [session],
    undefined,
    new Map([
      [
        "worker-1",
        [
          {
            artifactId: "plan",
            title: "Implementation plan",
            lifecycle: "active" as const,
            revision: 1,
            updatedAt: "2026-07-15T12:00:00.000Z",
          },
        ],
      ],
    ]),
  )
  const revised = model.replaceContexts(
    [{ id: "workers", title: "Workers" }],
    undefined,
    undefined,
    [session],
    undefined,
    new Map([
      [
        "worker-1",
        [
          {
            artifactId: "plan",
            title: "Implementation plan",
            lifecycle: "active" as const,
            revision: 2,
            updatedAt: "2026-07-15T12:01:00.000Z",
          },
        ],
      ],
    ]),
  )

  expect(first.contexts[0]?.sessions[0]).toEqual({
    id: "worker-1",
    attachmentId: "zellij-worker-1",
    lifecycle: "alive",
    artifacts: [
      {
        artifactId: "plan",
        title: "Implementation plan",
        lifecycle: "active",
        revision: 1,
        updatedAt: "2026-07-15T12:00:00.000Z",
      },
    ],
  })
  expect(JSON.stringify(first)).not.toContain("document")
  expect(revised.revision).toBe(first.revision + 1)
  expect(revised.contexts[0]?.sessions[0]?.artifacts?.[0]?.revision).toBe(2)
  expect(Object.isFrozen(revised.contexts[0]?.sessions[0]?.artifacts)).toBe(
    true,
  )
})

test("canvas snapshots expose only the UI-safe execution target", () => {
  const model = createTendModel()
  const snapshot = model.replaceContexts([
    {
      id: "workers",
      title: "Workers",
      sessionExecution: {
        kind: "ssh" as const,
        host: "devbox",
        workingDirectory: "/home/brian/monorepo",
        commandPrefix: ["direnv", "exec", "."],
      },
    },
  ])

  expect(snapshot.contexts[0]?.execution).toEqual({
    kind: "ssh",
    host: "devbox",
  })
  expect(Object.isFrozen(snapshot.contexts[0]?.execution)).toBe(true)

  const unchanged = model.replaceContexts([
    {
      id: "workers",
      title: "Workers",
      sessionExecution: {
        kind: "ssh" as const,
        host: "devbox",
        workingDirectory: "/home/brian/monorepo",
        commandPrefix: ["direnv", "exec", "."],
      },
    },
  ])
  expect(unchanged).toBe(snapshot)
})

test("canvas snapshots keep the execution target while a context source is gone", () => {
  const model = createTendModel()
  const session = {
    id: "worker-1",
    attachmentId: "zellij-worker-1",
    contextId: "workers",
    archived: false,
  }
  model.replaceContexts(
    [
      {
        id: "workers",
        title: "Workers",
        sessionExecution: {
          kind: "ssh" as const,
          host: "devbox",
          workingDirectory: "/home/brian/monorepo",
        },
      },
    ],
    undefined,
    undefined,
    [session],
  )
  const withoutDefinition = model.replaceContexts(
    [],
    undefined,
    undefined,
    [session],
  )

  expect(withoutDefinition.contexts[0]?.availability).toBe("unavailable")
  expect(withoutDefinition.contexts[0]?.execution).toEqual({
    kind: "ssh",
    host: "devbox",
  })
})
