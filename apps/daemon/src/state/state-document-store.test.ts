import { UNWATCHED } from "../runtime/main-thread-watch"
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { lstat, mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { emptyStateDocument, type SessionRecord, type StateDocument } from "./state-document"
import {
  openStateDocumentStore,
  readJoinedStateDocument,
  saveStateDocumentFile,
  STATE_DOCUMENT_FILENAME,
  stateDocumentBeforeSlotPath,
  stateDocumentGenerationPath,
  type StateDocumentLog,
} from "./state-document-store"
import { encodeStateDocumentFile } from "./state-document-version"
import { STATE_PARTS_DIRECTORY, STATE_PARTS_LAYOUT } from "./state-document-parts"
import { NODE_SESSION_DISK, sessionFilesIn } from "./session-files"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { tendyIn, withTendy } from "./tendies"
import { stateDocumentOf, stationRecordOf } from "../test-support/documents"
import { nestedFile } from "../test-support/nested-state-raw"

const temporary = temporaryDirectories()

const quietLog: StateDocumentLog = { info: () => {}, warn: () => {}, error: () => {} }

const writtenBy = async (directory: string, build: string, revision: number): Promise<string> => {
  const contents = encodeStateDocumentFile({ ...emptyStateDocument(), revision }, build)
  await writeFile(stateDocumentGenerationPath(directory, 0), contents, { mode: 0o600 })
  return contents
}

const openStore = (directory: string, buildId: string) =>
  openStateDocumentStore({
    stateDirectory: directory,
    buildId,
    now: testClock({ startsAt: 1_000_000_000_000 }).now,
    log: quietLog,
    emptyDocument: emptyStateDocument,
    files: sessionFilesIn(directory, quietLog, NODE_SESSION_DISK),
    mainThread: UNWATCHED,
  })

const open = async (directory: string, buildId: string) => (await openStore(directory, buildId)).opened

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

const BUILD = "0.0.1-alpha.89"

const KEPT_GENERATIONS = [0, 1, 2, 3] as const

const sessionNamed = (id: string, displayName: string): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName,
  alive: false,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `token-${id}`,
  launch: { executable: "sh" },
  card: { station: null, agent: null },
  asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
})

const documentWith = (revision: number, names: Readonly<Record<string, string>>): StateDocument =>
  stateDocumentOf({
    revision,
    stations: [{
      ...stationRecordOf("workers", { title: "Workers", draw: { groups: ["one", "two"], tall: "x".repeat(4096) } }),
      sessions: Object.entries(names).map(([id, name]) => sessionNamed(id, name)),
    }],
    invocations: { "call-1": { outcome: "result", result: { ok: true } } },
    retainedInvocations: ["call-1"],
  })

const partsIn = async (directory: string): Promise<string[]> =>
  (await readdir(join(directory, STATE_PARTS_DIRECTORY))).sort()

const withDisplayName = (document: StateDocument, id: string, displayName: string, revision: number): StateDocument => ({
  ...withTendy(document, id, (session) => ({ ...session, displayName })),
  revision,
})

test("a save keeps a small spine and one part per session, draw, archive and invocations, and opens back whole", async () => {
  const directory = await temporary.create("tend-store-parts-")
  const document = documentWith(4, { "sess-a": "Alpha", "sess-b": "Beta" })
  const store = await openStore(directory, BUILD)

  await store.save(document)

  expect(await partsIn(directory)).toHaveLength(5)
  const spine = JSON.parse(await readFile(stateDocumentGenerationPath(directory, 0), "utf8"))
  expect(spine).toMatchObject({ layout: "parts-v3", buildId: BUILD, revision: 4 })
  expect(JSON.stringify(spine)).not.toContain("Alpha")
  expect((await open(directory, BUILD)).document).toEqual(document)
  expect(await readJoinedStateDocument(directory, 0)).toEqual(JSON.parse(encodeStateDocumentFile(document, BUILD)))
})

test("a change to one session writes that session's part and the spine, nothing else", async () => {
  const directory = await temporary.create("tend-store-parts-")
  const store = await openStore(directory, BUILD)
  const first = documentWith(1, { "sess-a": "Alpha", "sess-b": "Beta" })
  await store.save(first)
  const before = await partsIn(directory)

  await store.save(withDisplayName(first, "sess-b", "Beta, renamed", 2))

  const written = (await partsIn(directory)).filter((name) => !before.includes(name))
  expect(written).toHaveLength(1)
  expect(await readFile(join(directory, STATE_PARTS_DIRECTORY, written[0]!), "utf8")).toContain("Beta, renamed")
  expect(tendyIn((await open(directory, BUILD)).document, "sess-b")!.session.displayName).toBe("Beta, renamed")
})

test("a document written whole by an earlier build opens, and stays openable as the generation the next save keeps", async () => {
  const directory = await temporary.create("tend-store-parts-")
  const whole = documentWith(9, { "sess-a": "Alpha" })
  await writeFile(stateDocumentGenerationPath(directory, 0), encodeStateDocumentFile(whole, BUILD), { mode: 0o600 })
  const store = await openStore(directory, BUILD)
  expect(store.opened.document).toEqual(whole)

  await store.save(withDisplayName(whole, "sess-a", "Alpha again", 10))
  await unlink(stateDocumentGenerationPath(directory, 0))

  const reopened = await open(directory, BUILD)
  expect(reopened.generation).toBe(1)
  expect(reopened.document).toEqual(whole)
})

test("a spine whose part is gone is set aside and the kept generation opens", async () => {
  const directory = await temporary.create("tend-store-parts-")
  const store = await openStore(directory, BUILD)
  const first = documentWith(1, { "sess-a": "Alpha" })
  await store.save(first)
  const before = await partsIn(directory)
  await store.save(withDisplayName(first, "sess-a", "Alpha, lost", 2))
  const lost = (await partsIn(directory)).filter((name) => !before.includes(name))
  await unlink(join(directory, STATE_PARTS_DIRECTORY, lost[0]!))

  const reopened = await open(directory, BUILD)

  expect(reopened.generation).toBe(1)
  expect(reopened.document).toEqual(first)
  expect(reopened.quarantined).toHaveLength(1)
})

test("parts no kept document names are removed, while every kept generation keeps its own", async () => {
  const directory = await temporary.create("tend-store-parts-")
  const store = await openStore(directory, BUILD)
  let document = documentWith(1, { "sess-a": "name 1" })
  await store.save(document)
  for (let revision = 2; revision <= 6; revision += 1) {
    document = withDisplayName(document, "sess-a", `name ${revision}`, revision)
    await store.save(document)
  }

  const kept = await Promise.all(KEPT_GENERATIONS.map((generation) => readJoinedStateDocument(directory, generation)))
  expect(kept.map((raw) => (raw as StateDocument).revision)).toEqual([6, 5, 4, 3])
  const texts = await Promise.all((await partsIn(directory)).map((name) => readFile(join(directory, STATE_PARTS_DIRECTORY, name), "utf8")))
  const named = texts.filter((text) => text.includes("\"name ")).map((text) => JSON.parse(text).displayName).sort()
  expect(named).toEqual(["name 3", "name 4", "name 5", "name 6"])
})

test("a before slot another build's spine fills keeps the parts it names", async () => {
  const directory = await temporary.create("tend-store-parts-")
  const earlier = await openStateDocumentStore({
    stateDirectory: directory,
    buildId: "0.0.1-alpha.88",
    now: testClock({ startsAt: 1_000_000_000_000 }).now,
    log: quietLog,
    emptyDocument: emptyStateDocument,
    files: sessionFilesIn(directory, quietLog, NODE_SESSION_DISK),
    mainThread: UNWATCHED,
  })
  const first = documentWith(1, { "sess-a": "from alpha.88" })
  await earlier.save(first)
  const store = await openStore(directory, BUILD)
  let document = first
  for (let revision = 2; revision <= 6; revision += 1) {
    document = withDisplayName(document, "sess-a", `name ${revision}`, revision)
    await store.save(document)
  }

  const slot = JSON.parse(await readFile(stateDocumentBeforeSlotPath(directory, "0.0.1-alpha.88"), "utf8"))
  expect(slot.layout).toBe("parts-v3")
  const texts = await Promise.all((await partsIn(directory)).map((name) => readFile(join(directory, STATE_PARTS_DIRECTORY, name), "utf8")))
  expect(texts.some((text) => text.includes("from alpha.88"))).toBe(true)
})

test("temporary files a crash left beside the document are removed when it opens", async () => {
  const directory = await temporary.create("tend-store-parts-")
  const store = await openStore(directory, BUILD)
  await store.save(documentWith(1, { "sess-a": "Alpha" }))
  const leftover = join(directory, "state-document.json.0e26b861-a1d4-4371-ba85-70a3870ade6d.tmp")
  const leftoverGeneration = join(directory, "state-document.json.1.04203e5f-549d-44f6-acb2-93689b6cbccb.tmp")
  await writeFile(leftover, "{", { mode: 0o600 })
  await writeFile(leftoverGeneration, "{", { mode: 0o600 })

  await openStore(directory, BUILD)

  expect(await Bun.file(leftover).exists()).toBe(false)
  expect(await Bun.file(leftoverGeneration).exists()).toBe(false)
  expect((await stat(stateDocumentGenerationPath(directory, 0))).isFile()).toBe(true)
})

const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex")

const writeNestedSpine = async (directory: string, document: StateDocument, buildId: string): Promise<void> => {
  const whole = JSON.parse(nestedFile(encodeStateDocumentFile(document, buildId))) as Record<string, unknown> & { stations: Record<string, unknown>[] }
  const parts = new Map<string, string>()
  const named = (value: unknown): string => {
    const text = JSON.stringify(value)
    parts.set(hashOf(text), text)
    return hashOf(text)
  }
  const spine = {
    ...whole,
    layout: "parts-v2",
    stations: whole.stations.map(({ draw, sessions, ...station }) => ({ ...station, draw: named(draw), sessions: (sessions as unknown[]).map(named) })),
    archived: named([]),
    invocations: named(whole.invocations),
  }
  await mkdir(join(directory, STATE_PARTS_DIRECTORY), { recursive: true, mode: 0o700 })
  await Promise.all([...parts].map(([hash, text]) => writeFile(join(directory, STATE_PARTS_DIRECTORY, `${hash}.json`), text, { mode: 0o600 })))
  await writeFile(stateDocumentGenerationPath(directory, 0), `${JSON.stringify(spine, null, 2)}\n`, { mode: 0o600 })
}

test("a spine an earlier build split with each session inside its station opens to the same document, and the next save names each Tendy beside its role", async () => {
  const directory = await temporary.create("tend-store-nested-")
  const document = documentWith(4, { "sess-a": "Alpha", "sess-b": "Beta" })
  await writeNestedSpine(directory, document, "0.0.1-alpha.88")

  const store = await openStore(directory, BUILD)
  expect(store.opened.document).toEqual(document)
  await store.save(store.opened.document)

  const spine = JSON.parse(await readFile(stateDocumentGenerationPath(directory, 0), "utf8"))
  expect(spine.layout).toBe(STATE_PARTS_LAYOUT)
  expect(spine.stations[0]).not.toHaveProperty("sessions")
  expect(spine.tendies.map((tendy: { stationId: string }) => tendy.stationId)).toEqual(["workers", "workers"])
  expect((await open(directory, BUILD)).document).toEqual(document)
})

test("the parts an earlier build's nested spine names outlive the saves after it, so rollback still opens it", async () => {
  const directory = await temporary.create("tend-store-nested-")
  const first = documentWith(1, { "sess-a": "from alpha.88" })
  await writeNestedSpine(directory, first, "0.0.1-alpha.88")
  const store = await openStore(directory, BUILD)
  let document = store.opened.document
  for (let revision = 2; revision <= 6; revision += 1) {
    document = withDisplayName(document, "sess-a", `name ${revision}`, revision)
    await store.save(document)
  }

  const slot = JSON.parse(await readFile(stateDocumentBeforeSlotPath(directory, "0.0.1-alpha.88"), "utf8"))
  expect(slot.layout).toBe("parts-v2")
  await writeFile(stateDocumentGenerationPath(directory, 0), JSON.stringify(slot), { mode: 0o600 })
  const rolledBack = await readJoinedStateDocument(directory, 0) as { stations: { sessions: { displayName: string }[] }[] }
  expect(rolledBack.stations[0]!.sessions.map((session) => session.displayName)).toEqual(["from alpha.88"])
})

test("every part a kept flat spine names stays on disk", async () => {
  const directory = await temporary.create("tend-store-parts-")
  const store = await openStore(directory, BUILD)
  let document = documentWith(1, { "sess-a": "name 1", "sess-b": "steady" })
  await store.save(document)
  for (let revision = 2; revision <= 6; revision += 1) {
    document = withDisplayName(document, "sess-a", `name ${revision}`, revision)
    await store.save(document)
  }

  const onDisk = new Set((await partsIn(directory)).map((name) => name.replace(/\.json$/, "")))
  for (const generation of KEPT_GENERATIONS) {
    const spine = JSON.parse(await readFile(stateDocumentGenerationPath(directory, generation), "utf8")) as { tendies: { session: string }[] }
    expect(spine.tendies.map((tendy) => onDisk.has(tendy.session))).toEqual([true, true])
  }
})
