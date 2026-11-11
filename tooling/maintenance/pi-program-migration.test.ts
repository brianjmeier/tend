import { expect, test } from "bun:test"
import { mkdtemp, mkdir, readFile, writeFile, lstat, rm, unlink, chmod, truncate, rmdir } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { createHash, randomUUID } from "node:crypto"

import { emptyStateDocument, type SessionRecord, type StateDocument } from "../../apps/daemon/src/state/state-document"
import { encodeStateDocumentFile, NO_ADDED_ACCOUNTS, restoreStateDocument } from "../../apps/daemon/src/state/state-document-version"
import { digestStationTransferBytes } from "../../apps/daemon/src/stations/station-transfer"
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import { applyOfflinePiMigration, inspectOfflinePiMigration } from "./pi-program-migration-offline"
import { planPiProgramMigration, type PiMigrationIntent } from "./pi-program-migration"
import { parsePiMigrationPlan } from "./migrate-pi-programs"

test("the stopped-state operator plan accepts the canonical devbox machine id", () => {
  const plan = {
    version: 1,
    buildId: TEND_BUILD_ID,
    machineId: "brian_theoai_ai@dev-brian",
    stateSha256: "a".repeat(64),
    expected: [],
    interrupted: [],
    skipMissing: [],
    activeSources: {},
  }
  expect(parsePiMigrationPlan(Buffer.from(JSON.stringify(plan))).machineId).toBe(plan.machineId)
})

const session = (id: string, program: string, over: Partial<SessionRecord> = {}): SessionRecord => ({
  id, callsign: `called-${id}`, identityRevision: 0, displayName: id, alive: false, machine: "brian@dev-brian", terminal: "pi", terminalSessionId: null,
  token: "kept-token", launch: { executable: "/bin/sh", args: ["-c", "old shell", "/old/session.jsonl"] },
  card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: { kind: "conversation", keepAlive: false, rest: { kind: "none" }, program, sessionFile: `/state/conversations/${id}.jsonl`, summary: { status: "exited", revision: 2, epoch: 7, pendingRequests: 0 }, draft: "unsent words" },
  ...over,
} as SessionRecord)

const fixture = (): StateDocument => ({
  ...emptyStateDocument(), revision: 9,
  stations: [
    { id: "workers", title: "Workers", agent: "pi", updatedRevision: 8, draw: null, view: null, conditions: [], sessions: [
      session("sess-legacy", "devbox-pi", { run: { kind: "conversation", keepAlive: false, program: "devbox-pi", sessionFile: "/state/conversations/sess-legacy.jsonl", summary: { status: "exited", revision: 2, epoch: 7, pendingRequests: 0 }, draft: "unsent words", rest: { kind: "released" as const }, interruptedTurn: { kind: "shutdown", epoch: 7, observedAt: "2026-09-25T18:00:00.000Z" } } }),
      session("sess-current", "pi"),
    ] },
    { id: "prs", title: "PRs", agent: "pi", updatedRevision: 7, draw: null, view: null, conditions: [], sessions: [] },
  ],
  archived: [{ stationId: "prs", session: session("sess-archived", "shell-pi", { run: { kind: "conversation", keepAlive: false, program: "shell-pi", sessionFile: "/state/conversations/sess-archived.jsonl", summary: { status: "exited", revision: 2, epoch: 7, pendingRequests: 0 }, draft: "unsent words", rest: { kind: "released" as const } } }) }],
})

const intent: PiMigrationIntent = {
  expected: [
    { place: "live", stationId: "workers", from: "devbox-pi", count: 1 },
    { place: "archived", stationId: "prs", from: "shell-pi", count: 1 },
  ],
  interrupted: [{ stationId: "workers", id: "sess-legacy", epoch: 7 }],
  targetFiles: { workers: { "worker.md": "new guidance" }, prs: { "litellm.js": "new discovery" } },
}

test("offline Pi migration rekeys live and archived records only after authored Pi source activation", () => {
  const before = fixture()
  const migrated = planPiProgramMigration(before, intent)
  const live = migrated.document.stations[0]!.sessions[0]!
  const archived = migrated.document.archived[0]!.session
  expect(migrated.count).toBe(2)
  expect(migrated.document.revision).toBe(10)
  expect(live.id).toBe("sess-legacy")
  expect(live.launch).toEqual(before.stations[0]!.sessions[0]!.launch)
  expect(live.run).toMatchObject({ program: "pi", sessionFile: "/state/conversations/sess-legacy.jsonl", draft: "unsent words", interruptedTurn: { kind: "shutdown", epoch: 7 } })
  expect(live.run).toMatchObject({ rest: { kind: "none" } })
  expect(live.run?.kind === "conversation" ? live.run.files?.["worker.md"] : undefined).toMatch(/^[0-9a-f]{64}$/)
  expect(migrated.deferredRevives).toEqual([{ stationId: "workers", id: "sess-legacy", epoch: 7, interruptedThisCutover: true }])
  expect(migrated.document.stations[0]!.sessions[1]).toEqual(before.stations[0]!.sessions[1])
  expect(archived.id).toBe("sess-archived")
  expect(archived.run).toMatchObject({ program: "pi", sessionFile: "/state/conversations/sess-archived.jsonl", draft: "unsent words" })
  expect(archived.run).toMatchObject({ rest: { kind: "released" } })
  expect(migrated.document.archived[0]!.stationId).toBe("prs")
})

test("offline Pi migration refuses unexpected counts or live children, and retains older auto-revive intent in its receipt", () => {
  const before = fixture()
  expect(() => planPiProgramMigration(before, { ...intent, expected: [] })).toThrow(/inventory/)
  const active = { ...before, stations: before.stations.map((station) => station.id === "workers" ? { ...station, sessions: station.sessions.map((entry) => entry.id === "sess-legacy" ? { ...entry, alive: true } : entry) } : station) }
  expect(() => planPiProgramMigration(active, intent)).toThrow(/alive/)
  expect(planPiProgramMigration(before, { ...intent, interrupted: [] }).deferredRevives).toEqual([
    { stationId: "workers", id: "sess-legacy", epoch: 7, interruptedThisCutover: false },
  ])
})

test("migration refuses a station that still declares the old program", () => {
  const before = fixture()
  const old = { ...before, stations: before.stations.map((station) => station.id === "workers" ? { ...station, agent: "shell-pi" } : station) }
  expect(() => planPiProgramMigration(old, intent)).toThrow(/authored Pi source/)
})

test("the blocked legacy Worker keeps its exact transcript locator and prior revival intent", () => {
  const before = fixture()
  const old = before.stations[0]!.sessions[0]!
  const blocked: SessionRecord = {
    ...old, id: "sess-38d2dea1-7c3c", callsign: "called-sess-38d2dea1-7c3c", launch: { executable: "/bin/sh", args: ["-c", "old devbox-pi", "/state/conversations/sess-38d2dea1-7c3c.jsonl"] },
    run: { kind: "conversation", keepAlive: false, program: "devbox-pi", sessionFile: "/state/conversations/sess-38d2dea1-7c3c.jsonl",
      files: { "brian-worker-boards.md": "a".repeat(64), "brian-worker-monitors.md": "b".repeat(64) },
      summary: { status: "exited", revision: 8, epoch: 23, pendingRequests: 0 }, rest: { kind: "released" as const } },
  }
  before.stations[0]!.sessions[0] = blocked
  const migrated = planPiProgramMigration(before, { ...intent, interrupted: [] })
  const after = migrated.document.stations[0]!.sessions[0]!
  expect(after.id).toBe(blocked.id)
  expect(after.launch).toEqual(blocked.launch)
  expect(after.run).toMatchObject({ program: "pi", sessionFile: "/state/conversations/sess-38d2dea1-7c3c.jsonl", summary: { epoch: 23 } })
  expect(after.run).toMatchObject({ rest: { kind: "none" } })
  expect(migrated.deferredRevives).toEqual([{ stationId: "workers", id: blocked.id, epoch: 23, interruptedThisCutover: false }])
})

test("a reviewed missing transcript is skipped whole and named in the receipt", () => {
  const before = fixture()
  const skipped = before.archived[0]!.session
  const result = planPiProgramMigration(before, { ...intent,
    skipMissing: [{ place: "archived", stationId: "prs", id: skipped.id, from: "shell-pi", epoch: 7, reason: "transcript-missing" }] })
  expect(result.count).toBe(1)
  expect(result.document.archived[0]!.session).toEqual(skipped)
  expect(result.skipped).toEqual([{ place: "archived", stationId: "prs", id: skipped.id, from: "shell-pi", epoch: 7, reason: "transcript-missing", hadRestedByDaemon: true, clearedRestedByDaemon: false }])
})

test("a missing live transcript keeps its old id and locator, but defers futile boot revival in the receipt", () => {
  const before = fixture()
  const old = before.stations[0]!.sessions[0]!
  const result = planPiProgramMigration(before, { ...intent, interrupted: [],
    skipMissing: [{ place: "live", stationId: "workers", id: old.id, from: "devbox-pi", epoch: 7, reason: "transcript-missing" }] })
  const after = result.document.stations[0]!.sessions[0]!
  expect(after.run).toMatchObject({ program: "devbox-pi", sessionFile: "/state/conversations/sess-legacy.jsonl" })
  expect(after.run).toMatchObject({ rest: { kind: "none" } })
  expect(result.skipped).toEqual([{ place: "live", stationId: "workers", id: old.id, from: "devbox-pi", epoch: 7, reason: "transcript-missing", hadRestedByDaemon: true, clearedRestedByDaemon: true }])
})

test("stopped migration dry-runs, backs up, stages sources, commits once and preserves transcript bytes", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-pi-migration-test-"))
  const marker = randomUUID()
  const first = await lstat(root)
  await writeFile(join(root, ".test-owner"), marker, { mode: 0o600 })
  try {
    const stateDirectory = join(root, "state")
    const conversations = join(stateDirectory, "conversations")
    await mkdir(conversations, { recursive: true, mode: 0o700 })
    await mkdir(join(stateDirectory, "hosted-stations", "workers"), { recursive: true, mode: 0o700 })
    await mkdir(join(stateDirectory, "hosted-stations", "prs"), { recursive: true, mode: 0o700 })
    const shellAgent = "export const program = 'pi'\n"
    const shellAgentHash = createHash("sha256").update(shellAgent).digest("hex")
    const sourceDigest = digestStationTransferBytes([{ path: "lib/shell-agent.ts", bytes: Buffer.from(shellAgent) }])
    for (const stationId of ["workers", "prs"]) {
      await mkdir(join(stateDirectory, "hosted-stations", stationId, "lib"), { mode: 0o700 })
      await writeFile(join(stateDirectory, "hosted-stations", stationId, "lib", "shell-agent.ts"), shellAgent, { mode: 0o600 })
    }
    const original = fixture()
    ;(original.stations[0]!.sessions[0]!.run as { sessionFile: string }).sessionFile = join(conversations, "sess-legacy.jsonl")
    ;(original.archived[0]!.session.run as { sessionFile: string }).sessionFile = join(conversations, "sess-archived.jsonl")
    const absent = session("sess-missing", "devbox-pi")
    const missingHistoricalPath = join(conversations, "legacy", "sess-missing-old.jsonl")
    ;(absent.run as { sessionFile: string }).sessionFile = missingHistoricalPath
    original.archived.push({ stationId: "prs", session: absent })
    const oldGuidance = "old guidance stays for backup and inspection"
    const oldHash = createHash("sha256").update(oldGuidance).digest("hex")
    ;(original.stations[0]!.sessions[0]!.run as { files: Record<string, string> }).files = { "brian-worker-boards.md": oldHash }
    const oldSourceDirectory = join(conversations, "sess-legacy.launch-files")
    await mkdir(oldSourceDirectory, { mode: 0o700 })
    const oldSourcePath = join(oldSourceDirectory, `${oldHash}-brian-worker-boards.md`)
    await writeFile(oldSourcePath, oldGuidance, { mode: 0o600 })
    const transcript = "prior user line\nprior agent line\n"
    for (const id of ["sess-legacy", "sess-archived"]) await writeFile(join(conversations, `${id}.jsonl`), transcript, { mode: 0o600 })
    await chmod(join(conversations, "sess-legacy.jsonl"), 0o644)
    const buildId = "0.0.1-alpha.48"
    const encoded = encodeStateDocumentFile(original, buildId)
    await writeFile(join(stateDirectory, "state-document.json"), encoded, { mode: 0o600 })
    for (const stationId of ["workers", "prs"]) {
      await writeFile(join(stateDirectory, "hosted-stations", stationId, ".tend-host.json"), JSON.stringify({ version: 1, machineId: "brian@dev-brian", stationId, fingerprint: "a".repeat(64), transferDigest: sourceDigest, activatedRevision: 9 }), { mode: 0o600 })
    }
    let stoppedProofs = 0
    const input = {
      stateDirectory, expectedBuildId: buildId, expectedStateSha256: createHash("sha256").update(encoded).digest("hex"), expectedMachineId: "brian@dev-brian",
      intent: { expected: [...intent.expected, { place: "archived" as const, stationId: "prs", from: "devbox-pi" as const, count: 1 }],
        interrupted: intent.interrupted,
        skipMissing: [{ place: "archived" as const, stationId: "prs", id: "sess-missing", from: "devbox-pi" as const, epoch: 7, reason: "transcript-missing" as const }] },
      programs: Object.fromEntries(Object.entries(intent.targetFiles).map(([stationId, files]) => [stationId, {
        id: "pi", effort: { kind: "none" } as const, files, transport: {} as never,
        command: ({ stateDir }: { stateDir: string }) => ({ executable: "/bin/sh", args: ["-c", "exec nix develop --command pi --mode rpc --session", join(stateDir, "session.jsonl")] }),
      }])),
      activeSources: { workers: { fingerprint: "a".repeat(64), transferDigest: sourceDigest }, prs: { fingerprint: "a".repeat(64), transferDigest: sourceDigest } },
      proveStopped: async () => { stoppedProofs += 1 },
      expectedShellAgentSha256: shellAgentHash,
    }
    await truncate(join(stateDirectory, "state-document.json"), 128 * 1024 * 1024 + 1)
    await expect(inspectOfflinePiMigration(input)).rejects.toThrow(/over the migration bound/)
    await writeFile(join(stateDirectory, "state-document.json"), encoded, { mode: 0o600 })
    const shellPath = join(stateDirectory, "hosted-stations", "workers", "lib", "shell-agent.ts")
    await writeFile(shellPath, "changed source")
    await expect(inspectOfflinePiMigration(input)).rejects.toThrow(/reviewed bytes/)
    await writeFile(shellPath, shellAgent, { mode: 0o600 })
    const driftedSource = join(stateDirectory, "hosted-stations", "workers", "worker-program.ts")
    await writeFile(driftedSource, "new unreviewed guidance", { mode: 0o600 })
    await expect(inspectOfflinePiMigration(input)).rejects.toThrow(/transferred bytes/)
    await unlink(driftedSource)
    const badNote = join(conversations, "sess-stale.process-group")
    await writeFile(badNote, "{}", { mode: 0o600 })
    await expect(inspectOfflinePiMigration(input)).rejects.toThrow(/process-group note/)
    await unlink(badNote)
    const emptyStateDir = join(conversations, "sess-archived")
    await mkdir(emptyStateDir, { mode: 0o700 })
    const missingInner = structuredClone(original)
    const missingRun = missingInner.archived[0]!.session.run as { sessionFile?: string; stateDir?: string; resume?: unknown }
    delete missingRun.sessionFile
    missingRun.stateDir = emptyStateDir
    const missingEncoded = encodeStateDocumentFile(missingInner, buildId)
    await writeFile(join(stateDirectory, "state-document.json"), missingEncoded, { mode: 0o600 })
    await expect(inspectOfflinePiMigration({ ...input, expectedStateSha256: createHash("sha256").update(missingEncoded).digest("hex") })).rejects.toThrow(/transcript/)
    missingRun.resume = { sessionFile: "/old/pi-branch.jsonl" }
    await writeFile(join(emptyStateDir, "session.jsonl"), transcript, { mode: 0o600 })
    const selectedEncoded = encodeStateDocumentFile(missingInner, buildId)
    await writeFile(join(stateDirectory, "state-document.json"), selectedEncoded, { mode: 0o600 })
    const selectedInput = { ...input, expectedStateSha256: createHash("sha256").update(selectedEncoded).digest("hex") }
    await expect(inspectOfflinePiMigration(selectedInput)).rejects.toThrow(/transcript/)
    await writeFile(join(emptyStateDir, "pi-branch.jsonl"), transcript, { mode: 0o600 })
    expect((await inspectOfflinePiMigration(selectedInput)).plan.count).toBe(2)
    await unlink(join(emptyStateDir, "pi-branch.jsonl"))
    await unlink(join(emptyStateDir, "session.jsonl"))
    await writeFile(join(stateDirectory, "state-document.json"), encoded, { mode: 0o600 })
    await rmdir(emptyStateDir)
    const piNative = join(conversations, "2026-09-16T19-40-38-252Z_01a0abbc-47ec-77ec-8699-0e3f5753f803.jsonl")
    await writeFile(piNative, transcript, { mode: 0o644 })
    const timestamped = structuredClone(original)
    ;(timestamped.stations[0]!.sessions[0]!.run as { sessionFile: string }).sessionFile = piNative
    const timestampedText = encodeStateDocumentFile(timestamped, buildId)
    await writeFile(join(stateDirectory, "state-document.json"), timestampedText, { mode: 0o600 })
    expect((await inspectOfflinePiMigration({ ...input, expectedStateSha256: createHash("sha256").update(timestampedText).digest("hex") })).plan.count).toBe(2)
    const shared = structuredClone(timestamped)
    ;(shared.archived[0]!.session.run as { sessionFile: string }).sessionFile = piNative
    const sharedText = encodeStateDocumentFile(shared, buildId)
    await writeFile(join(stateDirectory, "state-document.json"), sharedText, { mode: 0o600 })
    await expect(inspectOfflinePiMigration({ ...input, expectedStateSha256: createHash("sha256").update(sharedText).digest("hex") })).rejects.toThrow(/same transcript/)
    const sharedWithPi = structuredClone(timestamped)
    ;(sharedWithPi.stations[0]!.sessions[1]!.run as { sessionFile: string }).sessionFile = piNative
    const sharedPiText = encodeStateDocumentFile(sharedWithPi, buildId)
    await writeFile(join(stateDirectory, "state-document.json"), sharedPiText, { mode: 0o600 })
    await expect(inspectOfflinePiMigration({ ...input, expectedStateSha256: createHash("sha256").update(sharedPiText).digest("hex") })).rejects.toThrow(/same transcript/)
    await writeFile(join(stateDirectory, "state-document.json"), encoded, { mode: 0o600 })
    await unlink(piNative)
    const collisionDirectory = join(conversations, "sess-legacy")
    await mkdir(collisionDirectory, { mode: 0o700 })
    const collision = join(collisionDirectory, "session.jsonl")
    await writeFile(collision, "other transcript", { mode: 0o600 })
    await expect(inspectOfflinePiMigration(input)).rejects.toThrow(/relocation destination/)
    await unlink(collision)
    await rmdir(collisionDirectory)
    const checked = await inspectOfflinePiMigration(input)
    expect(checked.plan.count).toBe(2)
    expect(checked.plan.skipped).toHaveLength(1)
    expect(await readFile(join(stateDirectory, "state-document.json"), "utf8")).toBe(encoded)
    const backupDirectory = join(root, "backup")
    const migrated = await applyOfflinePiMigration({ ...input, backupDirectory })
    expect(migrated.status).toBe("migrated")
    expect(migrated.receipt.deferredRevives).toHaveLength(1)
    expect(migrated.receipt.skipped).toHaveLength(1)
    expect(await readFile(join(backupDirectory, "state", "state-document.json"), "utf8")).toBe(encoded)
    expect(await readFile(join(conversations, "sess-legacy.jsonl"), "utf8")).toBe(transcript)
    expect(await readFile(oldSourcePath, "utf8")).toBe(oldGuidance)
    const next = restoreStateDocument(JSON.parse(await readFile(join(stateDirectory, "state-document.json"), "utf8")), { buildId, now: Date.now(), homeAccounts: NO_ADDED_ACCOUNTS }).document
    expect(next.stations[0]!.sessions[0]!.run).toMatchObject({ program: "pi", sessionFile: join(conversations, "sess-legacy.jsonl") })
    expect(next.archived[0]!.session.run).toMatchObject({ program: "pi", sessionFile: join(conversations, "sess-archived.jsonl") })
    expect(next.archived[1]!.session.run).toMatchObject({ program: "devbox-pi", sessionFile: missingHistoricalPath })
    expect((await applyOfflinePiMigration({ ...input, backupDirectory })).status).toBe("already-migrated")
    const targetHash = checked.plan.manifests.workers!["worker.md"]!
    await writeFile(join(oldSourceDirectory, `${targetHash}-worker.md`), "changed source")
    await expect(applyOfflinePiMigration({ ...input, backupDirectory })).rejects.toThrow(/source|changed/)
    expect(stoppedProofs).toBeGreaterThan(2)
  } finally {
    const now = await lstat(root)
    if (now.dev !== first.dev || now.ino !== first.ino || await readFile(join(root, ".test-owner"), "utf8") !== marker || !root.startsWith(`${tmpdir()}/tend-pi-migration-test-`)) throw new Error("The test fixture cleanup identity changed.")
    await rm(root, { recursive: true, force: false })
  }
})
