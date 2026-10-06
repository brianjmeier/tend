import assert from "node:assert/strict"
import { lstat, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"

const [file] = Bun.argv.slice(2)
assert.ok(file)
const manifest = JSON.parse(await readFile(file, "utf8"))
assert.equal(resolve(manifest.evidence), dirname(resolve(file)))
assert.ok(manifest.scratch.startsWith("/private/tmp/tend-acceptance-"))
assert.equal(manifest.socket, join(manifest.scratch, "tend.sock"))
assert.equal(manifest.stations, join(manifest.scratch, "stations"))
assert.equal(manifest.state, join(manifest.scratch, "state"))
assert.equal(new URL(manifest.url).hostname, "127.0.0.1")
const requireDead = () => {
  try { process.kill(manifest.pid, 0) }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return; throw error }
  throw new Error("The manifest's PID still exists; stop and join its owner first.")
}
requireDead()
const activeOwner = await readFile(join(manifest.scratch, ".ui-audit-owner.json"), "utf8").then(text => JSON.parse(text), error => { if (error.code === "ENOENT") return undefined; throw error })
if (activeOwner) {
  assert.equal(activeOwner.pid, manifest.pid, "A successor owns this retained root")
  assert.equal(activeOwner.nonce, manifest.nonce, "A successor owns this retained root")
}
const root = await lstat(manifest.scratch)
assert.ok(root.isDirectory() && !root.isSymbolicLink())
assert.equal(root.uid, process.getuid!())
assert.equal(root.mode & 0o777, 0o700)
assert.equal(await realpath(manifest.scratch), manifest.scratch)
requireDead()
await rm(manifest.scratch, { recursive: true })
await writeFile(join(manifest.evidence, "recovery-cleanup.json"), JSON.stringify({ status: "recovered-abrupt-run", pid: manifest.pid, scratch: manifest.scratch, scratchRemoved: true, socketRemoved: true, preservesOriginalFailure: true }, null, 2) + "\n")
console.log(JSON.stringify({ recovered: manifest.scratch, pid: manifest.pid }))
