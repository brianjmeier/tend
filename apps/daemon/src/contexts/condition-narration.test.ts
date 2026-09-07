import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { narrateCondition } from "./condition-narration"
import type { ContextRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"

const context = (conditions: ContextRecord["conditions"]): ContextRecord => ({
  id: "c",
  title: "c",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions,
  sessions: [],
})

test("condition order is decided inside the writer: clear then same failure leaves the failure standing", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-narration-"))
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    contexts: [
      context([{ kind: "adapter-failing", detail: "same failure" }]),
    ],
  }))

  const clearing = narrateCondition(writer, "c", "adapter-failing", null)
  const restating = narrateCondition(
    writer,
    "c",
    "adapter-failing",
    "same failure",
  )
  await Promise.all([clearing, restating])

  expect(writer.current().contexts[0].conditions).toEqual([
    { kind: "adapter-failing", detail: "same failure" },
  ])
  await writer.close()
})

test("a true narration no-op does not advance the board revision", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-narration-"))
  const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    contexts: [
      context([{ kind: "adapter-failing", detail: "same failure" }]),
    ],
  }))
  const revision = writer.current().revision

  await narrateCondition(writer, "c", "adapter-failing", "same failure")

  expect(writer.current().revision).toBe(revision)
  await writer.close()
})

let runtime: ReturnType<typeof createDaemonRuntime>
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
