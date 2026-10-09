import { expect, test } from "bun:test"
import { lstat, readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { emptyStateDocument, type StateDocument } from "./state-document"
import {
  openStateDocumentFile,
  saveStateDocumentFile,
  STATE_DOCUMENT_FILENAME,
  stateDocumentBeforeSlotPath,
  stateDocumentGenerationPath,
  type StateDocumentLog,
} from "./state-document-store"
import { encodeStateDocumentFile } from "./state-document-version"
import { sessionFilesIn } from "./session-files"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const quietLog: StateDocumentLog = { info: () => {}, warn: () => {}, error: () => {} }

const writtenBy = async (directory: string, build: string, revision: number): Promise<string> => {
  const contents = encodeStateDocumentFile({ ...emptyStateDocument(), revision }, build)
  await writeFile(stateDocumentGenerationPath(directory, 0), contents, { mode: 0o600 })
  return contents
}

const open = (directory: string, buildId: string) =>
  openStateDocumentFile({
    stateDirectory: directory,
    buildId,
    now: testClock({ startsAt: 1_000_000_000_000 }).now,
    log: quietLog,
    emptyDocument: emptyStateDocument,
    files: sessionFilesIn(directory, quietLog),
  })

const save = (directory: string, document: StateDocument, buildId: string) =>
  saveStateDocumentFile({ stateDirectory: directory, document, buildId, log: quietLog })

const slots = async (directory: string): Promise<string[]> =>
  (await readdir(directory)).filter((name) => name.startsWith(`${STATE_DOCUMENT_FILENAME}.before-`)).sort()

test("opening a document another build wrote keeps its bytes as the before slot, under its own inode", async () => {
  const directory = await temporary.create("tend-store-before-")
  const contents = await writtenBy(directory, "0.0.1-alpha.88", 7)

  await open(directory, "0.0.1-alpha.89")

  const slot = stateDocumentBeforeSlotPath(directory, "0.0.1-alpha.88")
  expect(slot).toBe(join(directory, "state-document.json.before-0.0.1-alpha.88"))
  expect(await readFile(slot, "utf8")).toBe(contents)
  const [document, kept] = await Promise.all([lstat(stateDocumentGenerationPath(directory, 0)), lstat(slot)])
  expect(kept.ino).not.toBe(document.ino)
  expect(kept.nlink).toBe(1)
  expect(kept.mode & 0o777).toBe(0o600)
})

test("opening a document this build wrote keeps no before slot", async () => {
  const directory = await temporary.create("tend-store-before-")
  await writtenBy(directory, "0.0.1-alpha.89", 7)

  await open(directory, "0.0.1-alpha.89")

  expect(await slots(directory)).toEqual([])
})

test("a new before slot removes the older one", async () => {
  const directory = await temporary.create("tend-store-before-")
  await writtenBy(directory, "0.0.1-alpha.87", 3)
  const opened = await open(directory, "0.0.1-alpha.88")
  await save(directory, opened.document, "0.0.1-alpha.88")
  expect(await slots(directory)).toEqual(["state-document.json.before-0.0.1-alpha.87"])

  await open(directory, "0.0.1-alpha.89")

  expect(await slots(directory)).toEqual(["state-document.json.before-0.0.1-alpha.88"])
})

test("the before slot survives the commits that rotate the generations", async () => {
  const directory = await temporary.create("tend-store-before-")
  const contents = await writtenBy(directory, "0.0.1-alpha.88", 7)
  const opened = await open(directory, "0.0.1-alpha.89")

  for (let step = 1; step <= 4; step += 1) {
    await save(directory, { ...opened.document, revision: 7 + step }, "0.0.1-alpha.89")
  }

  expect(await readFile(stateDocumentBeforeSlotPath(directory, "0.0.1-alpha.88"), "utf8")).toBe(contents)
  expect(JSON.parse(await readFile(stateDocumentGenerationPath(directory, 3), "utf8")).revision).toBe(8)
  expect(await slots(directory)).toEqual(["state-document.json.before-0.0.1-alpha.88"])
})

test("a document naming a writer that is no build identity is set aside, and keeps no slot outside the state directory", async () => {
  const directory = await temporary.create("tend-store-before-")
  const contents = encodeStateDocumentFile({ ...emptyStateDocument(), revision: 7 }, "0.0.1-alpha.88").replace(
    '"buildId": "0.0.1-alpha.88"',
    '"buildId": "../escaped"',
  )
  await writeFile(stateDocumentGenerationPath(directory, 0), contents, { mode: 0o600 })

  const opened = await open(directory, "0.0.1-alpha.89")

  expect(opened.document).toEqual(emptyStateDocument())
  expect(opened.quarantined).toHaveLength(1)
  expect(await slots(directory)).toEqual([])
  expect(await readdir(join(directory, ".."))).not.toContain("escaped")
})
