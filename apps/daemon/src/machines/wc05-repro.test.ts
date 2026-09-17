import { test } from "bun:test"
import { mkdtemp, mkdir, realpath, readdir, readFile, cp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createContextSourceManifest } from "../contexts/context-source-snapshot"
import { openSourcePublicationAuthority, openSourcePublicationOrigin } from "./remote-source-publication-relay"

const walk = async (root: string, dir = root): Promise<{ path: string; bytes: Uint8Array }[]> => {
  const out: { path: string; bytes: Uint8Array }[] = []
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await walk(root, full))
    else out.push({ path: relative(root, full), bytes: await readFile(full) })
  }
  return out
}

test("wc05 repro", async () => {
  const peer = "brian_theoai_ai@dev-brian", generation = "5962298857005181143"
  const root = await mkdtemp(join(await realpath(tmpdir()), "wc05-"))
  const mac = join(root, "mac"), devbox = join(root, "devbox"); await mkdir(mac, { mode: 0o700 }); await mkdir(devbox, { mode: 0o700 })
  const draft = join(root, "context-drafts", "sess-x", "prs"); await mkdir(join(root, "context-drafts", "sess-x"), { recursive: true })
  await cp(process.env.DRAFT!, draft, { recursive: true })
  const runtimes = [createDaemonRuntime(), createDaemonRuntime()]
  const macA = await openSourcePublicationAuthority({ runtime: runtimes[0]!, stateDirectory: mac, machineId: "local" })
  const devA = await openSourcePublicationAuthority({ runtime: runtimes[1]!, stateDirectory: devbox, machineId: peer })
  const provision = await macA.issue(peer, "workers", generation)
  await devA.accept(provision, { machineId: peer, contextId: "workers", fingerprint: generation })
  const files = await walk(draft)
  const manifest = createContextSourceManifest(files)
  const input = { requestId: "replace-b6b9c930-c7e7-4ac1-ba47-5b8a1563bff5", source: { machine: peer, directory: draft, expectedManifest: manifest },
    destinationName: "prs", operation: { kind: "replace" as const, expectedContextId: "prs", expectedSourceDigest: "324a530bae3e0aa2" + "0".repeat(48) } }
  const origin = await openSourcePublicationOrigin({ runtime: runtimes[1]!, stateDirectory: devbox, machineId: peer, authority: devA })
  try { await origin.load("workers", generation, input, { assertLive() {} }); console.log("no error") }
  catch (error) { console.log("ERR:", (error as Error).message, "\n", (error as Error).stack?.split("\n").slice(0, 8).join("\n")) }
  for (const r of runtimes) await r.dispose()
}, 60_000)
