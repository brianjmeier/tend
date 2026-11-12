import { UNWATCHED } from "../runtime/main-thread-watch"
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { emptyStateDocument } from "../state/state-document"
import {
  encodeStateDocumentFile,
  restoreStateDocument,
  STATE_DOCUMENT_SCHEMA_VERSION,
  StateDocumentNewerError,
} from "../state/state-document-version"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { openStateDocumentStore } from "../state/state-document-store"
import { NODE_SESSION_DISK, sessionFilesIn } from "../state/session-files"
import { nodePrepareFilesystem, runDaemonPrepare, type DaemonPrepareIo } from "./daemon-prepare"

const temporary = temporaryDirectories()

const digest = async (path: string): Promise<string> =>
  createHash("sha256").update(await readFile(path)).digest("hex")

const oneSchemaBehind = (buildId: string): string => {
  const current = JSON.parse(encodeStateDocumentFile({ ...emptyStateDocument(), revision: 12 }, buildId))
  return `${JSON.stringify({ ...current, schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION - 1 }, null, 2)}\n`
}

const prepareIo = async (overrides: Partial<DaemonPrepareIo> = {}) => {
  const out: string[] = []
  const err: string[] = []
  const scratch = await temporary.create("tend-prepare-scratch-")
  const io: DaemonPrepareIo = {
    buildId: "0.0.1-alpha.90",
    now: testClock({ startsAt: 1_000_000_000_000 }).now,
    files: nodePrepareFilesystem(scratch),
    restore: restoreStateDocument,
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    ...overrides,
  }
  return { io, out, err, scratch }
}

const stateWith = async (contents: string): Promise<string> => {
  const directory = await temporary.create("tend-prepare-state-")
  await writeFile(join(directory, "state-document.json"), contents, { mode: 0o600 })
  return directory
}

test("a document one schema behind migrates on a copy: exit 0, and the real file is untouched", async () => {
  const directory = await stateWith(oneSchemaBehind("0.0.1-alpha.89"))
  const before = await digest(join(directory, "state-document.json"))
  const { io, out, err, scratch } = await prepareIo()

  const status = await runDaemonPrepare(["--prepare", "--state-directory", directory], io)

  expect(status).toBe(0)
  expect(err).toEqual([])
  expect(out.join("")).toContain(`from schema version ${STATE_DOCUMENT_SCHEMA_VERSION - 1} to ${STATE_DOCUMENT_SCHEMA_VERSION}`)
  expect(await digest(join(directory, "state-document.json"))).toBe(before)
  expect(await readdir(directory)).toEqual(["state-document.json"])
  expect(await readdir(scratch)).toEqual([])
})

test("a document a newer build wrote is refused: exit 1 with the refusal's sentence", async () => {
  const directory = await stateWith(encodeStateDocumentFile(emptyStateDocument(), "0.0.1-alpha.91"))
  const { io, err } = await prepareIo()

  const status = await runDaemonPrepare(["--prepare", "--state-directory", directory], io)

  expect(status).toBe(1)
  expect(err).toEqual([
    `${new StateDocumentNewerError(STATE_DOCUMENT_SCHEMA_VERSION, STATE_DOCUMENT_SCHEMA_VERSION, "0.0.1-alpha.91", "0.0.1-alpha.90").message}\n`,
  ])
  expect(await readdir(directory)).toEqual(["state-document.json"])
})

test("a rung that throws is refused: exit 1 with its sentence", async () => {
  const directory = await stateWith(oneSchemaBehind("0.0.1-alpha.89"))
  const { io, err } = await prepareIo({
    restore: () => {
      throw new Error("The state document is invalid: a ladder's rules must be an object.")
    },
  })

  const status = await runDaemonPrepare(["--prepare", "--state-directory", directory], io)

  expect(status).toBe(1)
  expect(err).toEqual(["The state document is invalid: a ladder's rules must be an object.\n"])
})

test("a state directory with no document has nothing to migrate", async () => {
  const directory = await temporary.create("tend-prepare-state-")
  const { io, out } = await prepareIo()

  expect(await runDaemonPrepare(["--prepare", "--state-directory", directory], io)).toBe(0)
  expect(out).toEqual([`No state document in ${directory}; nothing to migrate.\n`])
})

test("a relative state directory is refused before anything is read", async () => {
  const { io, err } = await prepareIo()

  expect(await runDaemonPrepare(["--prepare", "--state-directory", "state"], io)).toBe(2)
  expect(err).toEqual(["tend-daemon --prepare needs an absolute --state-directory.\n"])
})

test("--build-id prints this build", async () => {
  const { io, out } = await prepareIo()

  expect(await runDaemonPrepare(["--build-id"], io)).toBe(0)
  expect(out).toEqual(["0.0.1-alpha.90\n"])
})

const runSidecar = async (argv: readonly string[]) => {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "daemon-sidecar.ts"), ...argv], {
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, status }
}

test("the daemon dispatches --prepare before its lock, its log and its migrations", async () => {
  const directory = await stateWith(oneSchemaBehind("0.0.1-alpha.1"))
  const before = await digest(join(directory, "state-document.json"))

  const prepared = await runSidecar(["--prepare", "--state-directory", directory])

  expect(prepared.stderr).toBe("")
  expect(prepared.status).toBe(0)
  expect(await readdir(directory)).toEqual(["state-document.json"])
  expect(await digest(join(directory, "state-document.json"))).toBe(before)
})

test("the daemon dispatches a refused --prepare to exit 1, touching nothing", async () => {
  const directory = await stateWith(encodeStateDocumentFile(emptyStateDocument(), "99.0.0"))

  const prepared = await runSidecar(["--prepare", "--state-directory", directory])

  expect(prepared.status).toBe(1)
  expect(prepared.stderr).toContain(`this build (${TEND_BUILD_ID}) is older`)
  expect(await readdir(directory)).toEqual(["state-document.json"])
})

test("the daemon answers --build-id with its build and nothing else", async () => {
  expect(await runSidecar(["--build-id"])).toEqual({ stdout: `${TEND_BUILD_ID}\n`, stderr: "", status: 0 })
})

test("with the document gone, prepare dry-runs the kept generation the daemon would boot from", async () => {
  const directory = await temporary.create("tend-prepare-state-")
  await writeFile(join(directory, "state-document.json.2"), encodeStateDocumentFile(emptyStateDocument(), "0.0.1-alpha.91"), { mode: 0o600 })
  const { io, out, err } = await prepareIo()

  const status = await runDaemonPrepare(["--prepare", "--state-directory", directory], io)

  expect(status).toBe(1)
  expect(out).toEqual([])
  expect(err).toEqual([
    `${new StateDocumentNewerError(STATE_DOCUMENT_SCHEMA_VERSION, STATE_DOCUMENT_SCHEMA_VERSION, "0.0.1-alpha.91", "0.0.1-alpha.90").message}\n`,
  ])
  expect(await readdir(directory)).toEqual(["state-document.json.2"])
})

test("a document kept as a spine and its parts dry-runs whole, reading the parts beside the real file", async () => {
  const directory = await temporary.create("tend-prepare-state-")
  const store = await openStateDocumentStore({
    stateDirectory: directory,
    buildId: "0.0.1-alpha.89",
    now: testClock({ startsAt: 1_000_000_000_000 }).now,
    log: { info: () => {}, warn: () => {}, error: () => {} },
    emptyDocument: emptyStateDocument,
    files: sessionFilesIn(directory, { warn: () => {} }, NODE_SESSION_DISK),
    mainThread: UNWATCHED,
  })
  await store.save({ ...emptyStateDocument(), revision: 12 })
  const { io, out, err } = await prepareIo()

  const status = await runDaemonPrepare(["--prepare", "--state-directory", directory], io)

  expect(err).toEqual([])
  expect(status).toBe(0)
  expect(out.join("")).toContain("opens under build 0.0.1-alpha.90 as it is")
})
