import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { doctor, type AuditManifest } from "./serve"
import { writeAuditBootstrap } from "./bootstrap"
import { OWNED_TAILWIND_VIEWS, splitFrameworkStylePrefix } from "./view-style-fixture"

const [file] = Bun.argv.slice(2)
assert.ok(file)
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const repo = resolve(import.meta.dir, "../../..")
const renderEvidence = manifest.renderer!.evidence
const bootstrap = await readFile(join(renderEvidence, "bootstrap.js"), "utf8")
const root = bootstrap.match(/from "\/@fs([^"]+)\/packages\/renderer\/src\/app\/App\.tsx"/)?.[1]
assert.ok(root)
const sourceManifest = JSON.parse(await readFile(join(root, "source-manifest.json"), "utf8"))
const inventory = JSON.parse(await readFile(join(root, "css-source-inventory.json"), "utf8"))
assert.equal(sourceManifest.files.length, 1384)
assert.equal(inventory.sources.length, 6)
const cssHref = "/@fs" + join(root, "packages/kit/src/design-system.css") + "?direct"
const cssResponse = await fetch(new URL(cssHref, manifest.url))
assert.equal(cssResponse.status, 200)
const css = await cssResponse.text()
assert.ok(css.indexOf(".hidden {") > css.indexOf(".flex {"))
const sha = (value: string) => new Bun.CryptoHasher("sha256").update(value).digest("hex")
const before = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
const bundles = []
for (const id of OWNED_TAILWIND_VIEWS) {
  const station = before.stations.find((station: { id: string }) => station.id === id)
  const response = await fetch(new URL(station.view.href, manifest.url))
  assert.equal(response.status, 200)
  const raw = await response.text()
  const parsed = splitFrameworkStylePrefix(raw)
  bundles.push({ id, href: station.view.href, inputFullBundleSha256: sha(raw), deliveredAuthoredSuffixSha256: sha(parsed.authored), exactFrameworkPrefixSha256: sha(parsed.prefix), frameworkStyleSourceFingerprint: parsed.key, frameworkCssSha256: sha(parsed.css), authoredBytesPreserved: true })
}
const profileFile = join(manifest.scratch, ".ui-audit-next-phase.json")
const profile = JSON.parse(await readFile(profileFile, "utf8"))
const metadata = JSON.parse(await readFile(profile.platformFixture, "utf8"))
metadata.viewStyles = { kind: "complete-host-tailwind", stationIds: OWNED_TAILWIND_VIEWS, cssHref, cssSha256: sha(css), nativeIsolationClaim: false }
const platformFixture = join(manifest.evidence, "platform-styles-" + crypto.randomUUID() + ".json")
await writeFile(platformFixture, JSON.stringify(metadata, null, 2) + "\n")
await writeFile(profileFile, JSON.stringify({ ...profile, platformFixture }, null, 2) + "\n", { mode: 0o600 })
await writeAuditBootstrap(renderEvidence, repo, root, platformFixture)
const after = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
assert.deepEqual(after, before)
const proof = { ownerPid: manifest.pid, hostRoot: root, hostDigest: sourceManifest.digest, inventoryFiles: sourceManifest.files.length, declaredCssSources: inventory.sources.length, completeHostCssSha256: sha(css), bundles, frameworkPrefixImplementationSha256: sha(await readFile(join(repo, "apps/daemon/src/stations/station-view-styles.ts"), "utf8")), policy: metadata.viewStyles, platformFixture, everyDaemonFieldUnchanged: true, boundary: "Explicit QA stylesheet-port double for exactly six owned Tailwind-only views; authored JS bytes preserved. Shared complete host styles before/after; native/sealed style isolation unproven. Normal document reload discards already-adopted partial sheets." }
await writeFile(join(manifest.evidence, "view-style-port-proof.json"), JSON.stringify(proof, null, 2) + "\n")
console.log(JSON.stringify({ ownerPid: manifest.pid, hostRoot: root, completeHostCssSha256: sha(css), verifiedBundles: bundles.length, everyDaemonFieldUnchanged: true, proof: join(manifest.evidence, "view-style-port-proof.json"), normalDocumentReloadRequired: true }, null, 2))
