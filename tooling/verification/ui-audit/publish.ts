import assert from "node:assert/strict"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { openStationSourceFilesystem } from "../../../apps/daemon/src/stations/station-source-filesystem"
import { backlogQuestion } from "./seed"
import type { AuditManifest } from "./serve"

const repo = resolve(import.meta.dir, "../../..")
export async function callOwned(manifest: AuditManifest, procedure: string, input: object) {
  const command = [process.execPath, join(repo, "apps/cli/src/cli-entry.ts"), "--socket", manifest.socket, "call", procedure, "--input", JSON.stringify(input)]
  const child = Bun.spawn(command, { cwd: repo, env: { PATH: "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin", TMPDIR: manifest.scratch }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const timeout = setTimeout(() => child.kill("SIGTERM"), 60000)
  try {
    const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    await writeFile(join(manifest.evidence, `cli-${procedure}-${crypto.randomUUID()}.json`), JSON.stringify({ command, stdout, stderr, exitCode }, null, 2) + "\n")
    assert.equal(exitCode, 0, stderr)
    return JSON.parse(stdout)
  } finally { clearTimeout(timeout) }
}

function digestOf(directory: string) {
  const filesystem = openStationSourceFilesystem()
  try {
    const root = filesystem.openRoot(directory)
    try { return filesystem.inspectTree(root).source.sourceDigest }
    finally { root.close() }
  } finally { filesystem.close() }
}

export async function publishOwnedStation(manifest: AuditManifest, name: string, source: string) {
  const current = join(manifest.stations, name)
  const expectedSourceDigest = digestOf(current)
  return callOwned(manifest, "stations.load", { requestId: "qa-" + crypto.randomUUID(), source: { machine: "local", directory: source }, destinationName: name, operation: { kind: "replace", expectedStationId: name, expectedSourceDigest }, change: { subject: "Restate isolated audit fixture", body: "Publish deterministic owned QA source through the ordinary SDK load boundary. No external service or provider is connected; visual behavior is checked by the browser owner." } })
}

export async function correctBacklogSeed(manifest: AuditManifest) {
  const source = join(manifest.scratch, "qa-backlog-source-" + crypto.randomUUID())
  await mkdir(source, { mode: 0o700 })
  await cp(join(manifest.stations, "backlog"), source, { recursive: true, dereference: true })
  const seed = JSON.parse(await readFile(join(source, "seed.json"), "utf8"))
  seed.rows[0].question = backlogQuestion
  seed.rows[0].ask.question = backlogQuestion
  await writeFile(join(source, "seed.json"), JSON.stringify(seed, null, 2))
  const receipt = await publishOwnedStation(manifest, "backlog", source)
  await writeFile(join(manifest.evidence, "backlog-token-publication.json"), JSON.stringify({ receipt, proseRetained: true, token: "https://fixture.invalid/" + "x".repeat(350), tokenCharacters: 374, hyphensInToken: 0 }, null, 2) + "\n")
  return receipt
}

if (import.meta.main) {
  const [file] = Bun.argv.slice(2)
  assert.ok(file)
  const { doctor } = await import("./serve")
  const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
  await doctor(manifest)
  console.log(JSON.stringify(await correctBacklogSeed(manifest), null, 2))
}
