import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import type {
  ContextPresentation,
  ContextToolkit,
  CreateSessionInput,
  SessionApi,
} from "../../../src/index"
import { createSimulatedLinearAssignmentFeed } from "./assignment-feed"
import {
  createPlannerContextDefinition,
  createPlannerPoller,
  plannerSessionId,
} from "./planner"

const launch = (assignment: { id: string }) => ({
  executable: "/usr/bin/env",
  args: ["bash", "-l", "--", assignment.id],
})

test("one poll plans each assigned ticket once and publishes the tracker's own grouping", async () => {
  const creates: CreateSessionInput[] = []
  const published: unknown[] = []
  let inventory: {
    id: string
    attachmentId: string
    contextId: string
    archived: boolean
  }[] = []
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: (input) =>
      Effect.sync(() => {
        creates.push(input)
        const created = {
          id: input.id!,
          attachmentId: `attachment-${input.id}`,
          contextId: input.contextId,
          archived: false,
        }
        inventory = [...inventory, created]
        return created
      }),
    inspect: () => Effect.succeed({ revision: 1, sessions: inventory }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    sendInput: () => Effect.dieMessage("sendInput is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }
  const feed = {
    read: () =>
      Effect.succeed([
        { id: "MICH-42", title: "Wheel picker snaps", project: "Registro" },
        { id: "TEND-7", title: "Region wears the view", project: "Tend" },
        { id: "MICH-50", title: "Emotion slices press", project: "Registro" },
      ]),
  }
  const poller = createPlannerPoller({
    feed,
    launch,
    onData: (data) =>
      Effect.sync(() => {
        published.push(data)
      }),
  })

  await Effect.runPromise(poller.poll(sessions))
  await Effect.runPromise(poller.poll(sessions))

  // One session per ticket, named for it, identity derived from it — the
  // second poll found all three in the inventory and created nothing.
  expect(creates).toEqual([
    {
      id: plannerSessionId("MICH-42"),
      contextId: "planner",
      displayName: "plan MICH-42",
      launch: { executable: "/usr/bin/env", args: ["bash", "-l", "--", "MICH-42"] },
    },
    {
      id: plannerSessionId("TEND-7"),
      contextId: "planner",
      displayName: "plan TEND-7",
      launch: { executable: "/usr/bin/env", args: ["bash", "-l", "--", "TEND-7"] },
    },
    {
      id: plannerSessionId("MICH-50"),
      contextId: "planner",
      displayName: "plan MICH-50",
      launch: { executable: "/usr/bin/env", args: ["bash", "-l", "--", "MICH-50"] },
    },
  ])
  // Projects keep the feed's first-appearance order — the tracker's own —
  // and every ticket names the session that plans it.
  const expected = {
    projects: [{ name: "Registro" }, { name: "Tend" }],
    tickets: [
      {
        sessionId: plannerSessionId("MICH-42"),
        ticket: "MICH-42",
        title: "Wheel picker snaps",
        project: "Registro",
      },
      {
        sessionId: plannerSessionId("TEND-7"),
        ticket: "TEND-7",
        title: "Region wears the view",
        project: "Tend",
      },
      {
        sessionId: plannerSessionId("MICH-50"),
        ticket: "MICH-50",
        title: "Emotion slices press",
        project: "Registro",
      },
    ],
  }
  expect(published).toEqual([expected, expected])
})

test("an archived planning session stays archived and drops out of the published grouping", async () => {
  const creates: CreateSessionInput[] = []
  const published: unknown[] = []
  const sessions: SessionApi = {
    archive: () => Effect.dieMessage("archive is unused in this test"),
    create: (input) =>
      Effect.sync(() => {
        creates.push(input)
        return {
          id: input.id!,
          attachmentId: "unused",
          contextId: input.contextId,
          archived: false,
        }
      }),
    inspect: () =>
      Effect.succeed({
        revision: 1,
        sessions: [
          {
            id: plannerSessionId("MICH-42"),
            attachmentId: "attachment-done",
            contextId: "planner",
            archived: true,
          },
        ],
      }),
    restore: () => Effect.dieMessage("restore is unused in this test"),
    revive: () => Effect.dieMessage("revive is unused in this test"),
    sendInput: () => Effect.dieMessage("sendInput is unused in this test"),
    setDisplayName: () => Effect.dieMessage("setDisplayName is unused in this test"),
    transfer: () => Effect.dieMessage("transfer is unused in this test"),
  }
  const feed = {
    read: () =>
      Effect.succeed([
        { id: "MICH-42", title: "Wheel picker snaps", project: "Registro" },
      ]),
  }

  await Effect.runPromise(
    createPlannerPoller({
      feed,
      launch,
      onData: (data) =>
        Effect.sync(() => {
          published.push(data)
        }),
    }).poll(sessions),
  )

  // Archiving is how a human says "done" — the poller must not undo it, and
  // the view must not keep a row for a card that is gone.
  expect(creates).toEqual([])
  expect(published).toEqual([{ projects: [], tickets: [] }])
})

test("a feed file that does not exist yet reads as no assignments", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-planner-feed-"))
  try {
    const feed = createSimulatedLinearAssignmentFeed({
      path: join(root, "planner", "assignments.json"),
    })
    expect(await Effect.runPromise(feed.read())).toEqual([])

    await mkdir(join(root, "planner"), { recursive: true })
    await writeFile(
      join(root, "planner", "assignments.json"),
      JSON.stringify({
        version: 1,
        assignments: [
          { id: "MICH-42", title: "Wheel picker snaps", project: "Registro" },
        ],
      }),
    )
    expect(await Effect.runPromise(feed.read())).toEqual([
      { id: "MICH-42", title: "Wheel picker snaps", project: "Registro" },
    ])

    await writeFile(join(root, "planner", "assignments.json"), "not json")
    await expect(Effect.runPromise(feed.read())).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the definition schedules polling and says out loud that the feed is simulated", async () => {
  const presentations: ContextPresentation[] = []
  let watcherLabel: string | undefined
  const definition = createPlannerContextDefinition({
    feed: { read: () => Effect.succeed([]) },
    launch,
    pollInterval: "1 hour",
  })
  const toolkit: ContextToolkit = {
    sessions: {
      archive: () => Effect.dieMessage("archive is unused during setup"),
      create: () => Effect.dieMessage("create is unused during setup"),
      inspect: () => Effect.succeed({ revision: 0, sessions: [] }),
      restore: () => Effect.dieMessage("restore is unused during setup"),
      revive: () => Effect.dieMessage("revive is unused during setup"),
      sendInput: () => Effect.dieMessage("sendInput is unused during setup"),
      setDisplayName: () => Effect.dieMessage("setDisplayName is unused during setup"),
      transfer: () => Effect.dieMessage("transfer is unused during setup"),
    },
    companion: () => ({
      consult: () => Effect.dieMessage("companion is unused during setup"),
      dispatch: () => Effect.dieMessage("companion is unused during setup"),
    }),
    run: (_effect, options) =>
      Effect.sync(() => {
        watcherLabel = options?.label
      }),
    setPresentation: (presentation) =>
      Effect.sync(() => {
        presentations.push(presentation)
      }),
    setBoard: () => Effect.dieMessage("setBoard is unused during setup"),
    setIntake: () => Effect.dieMessage("setIntake is unused during setup"),
  }

  await Effect.runPromise(Effect.scoped(definition.setup!(toolkit)))

  expect(definition.id).toBe("planner")
  expect(definition.title).toBe("Planner")
  expect(watcherLabel).toBe("poll assignments")
  expect(presentations).toEqual([
    {
      status: {
        text: "Watching assignments (simulated Linear)",
        tone: "neutral",
      },
    },
  ])
})
