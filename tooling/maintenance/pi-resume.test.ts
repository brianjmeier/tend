import { expect, test } from "bun:test"
import { appendFile, lstat, mkdtemp, readFile, rm, writeFile, symlink, unlink, mkdir } from "node:fs/promises"
import { createHash, randomUUID } from "node:crypto"
import { join } from "node:path"
import { tmpdir } from "node:os"
import type { SessionRecord, StateDocument } from "../../apps/daemon/src/state/state-document"
import { stateDocumentOf, stationRecordOf } from "../../apps/daemon/src/test-support/documents"
import { withTendy } from "../../apps/daemon/src/state/tendies"
import type { OfflinePiMigrationReceipt } from "./pi-program-migration-offline"
import { reviewDeferredPiRevives, runBoundedPiRevives } from "./pi-resume"
import { digestFile, prefixDigest, metadataOnlyTail, reviveRpc, provePrivateDirectory, proveSocketCustody, runPiResumeCli } from "./resume-pi-programs"

const session = (id: string, program: string, epoch: number, alive = false): SessionRecord => ({
  id, callsign: `called-${id}`, identityRevision: 0, displayName: id, alive, machine: "brian_theoai_ai@dev-brian", terminal: "pi", terminalSessionId: null,
  token: "kept", launch: { executable: "/bin/sh", args: ["-c", "nix develop"] }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
  run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program, sessionFile: `/state/conversations/${id}.jsonl`, files: { "skill.md": "a".repeat(64) },
    summary: { status: alive ? "idle" : "exited", revision: 3, epoch, pendingRequests: 0 } },
})

const setup = () => {
  const ids = ["sess-one", "sess-two", "sess-three"]
  const workers = stationRecordOf("workers", { title: "Workers", agent: "pi", updatedRevision: 12 })
  const current: StateDocument = stateDocumentOf({ revision: 12, stations: [{ ...workers, sessions: ids.map((id) => session(id, "pi", 23)) }] })
  const backup: StateDocument = stateDocumentOf({ revision: 10, stations: [{ ...workers, agent: "shell-pi",
    sessions: ids.map((id) => ({ ...session(id, "devbox-pi", 23), run: { ...session(id, "devbox-pi", 23).run!, files: undefined, rest: { kind: "released" as const } } } as SessionRecord)) }] })
  const receipt = {
    version: 1, buildId: "0.0.1-alpha.48", oldSha256: "a".repeat(64), newSha256: "b".repeat(64), count: 3,
    inventory: [], skipped: [], activeSources: {}, manifests: { workers: { "skill.md": "a".repeat(64) } },
    entries: ids.map((id) => ({ place: "live" as const, stationId: "workers", id, from: "devbox-pi" as const, epoch: 23, transcript: `/state/conversations/${id}.jsonl` })),
    deferredRevives: ids.map((id) => ({ stationId: "workers", id, epoch: 23, interruptedThisCutover: false })),
  } satisfies OfflinePiMigrationReceipt
  return { current, backup, receipt, ids }
}

test("the private receipt selects only unchanged resting Pi conversations; an epoch-advanced live one is already complete", () => {
  const { current: standing, backup, receipt, ids } = setup()
  const current = withTendy(standing, ids[0]!, () => session(ids[0]!, "pi", 24, true))
  const review = reviewDeferredPiRevives(receipt, current, backup)
  expect(review.ready.map((entry) => entry.id)).toEqual([ids[1], ids[2]])
  expect(review.already.map((entry) => entry.id)).toEqual([ids[0]])
  expect(review.held).toEqual([])
  expect(review.refused).toEqual([])
})

test("a saved interrupted turn is held out of the generic no-prompt resume pass", () => {
  const { current, backup, receipt } = setup()
  const interrupted = { ...receipt, deferredRevives: receipt.deferredRevives.map((item) => item.id === "sess-two" ? { ...item, interruptedThisCutover: true } : item) }
  const review = reviewDeferredPiRevives(interrupted, current, backup)
  expect(review.ready.map((entry) => entry.id)).toEqual(["sess-one", "sess-three"])
  expect(review.held.map((entry) => entry.id)).toEqual(["sess-two"])
  expect(review.refused).toEqual([])
})

test("a changed program, epoch, mailbox or transcript locator refuses the pass before a call", () => {
  const { current: standing, backup, receipt } = setup()
  const current = [
    session("sess-one", "shell-pi", 23),
    session("sess-two", "pi", 25),
    { ...session("sess-three", "pi", 23), mail: { revision: 1, bytes: 0, spoken: 1, messages: [] } } as SessionRecord,
  ].reduce((document, replacement) => withTendy(document, replacement.id, () => replacement), standing)
  const review = reviewDeferredPiRevives(receipt, current, backup)
  expect(review.ready).toEqual([])
  expect(review.refused.map((item) => item.id)).toEqual(["sess-one", "sess-two", "sess-three"])
})

test("an already-alive receipt entry is not silently accepted if new mail appeared", () => {
  const { current: standing, backup, receipt } = setup()
  const current = withTendy(standing, "sess-one", () => ({ ...session("sess-one", "pi", 24, true), mail: { revision: 1, bytes: 0, spoken: 1, messages: [] } } as SessionRecord))
  const review = reviewDeferredPiRevives(receipt, current, backup)
  expect(review.already).toEqual([])
  expect(review.refused.map((item) => item.id)).toEqual(["sess-one"])
})

test("bounded resume admits at most two, never retries, and stops new calls at the first refusal", async () => {
  const { receipt } = setup()
  let active = 0, maximum = 0
  let releaseFirst!: () => void
  const first = new Promise<void>((resolve) => { releaseFirst = resolve })
  const calls: string[] = []
  const running = runBoundedPiRevives(receipt.deferredRevives, {
    inspect: async () => "ready",
    revive: async (item) => { calls.push(item.id); active += 1; maximum = Math.max(maximum, active); if (item.id === "sess-one") await first; else throw new Error("refused"); active -= 1 },
    confirm: async () => {},
  })
  await Promise.resolve()
  releaseFirst()
  const result = await running
  expect(maximum).toBeLessThanOrEqual(2)
  expect(calls).toEqual(["sess-one", "sess-two"])
  expect(result.refused?.id).toBe("sess-two")
  expect(result.notAttempted.map((item) => item.id)).toEqual(["sess-three"])
})

test("the selected transcript is byte-identical before revive and keeps its saved prefix after metadata appends", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-pi-resume-test-"))
  const stamp = randomUUID(), original = await lstat(directory)
  const path = join(directory, "session.jsonl")
  await writeFile(join(directory, ".test-owner"), stamp, { mode: 0o600 })
  try {
    const history = `${"A long saved turn.\n".repeat(10_000)}`
    await writeFile(path, history, { mode: 0o600 })
    const saved = await digestFile(path)
    expect(saved.sha256).toBe(createHash("sha256").update(history).digest("hex"))
    const modelChange = { type: "model_change", id: "m1", parentId: "prior-entry", timestamp: "2026-09-25T18:00:00.000Z", provider: "provider", modelId: "model" }
    await appendFile(path, `${JSON.stringify(modelChange)}\n`)
    expect(await prefixDigest(path, saved.size)).toBe(saved.sha256)
    await metadataOnlyTail(path, saved.size)
    await appendFile(path, `${JSON.stringify({ type: "message", id: "u1", parentId: "m1", message: { role: "user", content: "unexpected prompt" } })}\n`)
    await expect(metadataOnlyTail(path, saved.size)).rejects.toThrow(/prompt|metadata/)
    await writeFile(path, `X${history.slice(1)}${JSON.stringify(modelChange)}\n`, { mode: 0o600 })
    expect(await prefixDigest(path, saved.size)).not.toBe(saved.sha256)
  } finally {
    const now = await lstat(directory)
    if (now.dev !== original.dev || now.ino !== original.ino || await readFile(join(directory, ".test-owner"), "utf8") !== stamp ||
      !directory.startsWith(`${tmpdir()}/tend-pi-resume-test-`)) throw new Error("The resume fixture cleanup identity changed.")
    await rm(directory, { recursive: true, force: false })
  }
})

test("the maintenance RPC sends exactly one revive and no prompt or credential", async () => {
  const requests: Array<{ path: string; method: string; body: unknown; authorization: string | null; unix: string }> = []
  await reviveRpc("sess-resting", 5_000, "/private/tmp/review.sock", async (url, init) => {
    const headers = new Headers(init.headers)
    requests.push({ path: new URL(url).pathname, method: init.method ?? "", body: JSON.parse(String(init.body)), authorization: headers.get("authorization"), unix: init.unix })
    return Response.json(null)
  })
  expect(requests).toEqual([{ path: "/v1/rpc/sessions.revive", method: "POST", body: { id: "sess-resting", then: "continue" }, authorization: null, unix: "/private/tmp/review.sock" }])
})

test("a substituted socket or symlinked backup ancestor refuses before an RPC", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-pi-resume-custody-"))
  const stamp = randomUUID(), original = await lstat(directory)
  await writeFile(join(directory, ".test-owner"), stamp, { mode: 0o600 })
  try {
    const socket = join(directory, "tend.sock")
    await writeFile(socket, "not a socket", { mode: 0o700 })
    await expect(proveSocketCustody(socket)).rejects.toThrow(/Unix socket/)
    await unlink(socket)
    await symlink(".test-owner", socket)
    await expect(proveSocketCustody(socket)).rejects.toThrow(/Unix socket/)
    await mkdir(join(directory, "real-backup"), { mode: 0o700 })
    await symlink("real-backup", join(directory, "linked-backup"))
    await expect(provePrivateDirectory(join(directory, "linked-backup"))).rejects.toThrow(/unsafe/)
  } finally {
    const now = await lstat(directory)
    if (now.dev !== original.dev || now.ino !== original.ino || await readFile(join(directory, ".test-owner"), "utf8") !== stamp ||
      !directory.startsWith(`${tmpdir()}/tend-pi-resume-custody-`)) throw new Error("The custody fixture cleanup identity changed.")
    await rm(directory, { recursive: true, force: false })
  }
})

test("live resume apply is held until cache-only launch files and mail admission are proved", async () => {
  await expect(runPiResumeCli(["--receipt", "/private/tmp/unused", "--bundle-sha", "a".repeat(64), "--apply", "yes"]))
    .rejects.toThrow(/held until cache-only launch files and mail admission/)
})
