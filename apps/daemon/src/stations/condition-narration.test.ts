import { testClock } from "../../../../packages/protocol/src/test-clock"
import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { expect, test } from "bun:test"
import { mkdtemp as createTemporaryDirectory } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { narrateCondition } from "./condition-narration"
import type { StationRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { stateDocumentOf } from "../test-support/documents"

const station = (conditions: StationRecord["conditions"]): Omit<StationRecord, "sessions"> => ({
  id: "c",
  title: "c",
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions,
})

test("condition order is decided inside the writer: clear then same failure leaves the failure standing", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-narration-"))
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: [
      { ...station([{ kind: "adapter-failing", detail: "same failure" }]), sessions: [] },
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

  expect(writer.current().stations[0].conditions).toEqual([
    { kind: "adapter-failing", detail: "same failure" },
  ])
  await writer.close()
})

test("a true narration no-op does not advance the board revision", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-narration-"))
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: [
      { ...station([{ kind: "adapter-failing", detail: "same failure" }]), sessions: [] },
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

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})
