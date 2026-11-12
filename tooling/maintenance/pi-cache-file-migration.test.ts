import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import { mkdtemp, mkdir, lstat, readFile, rm, writeFile, chmod, link } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"

import type { SessionRecord, StateDocument } from "../../apps/daemon/src/state/state-document"
import { stateDocumentOf, stationRecordOf } from "../../apps/daemon/src/test-support/documents"
import { tendiesOfRole, withTendy, withTendyAdded } from "../../apps/daemon/src/state/tendies"
import { encodeStateDocumentFile, NO_ADDED_ACCOUNTS, restoreStateDocument } from "../../apps/daemon/src/state/state-document-version"
import { digestStationTransferBytes } from "../../apps/daemon/src/stations/station-transfer"
import { applyOfflinePiCacheMigration, inspectOfflinePiCacheMigration, requireBoundedReceipt } from "./pi-cache-file-migration-offline"
import { planPiCacheFileMigration, planPiCacheFileMigrationAtHash, type PiCacheFileMigrationIntent } from "./pi-cache-file-migration"
import { proveNoOrphanPiChildren } from "./migrate-pi-cache-file"

const hash = (value: string): string => createHash("sha256").update(value).digest("hex")
const oldSource = "old model discovery with fetch"
const newSource = "cache-only model discovery"
const other = hash("worker guidance")

const raw = (id: string, program: string, files?: Record<string, string>): SessionRecord => ({
  id, callsign: `called-${id}`, identityRevision: 0, displayName: id, alive: false, machine: "brian_theoai_ai@dev-brian", terminal: "pi", terminalSessionId: null,
  token: "kept", launch: { executable: "/bin/sh", args: ["-c", "old shell template", "tend-shell-pi", `/state/conversations/${id}.jsonl`], cwd: "/work", env: {} },
  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program, sessionFile: `/state/conversations/${id}.jsonl`, ...(files === undefined ? {} : { files }),
    summary: { status: "exited", revision: 3, epoch: 7, pendingRequests: 0 }, draft: "unsent" },
})

const fixture = (): StateDocument => stateDocumentOf({
  revision: 11,
  stations: [
    { ...stationRecordOf("workers", { title: "Workers", agent: "pi", updatedRevision: 11 }),
      sessions: [raw("sess-worker", "pi", { "litellm-models.js": hash(oldSource), "worker.md": other }), raw("sess-missing", "devbox-pi")] },
    { ...stationRecordOf("prs", { title: "PRs", agent: "pi", updatedRevision: 10 }), sessions: [] },
  ],
  archived: [{ stationId: "prs", session: {
    ...raw("sess-archived", "pi", { "litellm-models.js": hash(oldSource) }),
    launch: { kind: "configured-agent", cwd: "/work" },
    run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir: "/state/conversations/sess-archived", files: { "litellm-models.js": hash(oldSource) },
      summary: { status: "exited", revision: 2, epoch: 4, pendingRequests: 0 } },
  } as SessionRecord }],
})

const intent: PiCacheFileMigrationIntent = {
  targetSource: newSource,
  expected: [
    { place: "live", stationId: "workers", oldHash: hash(oldSource), count: 1 },
    { place: "archived", stationId: "prs", oldHash: hash(oldSource), count: 1 },
  ],
  rawScripts: [{ sha256: hash("old shell template"), count: 1 }],
  skippedOldIds: [{ stationId: "workers", id: "sess-missing", program: "devbox-pi", epoch: 7 }],
}
const plan = (document: StateDocument, selected = intent) => planPiCacheFileMigrationAtHash(document, selected, hash(newSource), Buffer.byteLength(newSource), hash(oldSource))

test("cache-only staging plan changes only the pinned Pi source digest and keeps session identity/history/mail/launch", () => {
  const before = fixture()
  const planned = plan(before)
  expect(planned.count).toBe(2)
  expect(planned.targetHash).toBe(hash(newSource))
  expect(planned.document.revision).toBe(12)
  const worker = tendiesOfRole(planned.document, "workers")[0]!
  expect(worker.launch).toMatchObject({ executable: "/dev/null/tend-pi-station-required", args: [], cwd: "/work", env: {} })
  expect(planned.entries[0]!.oldLaunchSha256).toBe(hash(JSON.stringify(tendiesOfRole(before, "workers")[0]!.launch)))
  expect(planned.entries[0]!.newLaunchSha256).toBe(hash(JSON.stringify(worker.launch)))
  expect(planned.entries[0]!.oldLaunch).toEqual(tendiesOfRole(before, "workers")[0]!.launch)
  expect(planned.entries[0]!.newLaunch).toEqual(worker.launch)
  expect(worker.run).toMatchObject({ program: "pi", sessionFile: "/state/conversations/sess-worker.jsonl", draft: "unsent",
    files: { "litellm-models.js": hash(newSource), "worker.md": other }, summary: { epoch: 7 } })
  expect(tendiesOfRole(planned.document, "workers")[1]).toEqual(tendiesOfRole(before, "workers")[1])
  expect(planned.document.archived[0]!.session.launch).toEqual(before.archived[0]!.session.launch)
  expect(planned.document.archived[0]!.session.run).toMatchObject({ files: { "litellm-models.js": hash(newSource) }, summary: { epoch: 4 } })
  expect(planned.entries.map((entry) => entry.id)).toEqual(["sess-worker", "sess-archived"])
})

test("cache migration refuses old digest/count drift, unknown raw launch and Day source", () => {
  const before = fixture()
  expect(() => plan(before, { ...intent, expected: [] })).toThrow(/inventory/)
  expect(() => plan(before, { ...intent, rawScripts: [] })).toThrow(/raw launch/)
  const day = { ...before, archived: [...before.archived, { stationId: "day", session: raw("sess-day", "pi", { "litellm-models.js": hash(oldSource) }) }] }
  expect(() => plan(day, intent)).toThrow(/Day|unreviewed station/)
  const poisoned = withTendy(fixture(), "sess-missing", (session) => ({ ...session,
    launch: { executable: "/bin/sh", args: ["-c", "old shell template", "tend-shell-pi", "litellm-models.js"] } } as SessionRecord))
  expect(() => plan(poisoned, intent)).toThrow(/skipped|old source/)
  const alreadyNew = withTendyAdded(fixture(), "workers", { ...raw("sess-fresh", "pi", { "litellm-models.js": hash(newSource) }),
    launch: { executable: "/bin/sh", args: ["-c", hash(oldSource), "tend-shell-pi"] } } as SessionRecord)
  expect(() => plan(alreadyNew, intent)).toThrow(/still names the old source/)
  expect(() => planPiCacheFileMigration(before, intent)).toThrow(/reviewed bytes/)
})

test("stopped-service proof distinguishes Pi writers from surviving shells without reading protected environments", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pi-proc-test-"))
  const identity = await lstat(root)
  await writeFile(join(root, ".test-owner"), "pi-proc-fixture", { mode: 0o600 })
  try {
    const home = join(root, String(process.pid + 1_000))
    await mkdir(home, { mode: 0o700 })
    const environment = join(home, "environ"), command = join(home, "cmdline")
    await writeFile(environment, "PATH=/bin\0")
    await writeFile(command, "opencode\0--continue\0")
    await expect(proveNoOrphanPiChildren(root)).resolves.toBeUndefined()
    await writeFile(environment, "PATH=/bin\0TEND_SOCKET=/tmp/tend-test.sock\0TEND_SESSION_TOKEN=private\0")
    await chmod(environment, 0o000)
    await expect(proveNoOrphanPiChildren(root)).resolves.toBeUndefined()
    await writeFile(command, "/usr/lib/systemd/systemd\0--user\0")
    await expect(proveNoOrphanPiChildren(root)).resolves.toBeUndefined()
    await writeFile(command, "pi\0--mode\0rpc\0--session\0saved.jsonl\0")
    await expect(proveNoOrphanPiChildren(root)).rejects.toThrow(/Pi writer/)
    await writeFile(command, "/bin/sh\0-c\0exec pi --mode rpc --session saved.jsonl\0tend-shell-pi\0")
    await expect(proveNoOrphanPiChildren(root)).rejects.toThrow(/Pi writer/)
    await writeFile(command, `node\0${hash("old model discovery with fetch")}-litellm-models.js\0`)
    await expect(proveNoOrphanPiChildren(root)).rejects.toThrow(/retired extension/)
    await writeFile(command, "")
    await writeFile(join(home, "status"), "State:\tS (sleeping)\n")
    await expect(proveNoOrphanPiChildren(root)).rejects.toThrow(/no readable command line/)
    await writeFile(join(home, "status"), "State:\tZ (zombie)\n")
    await expect(proveNoOrphanPiChildren(root)).resolves.toBeUndefined()
    await writeFile(command, "bash\0--login\0")
    if (process.getuid?.() !== 0) {
      await chmod(command, 0o000)
      await expect(proveNoOrphanPiChildren(root)).rejects.toThrow(/EACCES|permission denied/)
    }
  } finally {
    const after = await lstat(root)
    if (after.dev !== identity.dev || after.ino !== identity.ino || await readFile(join(root, ".test-owner"), "utf8") !== "pi-proc-fixture" ||
      !root.startsWith(`${tmpdir()}/tend-pi-proc-test-`)) throw new Error("The Pi process fixture cleanup identity changed.")
    await rm(root, { recursive: true, force: false })
  }
})

test("stopped cache migration backs up first, stages new immutable source, and leaves transcripts and old files intact", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pi-cache-test-"))
  const identity = await lstat(root)
  await writeFile(join(root, ".test-owner"), "pi-cache-fixture", { mode: 0o600 })
  try {
    const stateDirectory = join(root, "state"), conversations = join(stateDirectory, "conversations")
    await mkdir(conversations, { recursive: true, mode: 0o700 })
    await mkdir(join(stateDirectory, "hosted-stations"), { mode: 0o700 })
    const standing = fixture()
    const workerTranscript = join(conversations, "2026-09-16T19-40-38-252Z_01a0abbc-47ec-77ec-8699-0e3f5753f803.jsonl")
    ;(tendiesOfRole(standing, "workers")[0]!.run as { sessionFile: string }).sessionFile = workerTranscript
    const longScript = "x".repeat(1_100_000)
    const relaunched = withTendy(standing, "sess-worker", (session) => ({ ...session,
      launch: { executable: "/bin/sh", args: ["-c", longScript, "tend-shell-pi", workerTranscript], cwd: "/work", env: {} } } as SessionRecord))
    const longIntent = { ...intent, rawScripts: [{ sha256: hash(longScript), count: 1 }] }
    const fresh = raw("sess-fresh", "pi", { "litellm-models.js": hash(newSource) })
    ;(fresh.run as { sessionFile: string }).sessionFile = join(conversations, "sess-fresh.jsonl")
    const old = withTendyAdded(relaunched, "workers", fresh)
    ;(old.archived[0]!.session.run as { stateDir: string }).stateDir = join(conversations, "sess-archived")
    const transcript = "saved user row\nsaved agent row\n"
    await writeFile(workerTranscript, transcript, { mode: 0o600 })
    await chmod(workerTranscript, 0o644)
    await mkdir(join(conversations, "sess-archived"), { mode: 0o700 })
    await writeFile(join(conversations, "sess-archived", "session.jsonl"), transcript, { mode: 0o600 })
    for (const id of ["sess-worker", "sess-archived"]) {
      const directory = join(conversations, `${id}.launch-files`)
      await mkdir(directory, { mode: 0o700 })
      await writeFile(join(directory, `${hash(oldSource)}-litellm-models.js`), oldSource, { mode: 0o600 })
    }
    await writeFile(join(conversations, "sess-worker.launch-files", `${other}-worker.md`), "worker guidance", { mode: 0o600 })
    const sourceText = "cache-only authored source"
    const transferDigest = digestStationTransferBytes([{ path: "lib/litellm-model-discovery.ts", bytes: Buffer.from(sourceText) }])
    for (const stationId of ["workers", "prs", "retrospective"]) {
      const directory = join(stateDirectory, "hosted-stations", stationId)
      await mkdir(join(directory, "lib"), { recursive: true, mode: 0o700 })
      await writeFile(join(directory, "lib", "litellm-model-discovery.ts"), sourceText, { mode: 0o600 })
      await writeFile(join(directory, ".tend-host.json"), JSON.stringify({ version: 1, machineId: "brian_theoai_ai@dev-brian", stationId,
        fingerprint: "a".repeat(64), transferDigest, activatedRevision: 11,
        ...(stationId === "workers" ? { sourceEntries: "x".repeat(30 * 1024) } : {}) }), { mode: 0o600 })
    }
    const buildId = "0.0.1-alpha.48", encoded = encodeStateDocumentFile(old, buildId)
    await writeFile(join(stateDirectory, "state-document.json"), encoded, { mode: 0o600 })
    let stopped = 0
    const input = { stateDirectory, expectedBuildId: buildId, expectedStateSha256: hash(encoded), expectedMachineId: "brian_theoai_ai@dev-brian",
      intent: longIntent, activeSources: Object.fromEntries(["workers", "prs", "retrospective"].map((stationId) => [stationId, { fingerprint: "a".repeat(64), transferDigest }])),
      proveStopped: async () => { stopped += 1 }, testHashes: { target: hash(newSource), bytes: Buffer.byteLength(newSource), old: hash(oldSource) },
      testActiveSource: { sha256: hash(sourceText), bytes: Buffer.byteLength(sourceText) } }
    await expect(inspectOfflinePiCacheMigration(input)).rejects.toThrow(/sess-fresh[.]jsonl/)
    await writeFile(join(conversations, "sess-fresh.jsonl"), transcript, { mode: 0o600 })
    await mkdir(join(conversations, "sess-fresh.launch-files"), { mode: 0o700 })
    await writeFile(join(conversations, "sess-fresh.launch-files", `${hash(newSource)}-litellm-models.js`), newSource, { mode: 0o600 })
    const workerManifestPath = join(stateDirectory, "hosted-stations", "workers", ".tend-host.json")
    const workerManifest = await readFile(workerManifestPath, "utf8")
    expect(Buffer.byteLength(workerManifest)).toBeGreaterThan(16 * 1024)
    await writeFile(workerManifestPath, JSON.stringify({ ...JSON.parse(workerManifest), sourceEntries: "x".repeat(64 * 1024) }))
    await expect(inspectOfflinePiCacheMigration(input)).rejects.toThrow(/unsafe/)
    await writeFile(workerManifestPath, "{malformed")
    await expect(inspectOfflinePiCacheMigration(input)).rejects.toThrow(SyntaxError)
    await writeFile(workerManifestPath, workerManifest)
    const reviewed = await inspectOfflinePiCacheMigration(input)
    expect(reviewed.plan.count).toBe(2)
    expect(reviewed.receiptBytes).toBeGreaterThan(1024 * 1024)
    expect(await readFile(join(stateDirectory, "state-document.json"), "utf8")).toBe(encoded)
    const partialStage = join(conversations, "sess-worker.launch-files", `.incoming-${hash(newSource)}-litellm-models.js`)
    await writeFile(partialStage, "truncated stage", { mode: 0o600 })
    const linkedStage = join(conversations, "sess-archived.launch-files", `.incoming-${hash(newSource)}-litellm-models.js`)
    const linkedFinal = join(conversations, "sess-archived.launch-files", `${hash(newSource)}-litellm-models.js`)
    await writeFile(linkedStage, newSource, { mode: 0o600 })
    await link(linkedStage, linkedFinal)
    const incompleteBackup = join(root, "incomplete-backup")
    await mkdir(incompleteBackup, { mode: 0o700 })
    await expect(applyOfflinePiCacheMigration({ ...input, backupDirectory: incompleteBackup })).rejects.toThrow(/fresh backup path/)
    expect(await readFile(join(stateDirectory, "state-document.json"), "utf8")).toBe(encoded)
    const backupDirectory = join(root, "backup")
    await expect(applyOfflinePiCacheMigration({ ...input, backupDirectory,
      saveDocument: async () => { throw new Error("injected state write refusal") },
    })).rejects.toThrow(/injected state write refusal/)
    expect(await readFile(join(stateDirectory, "state-document.json"), "utf8")).toBe(encoded)
    expect(await readFile(join(backupDirectory, "state", "state-document.json"), "utf8")).toBe(encoded)
    const result = await applyOfflinePiCacheMigration({ ...input, backupDirectory })
    expect(result.status).toBe("migrated")
    expect(result.receipt.count).toBe(2)
    expect(requireBoundedReceipt(result.receipt)).toBe(reviewed.receiptBytes)
    expect(() => requireBoundedReceipt({ ...result.receipt, entries: [{ ...result.receipt.entries[0]!,
      oldLaunch: { executable: "/bin/sh", args: ["-c", "x".repeat(8 * 1024 * 1024)] } }] })).toThrow(/8 MiB/)
    expect(await readFile(join(backupDirectory, "state", "state-document.json"), "utf8")).toBe(encoded)
    expect(await readFile(workerTranscript, "utf8")).toBe(transcript)
    expect(await readFile(join(conversations, "sess-worker.launch-files", `${hash(oldSource)}-litellm-models.js`), "utf8")).toBe(oldSource)
    expect(await readFile(join(conversations, "sess-worker.launch-files", `${hash(newSource)}-litellm-models.js`), "utf8")).toBe(newSource)
    expect((await lstat(join(conversations, "sess-worker.launch-files", `${hash(newSource)}-litellm-models.js`))).nlink).toBe(1)
    expect((await lstat(linkedFinal)).nlink).toBe(1)
    const updated = restoreStateDocument(JSON.parse(await readFile(join(stateDirectory, "state-document.json"), "utf8")), { buildId, now: Date.now(), homeAccounts: NO_ADDED_ACCOUNTS }).document
    expect(tendiesOfRole(updated, "workers")[0]!.launch).toMatchObject({ executable: "/dev/null/tend-pi-station-required", args: [] })
    expect(tendiesOfRole(updated, "workers")[0]!.run).toMatchObject({ files: { "litellm-models.js": hash(newSource), "worker.md": other } })
    expect((await applyOfflinePiCacheMigration({ ...input, backupDirectory })).status).toBe("already-migrated")
    expect(stopped).toBeGreaterThan(2)
  } finally {
    const after = await lstat(root)
    if (after.dev !== identity.dev || after.ino !== identity.ino || await readFile(join(root, ".test-owner"), "utf8") !== "pi-cache-fixture" ||
      !root.startsWith(`${tmpdir()}/tend-pi-cache-test-`)) throw new Error("The cache fixture cleanup identity changed.")
    await rm(root, { recursive: true, force: false })
  }
})
