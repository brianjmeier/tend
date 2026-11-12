import { testClock } from "../../../../packages/protocol/src/test-clock"
import { beforeEach, afterEach as afterRuntimeTest } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { describe, expect, test } from "bun:test"
import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import {
  emptyStateDocument,
  type StationRecord,
  type StateDocument,
} from "./state-document"
import { openStateWriter, STATE_DOCUMENT_FILENAME } from "./state-writer"
import {
  readJoinedStateDocument,
  STATE_DOCUMENT_KEPT_GENERATIONS,
  stateDocumentGenerationPath,
  type StateDocumentLog,
} from "./state-document-store"
import { STATE_PARTS_DIRECTORY } from "./state-document-parts"
import {
  encodeStateDocumentFile,
  migrationNote,
  restoreStateDocument,
  STATE_DOCUMENT_MIGRATIONS,
  STATE_DOCUMENT_SCHEMA_VERSION,
  NO_ADDED_ACCOUNTS,
} from "./state-document-version"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { NOT_SAMPLED } from "../runtime/cpu-sample"
import { stateDocumentOf, stationRecordOf, withStationAdded, type RoleDescription } from "../test-support/documents"
import { tendiesIn, withoutTendy, withRole, withTendy, withTendyAdded } from "./tendies"
import { watchMainThread } from "../runtime/main-thread-watch"
import { realClock } from "../runtime/timers"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterRuntimeTest(async () => { await runtime.dispose() })

const temporaryStateDirectory = () => temporary.create("tend-state-")

const bareStation = (id: string): RoleDescription => ({ ...stationRecordOf(id), sessions: [] })

const bareSession = () => ({
  id: "sess-1",
  callsign: "called-sess-1",
  identityRevision: 0,
  displayName: "Worker one",
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: "fake-sess-1",
  token: "private-one",
  launch: { executable: "sh" },
  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
})

const withStations = (
  document: StateDocument,
  stations: readonly RoleDescription[],
): StateDocument => stateDocumentOf({ ...document, stations })

describe("openStateWriter", () => {
  test("an empty directory opens to the empty document", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    expect(writer.current()).toEqual(emptyStateDocument())
    await writer.close()
  })

  test("a public state directory is refused without changing it", async () => {
    const directory = await temporaryStateDirectory()
    await chmod(directory, 0o755)

    await expect(openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })).rejects.toThrow(
      "The Tend state directory is not private.",
    )

    expect((await lstat(directory)).mode & 0o777).toBe(0o755)
    expect(await readdir(directory)).toEqual([])
  })

  test("a linked state directory is refused without writing through it", async () => {
    const root = await temporaryStateDirectory()
    const target = join(root, "target")
    const linked = join(root, "linked")
    await mkdir(target, { mode: 0o700 })
    await symlink(target, linked)

    await expect(openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: linked })).rejects.toThrow(
      "The Tend state directory is not private.",
    )

    expect(await readdir(target)).toEqual([])
  })

  test("an unreadable state document (not a permission problem) is set aside and the daemon starts empty, saying so", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    await writeFile(path, "not json {")
    const log = recordingLog()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, log, now: () => NOW })
    try {
      expect(writer.current()).toEqual({ ...emptyStateDocument(), revision: 1 })
      const rejected = `${path}.rejected-${STAMP}`
      expect(await readFile(rejected, "utf8")).toBe("not json {")
      expect(log.lines).toContainEqual({
        level: "error",
        message: `The state document at ${path} was refused and set aside as ${rejected}.`,
        detail: `The state document at ${path} is not valid JSON.`,
      })
      expect(log.lines.map((line) => line.level)).toEqual(["error", "warn"])
      expect(log.lines[1]?.message).toContain("starting empty")
      expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({ schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, revision: 1 })
    } finally {
      await writer.close()
    }
  })

  test("a well-formed file of the wrong shape is set aside with the decoder's reason", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    await writeFile(path, JSON.stringify({ revision: 0, stations: [], invocations: {}, extra: 1 }))
    const log = recordingLog()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, log, now: () => NOW })
    try {
      expect(log.lines[0]).toMatchObject({ level: "error", detail: expect.stringContaining('unknown key "extra"') })
      expect(await readdir(directory)).toContain(`${STATE_DOCUMENT_FILENAME}.rejected-${STAMP}`)
    } finally {
      await writer.close()
    }
  })

  test("a truncated file is set aside like any other undecodable one", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    const whole = encodeStateDocumentFile(withStations(emptyStateDocument(), [bareStation("c")]), "0.0.1-alpha.1")
    await writeFile(path, whole.slice(0, Math.floor(whole.length / 2)))
    const log = recordingLog()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, log, now: () => NOW })
    try {
      expect(writer.current().stations).toEqual([])
      expect(log.lines[0]).toMatchObject({ level: "error", detail: `The state document at ${path} is not valid JSON.` })
    } finally {
      await writer.close()
    }
  })

  test("a document a newer build wrote refuses to open, names both versions and both builds, and is left in place", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    const newer = JSON.stringify({ schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION + 1, buildId: "0.0.9", ...emptyStateDocument() })
    await writeFile(path, newer)
    await writeFile(stateDocumentGenerationPath(directory, 1), encodeStateDocumentFile(emptyStateDocument(), "0.0.1-alpha.1"))
    const log = recordingLog()
    await expect(
      openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log, buildId: "0.0.5" }),
    ).rejects.toThrow(
      `schema version ${STATE_DOCUMENT_SCHEMA_VERSION + 1}, written by build 0.0.9; this build (0.0.5) understands schema version ${STATE_DOCUMENT_SCHEMA_VERSION} at most`,
    )
    expect(await readFile(path, "utf8")).toBe(newer)
    expect((await readdir(directory)).filter((name) => name.includes("rejected"))).toEqual([])
    expect(log.lines).toHaveLength(1)
    expect(log.lines[0]).toMatchObject({ level: "error", message: `The state document at ${path} was refused; it stays in place.` })
  })

  test("a refused document that cannot be set aside still speaks its refusal and fails the boot naming both reasons", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    await writeFile(path, "not json {")
    const rejected = `${path}.rejected-${STAMP}`
    await mkdir(rejected)
    const log = recordingLog()
    await expect(openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, log, now: () => NOW })).rejects.toThrow(
      new RegExp(`was refused \\(The state document at .* is not valid JSON\\.\\) and could not be set aside as .*rejected-${STAMP}`),
    )
    expect(log.lines[0]).toMatchObject({ level: "error", detail: `The state document at ${path} is not valid JSON.` })
    expect(await readFile(path, "utf8")).toBe("not json {")
  })

  test("an I/O failure reading the document is still a boot failure, not a quarantine", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    await mkdir(path)
    await writeFile(stateDocumentGenerationPath(directory, 1), encodeStateDocumentFile(emptyStateDocument(), "0.0.1-alpha.1"))
    const log = recordingLog()
    await expect(openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log })).rejects.toThrow(
      new RegExp(`The state document at ${path} could not be read`),
    )
    expect((await readdir(directory)).sort()).toEqual([STATE_DOCUMENT_FILENAME, `${STATE_DOCUMENT_FILENAME}.1`])
    expect(log.lines).toEqual([])
  })

  test("a permission problem is still a boot failure, not a quarantine", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    await writeFile(path, encodeStateDocumentFile(emptyStateDocument(), "0.0.1-alpha.1"))
    await chmod(path, 0o000)
    if (process.getuid?.() === 0) return
    await expect(openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log: recordingLog() })).rejects.toThrow(
      /could not be read/,
    )
    expect((await readdir(directory)).sort()).toEqual([STATE_DOCUMENT_FILENAME])
  })
})

const NOW = Date.parse("2026-09-10T12:00:00Z")
const STAMP = "2026-09-10T12-00-00.000Z"

type LogLine = { level: "info" | "warn" | "error"; message: string; detail?: string }
const recordingLog = (): StateDocumentLog & { lines: LogLine[] } => {
  const lines: LogLine[] = []
  const describe = (detail: unknown): string | undefined =>
    detail === undefined ? undefined : detail instanceof Error ? detail.message : String(detail)
  const at = (level: LogLine["level"]) => (message: string, detail?: unknown) => {
    lines.push({ level, message, ...(detail === undefined ? {} : { detail: describe(detail)! }) })
  }
  return { lines, info: at("info"), warn: at("warn"), error: at("error") }
}

const documentFiles = async (directory: string): Promise<string[]> =>
  (await readdir(directory)).filter((name) => name !== STATE_PARTS_DIRECTORY).sort()

const readGeneration = async (directory: string, generation: number) =>
  restoreStateDocument(await readJoinedStateDocument(directory, generation), { now: NOW, buildId: "test", homeAccounts: NO_ADDED_ACCOUNTS })

describe("the kept generations", () => {
  test("every commit records this build and keeps the last three accepted documents beside the current one", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, buildId: "0.0.7" })
    try {
      for (let step = 1; step <= 5; step += 1) {
        await writer.write((document) => withStations(document, [bareStation(`c${step}`)]))
      }
      expect(STATE_DOCUMENT_KEPT_GENERATIONS).toBe(3)
      const current = await readGeneration(directory, 0)
      expect(current.writtenBy).toBe("0.0.7")
      expect(current.schemaVersion).toBe(STATE_DOCUMENT_SCHEMA_VERSION)
      expect(current.document).toEqual(writer.current())
      for (let generation = 1; generation <= 3; generation += 1) {
        const kept = await readGeneration(directory, generation)
        expect(kept.document.revision).toBe(5 - generation)
        expect(kept.document.stations[0]?.id).toBe(`c${5 - generation}`)
      }
      expect((await readdir(directory)).filter((name) => name.startsWith(STATE_DOCUMENT_FILENAME)).sort()).toEqual([
        STATE_DOCUMENT_FILENAME,
        `${STATE_DOCUMENT_FILENAME}.1`,
        `${STATE_DOCUMENT_FILENAME}.2`,
        `${STATE_DOCUMENT_FILENAME}.3`,
      ])
      expect((await lstat(stateDocumentGenerationPath(directory, 1))).mode & 0o777).toBe(0o600)
      const standings = await Promise.all([0, 1, 2, 3].map((generation) => lstat(stateDocumentGenerationPath(directory, generation))))
      expect(standings.map((standing) => standing.nlink)).toEqual([1, 1, 1, 1])
      expect(new Set(standings.map((standing) => standing.ino)).size).toBe(4)
    } finally {
      await writer.close()
    }
  })

  test("keeping a generation never takes the current name away: `.1` is a copy under a fresh inode, and the document's own name is only ever replaced", async () => {
    const directory = await temporaryStateDirectory()
    const current = stateDocumentGenerationPath(directory, 0)
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, buildId: "0.0.7" })
    try {
      await writer.write((document) => withStations(document, [bareStation("first")]))
      let absences = 0
      let probes = 0
      let probing = true
      const probe = (async () => {
        while (probing) {
          probes += 1
          try {
            await lstat(current)
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") absences += 1
          }
        }
      })()
      for (let step = 2; step <= 40; step += 1) {
        await writer.write((document) => withStations(document, [bareStation(`c${step}`)]))
      }
      probing = false
      await probe
      expect(probes).toBeGreaterThan(0)
      expect(absences).toBe(0)
      await writer.write((document) => withStations(document, [bareStation("last")]))
      const kept = await lstat(stateDocumentGenerationPath(directory, 1))
      expect((await lstat(current)).ino).not.toBe(kept.ino)
      expect(kept.nlink).toBe(1)
      expect(kept.mode & 0o777).toBe(0o600)
      expect((await readGeneration(directory, 1)).document.stations[0]!.id).toBe("c40")
      expect((await readGeneration(directory, 0)).document.stations[0]!.id).toBe("last")
    } finally {
      await writer.close()
    }
  })

  test("the standing document is kept only once its replacement is durable: a commit that cannot write shifts nothing", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    try {
      await writer.write((document) => withStations(document, [bareStation("c1")]))
      await writer.write((document) => withStations(document, [bareStation("c2")]))
      await expect(writer.write((document) => withStations(document, [{ ...bareStation("c3"), draw: { big: 1n } as unknown as null }]))).rejects.toThrow()
      expect((await readGeneration(directory, 0)).document.stations[0]?.id).toBe("c2")
      expect((await readGeneration(directory, 1)).document.stations[0]?.id).toBe("c1")
      expect(await documentFiles(directory)).toEqual([STATE_DOCUMENT_FILENAME, `${STATE_DOCUMENT_FILENAME}.1`])
    } finally {
      await writer.close()
    }
  })

  test("a commit whose destination is held by something that is not a file fails as it always did and moves nothing aside", async () => {
    const directory = await temporaryStateDirectory()
    const log = recordingLog()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log })
    try {
      await writer.write((document) => withStations(document, [bareStation("c1")]))
      await writer.write((document) => withStations(document, [bareStation("c2")]))
      const current = stateDocumentGenerationPath(directory, 0)
      await rename(current, `${current}.saved`)
      await mkdir(current)
      await expect(writer.write((document) => withStations(document, [bareStation("c3")]))).rejects.toThrow()
      expect(writer.current().stations[0]?.id).toBe("c2")
      expect((await lstat(current)).isDirectory()).toBe(true)
      expect((await readGeneration(directory, 1)).document.stations[0]?.id).toBe("c1")
      expect(await documentFiles(directory)).toEqual([STATE_DOCUMENT_FILENAME, `${STATE_DOCUMENT_FILENAME}.1`, `${STATE_DOCUMENT_FILENAME}.saved`])
      expect(log.lines.map((line) => line.level)).toEqual(["warn"])
      expect(log.lines[0]?.message).toContain("is not a regular file")
    } finally {
      await writer.close()
    }
  })

  test("a commit after the current name went missing keeps the generations it found instead of shifting a hole into them", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    try {
      for (let step = 1; step <= 3; step += 1) {
        await writer.write((document) => withStations(document, [bareStation(`c${step}`)]))
      }
      await rm(stateDocumentGenerationPath(directory, 0))
      await writer.write((document) => withStations(document, [bareStation("c4")]))
      expect((await readGeneration(directory, 0)).document.stations[0]?.id).toBe("c4")
      expect((await readGeneration(directory, 1)).document.stations[0]?.id).toBe("c2")
      expect((await readGeneration(directory, 2)).document.stations[0]?.id).toBe("c1")
      expect(await documentFiles(directory)).toEqual([STATE_DOCUMENT_FILENAME, `${STATE_DOCUMENT_FILENAME}.1`, `${STATE_DOCUMENT_FILENAME}.2`])
    } finally {
      await writer.close()
    }
  })

  test("a bad current document boots from the newest decodable generation, sets the bad ones aside and says which", async () => {
    const directory = await temporaryStateDirectory()
    const first = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    for (let step = 1; step <= 3; step += 1) {
      await first.write((document) => withStations(document, [bareStation(`c${step}`)]))
    }
    await first.close()
    const current = stateDocumentGenerationPath(directory, 0)
    const newest = stateDocumentGenerationPath(directory, 1)
    await writeFile(current, "{ truncated")
    await writeFile(newest, JSON.stringify({ ...JSON.parse(await readFile(newest, "utf8")), surprise: true }))

    const log = recordingLog()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, log, now: () => NOW })
    try {
      expect(writer.current().stations[0]?.id).toBe("c1")
      expect(writer.current().revision).toBe(2)
      expect((await readGeneration(directory, 0)).document).toEqual(writer.current())
      const rejected = [`${current}.rejected-${STAMP}`, `${newest}.rejected-${STAMP}`]
      expect(await readFile(rejected[0]!, "utf8")).toBe("{ truncated")
      expect(log.lines.map((line) => [line.level, line.message])).toEqual([
        ["error", `The state document at ${current} was refused and set aside as ${rejected[0]}.`],
        ["error", `The state document at ${newest} was refused and set aside as ${rejected[1]}.`],
        ["warn", `Booting from the kept state document ${stateDocumentGenerationPath(directory, 2)} (revision 1); set aside: ${rejected.join(", ")}.`],
      ])
      expect(log.lines[1]?.detail).toContain('unknown key "surprise"')
    } finally {
      await writer.close()
    }
  })

  test("a missing current file with kept generations boots from the newest of them", async () => {
    const directory = await temporaryStateDirectory()
    await writeFile(stateDocumentGenerationPath(directory, 2), encodeStateDocumentFile({ ...withStations(emptyStateDocument(), [bareStation("older")]), revision: 4 }, "0.0.1-alpha.1"))
    const log = recordingLog()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log })
    try {
      expect(writer.current().stations[0]?.id).toBe("older")
      expect(log.lines).toEqual([
        { level: "info", message: `Kept the state document written by build 0.0.1-alpha.1 as ${join(directory, `${STATE_DOCUMENT_FILENAME}.before-0.0.1-alpha.1`)}; tend rollback returns to it.` },
        { level: "warn", message: `Booting from the kept state document ${stateDocumentGenerationPath(directory, 2)} (revision 4); set aside: nothing.` },
      ])
      expect((await readGeneration(directory, 0)).document.revision).toBe(5)
      expect(await documentFiles(directory)).toEqual([STATE_DOCUMENT_FILENAME, `${STATE_DOCUMENT_FILENAME}.2`, `${STATE_DOCUMENT_FILENAME}.before-0.0.1-alpha.1`])
    } finally {
      await writer.close()
    }
  })
})

describe("migration at open", () => {
  const oldest = () => `${JSON.stringify({
    revision: 9,
    contexts: [{
      id: "workers", title: "Workers", draw: null, view: null, conditions: [],
      sessions: [bareSession()],
    }],
    archived: [],
    invocations: {},
    retainedInvocations: [],
    inbox: {
      seen: {},
      read: { "needs:x:1": "2026-09-01T00:00:00.000Z" },
      kept: { "needs:x:1": { id: "needs:x:1", kind: "needs", title: "t", what: "w", source: "S", contextId: "workers", at: "2026-09-01T00:00:00.000Z", target: { kind: "page", contextId: "workers" } } },
    },
  }, null, 2)}\n`

  test("the oldest supported document climbs the ladder once: stamped at open, committed under this version, restored as itself next time", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    await writeFile(path, oldest())
    const log = recordingLog()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, log, now: () => NOW, buildId: "0.0.5" })
    try {
      const session = tendiesIn(writer.current())[0]!.session
      expect(session).toMatchObject({ createdAt: new Date(NOW).toISOString(), lastActiveAt: new Date(NOW).toISOString() })
      expect(writer.current().stations[0]!.updatedRevision).toBe(0)
      expect(writer.current()).not.toHaveProperty("inbox")
      expect(writer.current().revision).toBe(10)
      expect(log.lines).toEqual([{
        level: "info",
        message: migrationNote(path, { schemaVersion: 0, writtenBy: undefined, migrations: STATE_DOCUMENT_MIGRATIONS }),
      }])
      const saved = JSON.parse(await readFile(path, "utf8"))
      expect(saved).toMatchObject({ schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.5", revision: 10 })
      expect(await readFile(stateDocumentGenerationPath(directory, 1), "utf8")).toBe(oldest())
    } finally {
      await writer.close()
    }

    const later = recordingLog()
    const reopened = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, log: later, now: () => NOW + 60_000, buildId: "0.0.5" })
    try {
      expect(tendiesIn(reopened.current())[0]!.session.createdAt).toBe(new Date(NOW).toISOString())
      expect(reopened.current().revision).toBe(10)
      expect(later.lines).toEqual([])
    } finally {
      await reopened.close()
    }
  })
})

describe("a document the writerBuild build wrote (#101)", () => {
  const fixture = () => readFile(join(import.meta.dir, "fixtures", "writer-build-before-envelope.json"), "utf8")

  test("opens under a newer build: migrated once, committed under the envelope with this build, the stamp gone", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    await writeFile(path, await fixture())
    const log = recordingLog()
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory: directory, log, now: () => NOW, buildId: "0.0.1-alpha.17" })
    try {
      expect(writer.current().revision).toBe(43)
      expect(tendiesIn(writer.current())[0]!.session.id).toBe("sess-1")
      expect(writer.current()).not.toHaveProperty("writerBuild")
      expect(log.lines).toEqual([
        {
          level: "info",
          message: migrationNote(path, { schemaVersion: 0, writtenBy: "0.0.1-alpha.16", migrations: STATE_DOCUMENT_MIGRATIONS }),
        },
        {
          level: "info",
          message: `Kept the state document written by build 0.0.1-alpha.16 as ${path}.before-0.0.1-alpha.16; tend rollback returns to it.`,
        },
      ])
      const saved = JSON.parse(await readFile(path, "utf8"))
      expect(saved).toMatchObject({ schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "0.0.1-alpha.17", revision: 43 })
      expect(saved).not.toHaveProperty("writerBuild")
      expect((await readdir(directory)).filter((name) => name.includes("rejected"))).toEqual([])
    } finally {
      await writer.close()
    }
  })

  test("refuses to open under an older build, naming both builds, and is left in place — never set aside", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    const legacy = await fixture()
    await writeFile(path, legacy)
    const log = recordingLog()
    await expect(
      openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log, buildId: "0.0.1-alpha.15" }),
    ).rejects.toThrow("last written by build 0.0.1-alpha.16; this build (0.0.1-alpha.15) is older")
    expect(await readFile(path, "utf8")).toBe(legacy)
    expect(await readdir(directory)).toEqual([STATE_DOCUMENT_FILENAME])
    expect(log.lines).toEqual([expect.objectContaining({ level: "error", message: `The state document at ${path} was refused; it stays in place.` })])
  })
})

describe("the writer's build stamp (CS-04, on the CS-05 envelope)", () => {
  const envelopeOnDisk = async (directory: string) =>
    JSON.parse(await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8"))

  test("a committed file records the build that wrote it, beside the schema version", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({
      now: testClock({ startsAt: 1_000_000_000_000 }).now,
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.16",
    })
    const applied = await writer.write((document) =>
      withStations(document, [bareStation("c")]),
    )
    expect("buildId" in applied).toBe(false)
    expect("writerBuild" in applied).toBe(false)
    expect(await envelopeOnDisk(directory)).toMatchObject({
      schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION,
      buildId: "0.0.1-alpha.16",
      revision: 1,
    })
    await writer.close()
  })

  test("a newer build takes over a document an older one wrote", async () => {
    const directory = await temporaryStateDirectory()
    const older = await openStateWriter({
      now: testClock({ startsAt: 1_000_000_000_000 }).now,
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.15",
    })
    await older.write((document) => withStations(document, [bareStation("c")]))
    await older.close()

    const newer = await openStateWriter({
      now: testClock({ startsAt: 1_000_000_000_000 }).now,
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.16",
    })
    expect((await envelopeOnDisk(directory)).buildId).toBe("0.0.1-alpha.15")
    expect(newer.current().stations.map((station) => station.id)).toEqual(["c"])
    await newer.write((document) => document)
    expect((await envelopeOnDisk(directory)).buildId).toBe("0.0.1-alpha.16")
    await newer.close()
  })

  test("an older build refuses to write a document a newer one wrote, naming both, and leaves it in place", async () => {
    const directory = await temporaryStateDirectory()
    const path = join(directory, STATE_DOCUMENT_FILENAME)
    const newer = await openStateWriter({
      now: testClock({ startsAt: 1_000_000_000_000 }).now,
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.16",
    })
    await newer.write((document) => withStations(document, [bareStation("c")]))
    await newer.close()
    const before = await readFile(path, "utf8")

    const log = recordingLog()
    await expect(
      openStateWriter({
        now: testClock({ startsAt: 1_000_000_000_000 }).now,
        scope: runtime.scope("writer"),
        stateDirectory: directory,
        buildId: "0.0.1-alpha.15",
        log,
      }),
    ).rejects.toThrow(
      `The state document at ${path} was refused: ` +
        "The state document was last written by build 0.0.1-alpha.16; " +
        "this build (0.0.1-alpha.15) is older and refuses to write it. " +
        "It was left in place: a newer build wrote it, it is not corrupt. " +
        "Run Tend 0.0.1-alpha.16 or newer, or restore state written by Tend 0.0.1-alpha.15.",
    )
    expect(await readFile(path, "utf8")).toBe(before)
    expect((await readdir(directory)).filter((name) => name.includes("rejected"))).toEqual([])
    expect(log.lines).toEqual([
      expect.objectContaining({ level: "error", message: `The state document at ${path} was refused; it stays in place.` }),
    ])
  })

  test("a document with no stamp opens under any build and is stamped by its next write", async () => {
    const directory = await temporaryStateDirectory()
    await writeFile(
      join(directory, STATE_DOCUMENT_FILENAME),
      JSON.stringify({ ...emptyStateDocument(), revision: 3 }),
    )
    const writer = await openStateWriter({
      now: testClock({ startsAt: 1_000_000_000_000 }).now,
      scope: runtime.scope("writer"),
      stateDirectory: directory,
      buildId: "0.0.1-alpha.2",
    })
    expect(writer.current().revision).toBe(4)
    expect(await envelopeOnDisk(directory)).toMatchObject({ revision: 4, buildId: "0.0.1-alpha.2" })
    await writer.close()
  })
})

describe("write", () => {
  test("a write applies, bumps the revision by one, and answers the applied document", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const applied = await writer.write((document) =>
      withStations(document, [bareStation("c")]),
    )
    expect(applied.revision).toBe(1)
    expect(applied.stations.map((station) => station.id)).toEqual(["c"])
    expect(writer.current()).toEqual(applied)
    await writer.close()
  })

  test("station recency advances only for user-visible station changes", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) =>
      withStations(document, [
        { ...bareStation("a"), sessions: [bareSession()] },
        bareStation("b"),
      ]),
    )
    expect(writer.current().stations.map((station) => station.updatedRevision)).toEqual([
      1, 1,
    ])

    await writer.write((document) =>
      withTendy(document, "sess-1", (session) => ({
        ...session,
        token: "private-two",
        terminalSessionId: "fake-sess-1-replaced",
        launch: { executable: "zsh" },
      })),
    )
    expect(writer.current().stations.map((station) => station.updatedRevision)).toEqual([
      1, 1,
    ])

    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) =>
        station.id === "b" ? { ...station, draw: { stage: "active" } } : station,
      ),
    }))
    expect(writer.current().stations.map((station) => station.updatedRevision)).toEqual([
      1, 3,
    ])

    await writer.write((document) => withRole(document, "sess-1", "b", (session) => session))
    expect(writer.current().stations.map((station) => station.updatedRevision)).toEqual([
      4, 4,
    ])
    await writer.close()
  })

  test("a change to a role's Tendies moves that role's recency alone, and its station comes out anew", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withStations(document, [{ ...bareStation("a"), sessions: [bareSession()] }, bareStation("b")]))
    const first = writer.current()

    await writer.write((document) => withTendy(document, "sess-1", (session) => ({ ...session, displayName: "Worker renamed" })))
    const renamed = writer.current()
    expect(renamed.stations.map((station) => station.updatedRevision)).toEqual([2, 1])
    expect(renamed.stations[0]).not.toBe(first.stations[0])
    expect(renamed.stations[1]).toBe(first.stations[1])

    await writer.write((document) => withTendy(document, "sess-1", (session) => ({ ...session, token: "private-two" })))
    const unseen = writer.current()
    expect(unseen.stations.map((station) => station.updatedRevision)).toEqual([2, 1])
    expect(unseen.stations[0]).not.toBe(renamed.stations[0])
    expect(unseen.stations[1]).toBe(renamed.stations[1])

    await writer.write((document) => withTendyAdded(document, "b", { ...bareSession(), id: "sess-2", callsign: "called-sess-2" }))
    expect(writer.current().stations.map((station) => station.updatedRevision)).toEqual([2, 4])
    expect(writer.current().stations[0]).toBe(unseen.stations[0])

    await writer.write((document) => withoutTendy(document, "sess-2"))
    expect(writer.current().stations.map((station) => station.updatedRevision)).toEqual([2, 5])
    await writer.close()
  })

  test("a write that would leave a Tendy held by a role with no station is refused and applies nothing", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withStations(document, [{ ...bareStation("a"), sessions: [bareSession()] }, bareStation("b")]))
    const standing = writer.current()
    const onDisk = await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8")

    await expect(writer.write((document) => ({ ...document, stations: document.stations.filter((station) => station.id !== "a") })))
      .rejects.toThrow(/the Tendy "sess-1" is held by "a", which has no station/)

    expect(writer.current()).toBe(standing)
    expect(await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8")).toBe(onDisk)
    expect((await writer.write((document) => withRole(document, "sess-1", "b", (session) => session))).revision).toBe(standing.revision + 1)
    await writer.close()
  })

  test("a station's request counts are part of what the board observes, so they move its recency", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withStations(document, [bareStation("a"), bareStation("b")]))
    const pending = {
      id: "r-1",
      from: { kind: "station" as const, stationId: "a" },
      to: "b",
      kind: "errand",
      input: null,
      openedAt: "2026-09-23T10:00:00.000Z",
      openedRevision: 2,
      outcome: { state: "pending" as const },
    }
    await writer.write((document) => ({ ...document, requests: [pending] }))
    expect(writer.current().stations.map((station) => station.updatedRevision)).toEqual([2, 2])
    await writer.write((document) => ({
      ...document,
      requests: [{ ...pending, outcome: { state: "settled", result: 1, at: "2026-09-23T10:01:00.000Z" } }],
    }))
    expect(writer.current().stations.map((station) => station.updatedRevision)).toEqual([3, 3])
    await writer.write((document) => ({ ...document, requests: [] }))
    expect(writer.current().stations.map((station) => station.updatedRevision)).toEqual([3, 3])
    await writer.close()
  })

  test("JSON-equivalent opaque draws keep their recency across restore", async () => {
    const directory = await temporaryStateDirectory()
    const first = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await first.write((document) =>
      withStations(document, [
        {
          ...bareStation("c"),
          draw: { stage: "active", detail: { one: 1, two: 2 } },
        },
      ]),
    )
    await first.close()

    const restored = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const nullPrototypeDetail = Object.assign(Object.create(null), {
      two: 2,
      one: 1,
    })
    const nullPrototypeDraw = Object.assign(Object.create(null), {
      detail: nullPrototypeDetail,
      stage: "active",
    })
    await restored.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        draw: nullPrototypeDraw,
      })),
    }))

    expect(restored.current().stations[0]?.updatedRevision).toBe(1)
    await restored.close()
  })

  test("a resolved write is on disk — accept means committed", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withStations(document, [bareStation("c")]))
    const onDisk = JSON.parse(
      await readFile(join(directory, STATE_DOCUMENT_FILENAME), "utf8"),
    )
    expect(onDisk.revision).toBe(1)
    expect(onDisk.stations[0].id).toBe("c")
    await writer.close()
  })

  test("state replacement is private and never follows an abandoned predictable temp symlink", async () => {
    const directory = await temporaryStateDirectory()
    const outside = join(directory, "unrelated")
    await writeFile(outside, "keep me")
    await symlink(outside, join(directory, `${STATE_DOCUMENT_FILENAME}.tmp`))
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withStations(document, [bareStation("c")]))
    expect(await readFile(outside, "utf8")).toBe("keep me")
    expect((await lstat(join(directory, STATE_DOCUMENT_FILENAME))).mode & 0o777).toBe(0o600)
    await writer.close()
  })

  test("the revision is the writer's to bump — an update cannot fake one", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const applied = await writer.write((document) => ({
      ...document,
      revision: 999,
    }))
    expect(applied.revision).toBe(1)
    await writer.close()
  })

  test("an update can derive the revision that its serialized write will accept", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    let serializedRevision = -1
    let derivedRevision = -1

    const applied = await writer.write((document) => {
      serializedRevision = document.revision
      derivedRevision = document.revision + 1
      return withStations(document, [bareStation("c")])
    })

    expect(serializedRevision).toBe(0)
    expect(derivedRevision).toBe(1)
    expect(applied.revision).toBe(derivedRevision)
    expect(writer.current()).toBe(applied)
    await writer.close()
  })

  test("concurrent writes apply one at a time, in call order", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const writes = Array.from({ length: 10 }, (_, index) =>
      writer.write((document) => withStationAdded(document, bareStation(`c${index}`))),
    )
    const results = await Promise.all(writes)
    expect(results.map((document) => document.revision)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ])
    expect(writer.current().stations.map((station) => station.id)).toEqual([
      "c0",
      "c1",
      "c2",
      "c3",
      "c4",
      "c5",
      "c6",
      "c7",
      "c8",
      "c9",
    ])
    await writer.close()
  })

  test("a conditional no-op is serialized without persistence or revision churn", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withStations(document, [bareStation("c")]))
    const standing = writer.current()

    const answered = await writer.writeIfChanged(() => undefined)

    expect(answered).toBe(standing)
    expect(writer.current().revision).toBe(standing.revision)
    await writer.close()
  })

  test("the current document is immutable — mutation throws", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withStations(document, [bareStation("c")]))
    const document = writer.current()
    expect(() => {
      ;(document.stations as StationRecord[]).push(document.stations[0]!)
    }).toThrow(TypeError)
    expect(() => {
      ;(document.stations[0] as { title: string }).title = "mutated"
    }).toThrow(TypeError)
    await writer.close()
  })

  test("a throwing update rejects that write and applies nothing", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await expect(
      writer.write(() => {
        throw new Error("The update could not decide.")
      }),
    ).rejects.toThrow("The update could not decide.")
    const applied = await writer.write((document) =>
      withStations(document, [bareStation("after")]),
    )
    expect(applied.revision).toBe(1)
    await writer.close()
  })

  test("a write after close is refused speakably", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.close()
    await expect(
      writer.write((document) => document),
    ).rejects.toThrow(/closed/)
  })

  test("persistence leaves no temporary files behind", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => withStations(document, [bareStation("c")]))
    await writer.close()
    expect((await readdir(directory)).sort()).toEqual([STATE_DOCUMENT_FILENAME, STATE_PARTS_DIRECTORY])
    expect((await readdir(join(directory, STATE_PARTS_DIRECTORY))).filter((name) => name.endsWith(".tmp"))).toEqual([])
  })

  test("a publication handoff defect cannot reject or hide an accepted write", async () => {
    const directory = await temporaryStateDirectory()
    const failures: unknown[] = []
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
      stateDirectory: directory,
      onPublicationFailure: (error) => failures.push(error),
    })
    const seen: number[] = []
    writer.subscribe((document) => seen.push(document.revision))

    const applied = await writer.write(
      (document) => withStations(document, [bareStation("c")]),
      () => {
        throw new Error("activation handoff defect")
      },
    )

    expect(applied.revision).toBe(1)
    expect(writer.current()).toEqual(applied)
    expect(seen).toEqual([1])
    expect(failures).toHaveLength(1)
    expect((failures[0] as Error).message).toBe("activation handoff defect")
    await writer.close()
  })
})

describe("subscribe", () => {
  test("a subscriber sees every committed document, in order", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const seen: number[] = []
    const unsubscribe = writer.subscribe((document) => {
      seen.push(document.revision)
    })
    await writer.write((document) => withStations(document, [bareStation("a")]))
    await writer.write((document) => withStations(document, [bareStation("b")]))
    expect(seen).toEqual([1, 2])
    unsubscribe()
    await writer.write((document) => withStations(document, [bareStation("c")]))
    expect(seen).toEqual([1, 2])
    await writer.close()
  })
})

describe("subscribe isolation", () => {
  test("a throwing listener neither rejects the committed write nor starves the rest", async () => {
    const directory = await temporaryStateDirectory()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    const seen: number[] = []
    writer.subscribe(() => {
      throw new Error("a broken subscriber")
    })
    writer.subscribe((document) => {
      seen.push(document.revision)
    })
    const applied = await writer.write((document) =>
      withStations(document, [bareStation("c")]),
    )
    expect(applied.revision).toBe(1)
    expect(seen).toEqual([1])
    await writer.close()
  })
})

describe("restore", () => {
  test("a replacement writer restores the document — the board survives retirement, draws included", async () => {
    const directory = await temporaryStateDirectory()
    const first = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await first.write((document) =>
      withStations(document, [
        { ...bareStation("c"), draw: { survives: true } },
      ]),
    )
    await first.close()

    const second = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    expect(second.current().revision).toBe(1)
    expect(second.current().stations[0].draw).toEqual({ survives: true })

    const applied = await second.write((document) => document)
    expect(applied.revision).toBe(2)
    await second.close()
  })
})

test("an undefined publication failure is reported after all subscribers see the accepted revision", async () => {
  const failures: unknown[] = []
  const seen: number[] = []
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: await temporaryStateDirectory(), onPublicationFailure: error => { failures.push(error) } })
  writer.subscribe(document => { seen.push(document.revision) })
  const accepted = writer.write(document => document, () => { throw undefined })
  await writer.close()
  expect((await accepted).revision).toBe(1)
  expect(seen).toEqual([1])
  expect(failures).toHaveLength(1)
  expect(failures[0]).toBeUndefined()
})

describe("the main-thread names of a state write", () => {
  const watched = () => {
    let now = 0
    let beat: (() => void) | null = null
    const warnings: string[] = []
    const watch = watchMainThread({
      clock: { now: () => now, setTimeout: (callback) => { beat = callback; return callback }, clearTimeout: () => { beat = null } },
      warn: (line) => warnings.push(line),
      sampler: NOT_SAMPLED,
      heapBytes: () => 0, nextTurn: async () => {}, cpuMs: () => 0,
    })
    return {
      watch,
      warnings,
      hold: (ms: number) => { now += ms },
      beatAfter: (ms: number) => { now += ms; const fire = beat; beat = null; fire?.() },
    }
  }

  test("an update and a subscriber that hold the thread past a second are each named in the blocked warning", async () => {
    const { watch, warnings, hold, beatAfter } = watched()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: await temporaryStateDirectory(), mainThread: watch })
    writer.subscribe(() => { hold(1_300) })
    await writer.write((document) => { hold(1_100); return document })
    beatAfter(250)
    expect(warnings).toEqual(["[tend] the main thread was blocked for 2400 ms while the state document subscribers (1300 ms), the state document write (1100 ms) ran; no frame was sampled."])
    await writer.close()
    watch.stop()
  })
})

describe("a devbox-sized state document", () => {
  const sessionOf = (id: string, alive: boolean) => ({
    ...bareSession(),
    id,
    callsign: `called-${id}`,
    displayName: `Session ${id}`,
    alive,
    terminalSessionId: `fake-${id}`,
    launch: { executable: "sh", args: Array.from({ length: 40 }, (_, index) => `--setting-${String(index)}=${"x".repeat(80)}`) },
  })

  test("a write after start-up, with no part written yet this run, holds the main thread under 50 ms", async () => {
    const stateDirectory = await temporaryStateDirectory()
    const first = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory })
    const stations: StationRecord[] = Array.from({ length: 12 }, (_, at) => ({
      ...bareStation(`station-${String(at)}`),
      draw: { rows: Array.from({ length: 400 }, (_, row) => ({ row, text: "y".repeat(100) })) },
      sessions: Array.from({ length: 4 }, (_, index) => sessionOf(`live-${String(at)}-${String(index)}`, true)),
    }))
    const archived = Array.from({ length: 1_900 }, (_, index) => ({
      stationId: "station-0",
      archivedAt: new Date(1_794_000_000_000 + index * 60_000).toISOString(),
      session: sessionOf(`archived-${String(index)}`, false),
    }))
    await first.write((document) => ({ ...document, stations, archived }))
    expect(JSON.stringify(first.current()).length).toBeGreaterThan(8_000_000)
    await first.close()

    const watch = watchMainThread({ clock: realClock, warn: () => {}, sampler: NOT_SAMPLED, heapBytes: () => 0, nextTurn: () => new Promise((resolve) => setImmediate(resolve)), cpuMs: () => 0 })
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory, mainThread: watch })
    await writer.write((document) => ({ ...document, stations: document.stations.map((station, at) => at === 0 ? { ...station, draw: { rows: [] } } : station) }))
    await writer.write((document) => ({ ...document, archived: [...document.archived, { ...document.archived[0]!, session: sessionOf("archived-new", false) }] }))
    expect(watch.overBudget()).toEqual(new Map())
    await writer.close()
    watch.stop()
  }, 30_000)
})
