import { UNWATCHED } from "../runtime/main-thread-watch"
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { archiveIndexOf } from "./archive-index"
import { decodeStateDocument, emptyStateDocument, type StateDocument } from "./state-document"
import {
  openStateDocumentStore,
  readJoinedStateDocument,
  stateDocumentBeforeSlotPath,
  stateDocumentGenerationPath,
  type StateDocumentLog,
} from "./state-document-store"
import { STATE_PARTS_DIRECTORY } from "./state-document-parts"
import { encodeStateDocumentFile } from "./state-document-version"
import { NODE_SESSION_DISK, sessionFilesIn } from "./session-files"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { nestedFile } from "../test-support/nested-state-raw"

const temporary = temporaryDirectories()
const quietLog: StateDocumentLog = { info: () => {}, warn: () => {}, error: () => {} }
const BUILD = "0.0.1-alpha.89"

const openStore = (directory: string, buildId = BUILD) =>
  openStateDocumentStore({
    stateDirectory: directory,
    buildId,
    now: testClock({ startsAt: 1_000_000_000_000 }).now,
    log: quietLog,
    emptyDocument: emptyStateDocument,
    files: sessionFilesIn(directory, quietLog, NODE_SESSION_DISK),
    mainThread: UNWATCHED,
  })

const mailOf = (bytes: number) => ({
  revision: 1,
  bytes,
  spoken: 0,
  messages: [{
    id: "message-1",
    revision: 1,
    from: { kind: "user" },
    body: "m".repeat(bytes),
    createdAt: "2026-10-29T00:00:00.000Z",
    meta: { delivery: "queue" },
    when: "now",
  }],
})

const archivedSession = (id: string, mailBytes: number) => ({
  stationId: "workers",
  session: {
    id,
    callsign: `called-${id}`,
    identityRevision: 0,
    displayName: `Session ${id}`,
    subtitle: "s".repeat(4000),
    alive: false,
    machine: "local",
    terminal: "fake",
    terminalSessionId: null,
    token: `token-${id}`,
    launch: { executable: "sh" },
    card: { station: { glance: id }, agent: null },
    asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    createdAt: "2026-10-28T00:00:00.000Z",
    ...(mailBytes === 0 ? {} : { mail: mailOf(mailBytes) }),
  },
})

const documentArchiving = (revision: number, archived: readonly ReturnType<typeof archivedSession>[]): StateDocument =>
  decodeStateDocument({
    ...emptyStateDocument(),
    revision,
    stations: [{ id: "workers", title: "Workers", updatedRevision: 0, draw: null, view: null, conditions: [] }],
    archived,
  })

const partsIn = async (directory: string): Promise<string[]> =>
  (await readdir(join(directory, STATE_PARTS_DIRECTORY))).sort()

const partText = (directory: string, hash: string): Promise<string> =>
  readFile(join(directory, STATE_PARTS_DIRECTORY, `${hash}.json`), "utf8")

const spineOf = async (directory: string): Promise<Record<string, unknown>> =>
  JSON.parse(await readFile(stateDocumentGenerationPath(directory, 0), "utf8"))

test("archiving a session keeps its mail in a cold record, and the index entry holds no mail and grows by far less", async () => {
  const directory = await temporary.create("tend-archive-")
  const store = await openStore(directory)
  const first = documentArchiving(1, [archivedSession("sess-a", 0)])
  await store.save(first)
  const indexBefore = await partText(directory, (await spineOf(directory)).archived as string)
  const before = await partsIn(directory)

  const second = documentArchiving(2, [archivedSession("sess-a", 0), archivedSession("sess-b", 100_000)])
  await store.save({ ...second, archived: [first.archived[0]!, second.archived[1]!] })

  const index = await partText(directory, (await spineOf(directory)).archived as string)
  const entries = JSON.parse(index) as Record<string, unknown>[]
  expect(entries.map((entry) => entry.id)).toEqual(["sess-a", "sess-b"])
  for (const entry of entries) {
    expect(Object.keys(entry)).not.toContain("mail")
    expect(Object.keys(entry)).not.toContain("run")
    expect(Object.keys(entry)).not.toContain("card")
    expect((entry.subtitle as string).length).toBeLessThan(400)
  }
  expect(index.length - indexBefore.length).toBeLessThan(2_000)
  const written = (await partsIn(directory)).filter((name) => !before.includes(name))
  expect(written).toHaveLength(2)
  const cold = await partText(directory, entries[1]!.record as string)
  expect(cold).toContain("m".repeat(100_000))
  expect(JSON.parse(cold).session.card).toEqual({ station: { glance: "sess-b" }, agent: null })

  const reopened = (await openStore(directory)).opened.document
  expect(reopened.archived[1]!.session.mail?.messages[0]!.body).toHaveLength(100_000)
  expect(reopened.archived[1]!.session.card).toEqual({ station: { glance: "sess-b" }, agent: null })
})

test("the archive index answers lookups by id and keeps one revision until the archive changes", () => {
  const document = documentArchiving(1, [archivedSession("sess-a", 10), archivedSession("sess-b", 10)])
  const index = archiveIndexOf(document.archived)
  expect(archiveIndexOf(document.archived)).toBe(index)
  expect(index.byId.get("sess-b")?.session.mail?.messages).toHaveLength(1)
  expect(index.entries.map((entry) => entry.id)).toEqual(["sess-a", "sess-b"])
  expect(archiveIndexOf([...document.archived]).revision).toBe(index.revision)
  expect(archiveIndexOf(document.archived.slice(1)).revision).not.toBe(index.revision)
})

const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex")

const writeLayoutOneSpine = async (directory: string, document: StateDocument, buildId: string): Promise<void> => {
  const whole = JSON.parse(nestedFile(encodeStateDocumentFile(document, buildId))) as Record<string, unknown> & { stations: Record<string, unknown>[] }
  const parts = new Map<string, string>()
  const named = (value: unknown): string => {
    const text = JSON.stringify(value)
    const hash = hashOf(text)
    parts.set(hash, text)
    return hash
  }
  const spine = {
    ...whole,
    layout: "parts-v1",
    stations: whole.stations.map(({ draw, sessions, ...station }) => ({
      ...station,
      draw: named(draw),
      sessions: (sessions as unknown[]).map(named),
    })),
    archived: named(whole.archived),
    invocations: named(whole.invocations),
  }
  await mkdir(join(directory, STATE_PARTS_DIRECTORY), { recursive: true, mode: 0o700 })
  await Promise.all([...parts].map(([hash, text]) => writeFile(join(directory, STATE_PARTS_DIRECTORY, `${hash}.json`), text, { mode: 0o600 })))
  await writeFile(stateDocumentGenerationPath(directory, 0), `${JSON.stringify(spine, null, 2)}\n`, { mode: 0o600 })
}

test("an archive the earlier layout kept whole becomes one cold record per session plus an index, once, and rollback still opens the old shape", async () => {
  const directory = await temporary.create("tend-archive-migrate-")
  const earlier = "0.0.1-alpha.88"
  const document = documentArchiving(3, ["sess-a", "sess-b", "sess-c"].map((id) => archivedSession(id, 5_000)))
  await writeLayoutOneSpine(directory, document, earlier)

  const store = await openStore(directory)
  expect(store.opened.document).toEqual(document)
  await store.save(store.opened.document)

  const spine = await spineOf(directory)
  expect(spine.layout).toBe("parts-v3")
  const entries = JSON.parse(await partText(directory, spine.archived as string)) as { id: string; record: string }[]
  expect(entries.map((entry) => entry.id)).toEqual(["sess-a", "sess-b", "sess-c"])
  for (const entry of entries) {
    const cold = JSON.parse(await partText(directory, entry.record))
    expect(cold.session.mail.messages[0].body).toHaveLength(5_000)
  }

  const settled = await partsIn(directory)
  const again = await openStore(directory)
  expect(again.opened.document).toEqual(document)
  await again.save(again.opened.document)
  expect(await partsIn(directory)).toEqual(settled)

  const slot = JSON.parse(await readFile(stateDocumentBeforeSlotPath(directory, earlier), "utf8"))
  expect(slot.layout).toBe("parts-v1")
  await writeFile(stateDocumentGenerationPath(directory, 0), JSON.stringify(slot), { mode: 0o600 })
  const rolledBack = await readJoinedStateDocument(directory, 0) as { archived: { session: { mail: unknown } }[] }
  expect(rolledBack.archived).toHaveLength(3)
  expect(rolledBack.archived[0]!.session.mail).toEqual(mailOf(5_000))
})

test("a migration interrupted after some cold records were written finishes on the next save", async () => {
  const directory = await temporary.create("tend-archive-resume-")
  const document = documentArchiving(3, ["sess-a", "sess-b", "sess-c"].map((id) => archivedSession(id, 1_000)))
  await writeLayoutOneSpine(directory, document, "0.0.1-alpha.88")
  const cold = JSON.stringify(document.archived[0])
  await writeFile(join(directory, STATE_PARTS_DIRECTORY, `${hashOf(cold)}.json`), cold, { mode: 0o600 })

  const store = await openStore(directory)
  await store.save(store.opened.document)

  expect((await openStore(directory)).opened.document).toEqual(document)
})
