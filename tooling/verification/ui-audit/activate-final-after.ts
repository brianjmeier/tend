import assert from "node:assert/strict"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { createDaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { fingerprintTestDirectories } from "../../../apps/daemon/src/test-support/test-daemon"
import { doctor, type AuditManifest } from "./serve"
import { callOwned, publishOwnedStation } from "./publish"
import { prepareHostSnapshot } from "./host-snapshot"
import { writeAuditBootstrap } from "./bootstrap"
import { OWNED_TAILWIND_VIEWS, splitFrameworkStylePrefix } from "./view-style-fixture"

const [file, option] = Bun.argv.slice(2)
assert.ok(file)
assert.ok(option === undefined || option === "--worker-desk-only")
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const repo = resolve(import.meta.dir, "../../..")
const sha = (value: Uint8Array | string) => new Bun.CryptoHasher("sha256").update(value).digest("hex")
const stateFile = join(manifest.state, "state-document.json")
const before = JSON.parse(await readFile(stateFile, "utf8"))
const workerBefore = before.stations.find((station: { id: string }) => station.id === "workers")
const session = workerBefore.sessions.find((session: { id: string }) => session.id === "sess-0be4c17c-d4b5")
assert.ok(session.alive)
const transcriptBefore = await callOwned(manifest, "sessions.transcript", { id: session.id })
const boardsBefore = await callOwned(manifest, "board.read", { session: session.id })
const requestsBefore = await callOwned(manifest, "requests.list", { stationId: "qa-source" })
const source = join(manifest.scratch, "qa-worker-after-" + crypto.randomUUID())
await mkdir(source, { mode: 0o700 })
await cp(join(manifest.stations, "workers"), source, { recursive: true, dereference: true })
const frontend = option === "--worker-desk-only" ? ["desk/worker-desk.tsx"] : ["desk/desk-file-door.tsx", "desk/desk-file-tree.tsx", "desk/desk-tree-status.ts", "desk/worker-desk.tsx", "tend.view.tsx"]
const sourceHashes = []
for (const path of frontend) {
  const current = await readFile(join(repo, "examples/stations/brian/stations/workers", path))
  await writeFile(join(source, path), current)
  sourceHashes.push({ path, sha256: sha(current) })
}
const entryBefore = await readFile(join(manifest.stations, "workers/tend.station.ts"))
assert.deepEqual(await readFile(join(source, "tend.station.ts")), entryBefore)
const pinBefore = JSON.parse(await readFile(join(manifest.state, "station-pins/workers/pin.json"), "utf8"))
const compiler = createDaemonRuntime()
try {
  const [fingerprint] = await fingerprintTestDirectories([source], compiler)
  assert.equal(fingerprint!.activation, pinBefore.activationFingerprint, "Frontend-only publication must keep the live controller/closures; refuse instead of recreating them")
} finally { await compiler.dispose() }
const snapshot = await prepareHostSnapshot(manifest.evidence, repo)
const cssHref = "/@fs" + join(snapshot.root, "packages/kit/src/design-system.css") + "?direct"
const cssResponse = await fetch(new URL(cssHref, manifest.url))
assert.equal(cssResponse.status, 200)
const css = await cssResponse.text()
assert.ok(css.indexOf(".hidden {") > css.indexOf(".flex {"))
const receipt = await publishOwnedStation(manifest, "workers", source)
const pinAfter = JSON.parse(await readFile(join(manifest.state, "station-pins/workers/pin.json"), "utf8"))
assert.equal(pinAfter.activationFingerprint, pinBefore.activationFingerprint)
const profileFile = join(manifest.scratch, ".ui-audit-next-phase.json")
const profile = JSON.parse(await readFile(profileFile, "utf8"))
const metadata = JSON.parse(await readFile(profile.platformFixture, "utf8"))
assert.equal(metadata.viewStyles.kind, "complete-host-tailwind")
metadata.viewStyles = { ...metadata.viewStyles, cssHref, cssSha256: sha(css) }
const platformFixture = join(manifest.evidence, "platform-final-after-" + crypto.randomUUID() + ".json")
await writeFile(platformFixture, JSON.stringify(metadata, null, 2) + "\n")
await writeFile(profileFile, JSON.stringify({ ...profile, platformFixture }, null, 2) + "\n", { mode: 0o600 })
await writeAuditBootstrap(manifest.renderer!.evidence, repo, snapshot.root, platformFixture)
const after = JSON.parse(await readFile(stateFile, "utf8"))
for (const station of before.stations) {
  const current = after.stations.find((current: { id: string }) => current.id === station.id)
  assert.deepEqual(current.draw, station.draw, `${station.id}'s opaque draw must be preserved`)
  assert.deepEqual(current.conditions, station.conditions, `${station.id}'s conditions must be preserved`)
}
assert.deepEqual(after.agents, before.agents)
const workerAfter = after.stations.find((station: { id: string }) => station.id === "workers")
const currentSession = workerAfter.sessions.find((record: { id: string }) => record.id === session.id)
assert.equal(currentSession.alive, true)
assert.equal(currentSession.inputRevision, session.inputRevision)
const { boardViewers: _priorPresence, ...priorRun } = session.run
const { boardViewers: _currentPresence, ...currentRun } = currentSession.run
assert.deepEqual(currentRun, priorRun)
const transcriptAfter = await callOwned(manifest, "sessions.transcript", { id: session.id })
assert.deepEqual(transcriptAfter, transcriptBefore, "Actual native question/transcript must remain unchanged")
assert.deepEqual(await callOwned(manifest, "board.read", { session: session.id }), boardsBefore)
assert.deepEqual(await callOwned(manifest, "requests.list", { stationId: "qa-source" }), requestsBefore)
const delivered = []
for (const id of OWNED_TAILWIND_VIEWS) {
  const station = after.stations.find((station: { id: string }) => station.id === id)
  const bundle = await (await fetch(new URL(station.view.href, manifest.url))).text()
  const parsed = splitFrameworkStylePrefix(bundle)
  delivered.push({ id, view: station.view, inputFullBundleSha256: sha(bundle), deliveredAuthoredSuffixSha256: sha(parsed.authored), exactFrameworkPrefixSha256: sha(parsed.prefix) })
}
const proof = { ownerPid: manifest.pid, receipt, sourceHashes, snapshot, completeCssSha256: sha(css), stylesheetPolicy: metadata.viewStyles, delivered, controllerActivationFingerprintUnchanged: pinAfter.activationFingerprint, everyOpaqueDrawAndConditionPreserved: true, actualNativeQuestionAndTranscriptPreserved: true, nativeSessionAliveAndInputRevisionPreserved: true, allFourBoardsAndOutgoingRequestPreserved: true, currentPolicyPreserved: true, publicationFrozen: true, boundary: `Fresh production renderer/kit plus ${frontend.length} Worker frontend files only; no controller/backend, restart, private program, app source edit or native/sealed style isolation claim.` }
await writeFile(join(manifest.evidence, "final-after-activation.json"), JSON.stringify(proof, null, 2) + "\n")
console.log(JSON.stringify({ ownerPid: manifest.pid, receipt, snapshot, completeCssSha256: sha(css), controllerActivationFingerprintUnchanged: pinAfter.activationFingerprint, actualNativeQuestionPreserved: true, allFourBoardsAndOutgoingRequestPreserved: true, publicationFrozen: true }, null, 2))
