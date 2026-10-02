/** One owned sidecar daemon process — the second machine of a two-daemon
 *  acceptance world, reached over its Unix socket as `machineId`. */
import { expect } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

const daemonSource = resolve(import.meta.dir, "../../apps/daemon/src")

export type Owned = { stop(): Promise<void> }
/** One owned sidecar daemon process, ready on its socket; stop asserts a clean exit. */
export const startPeerDaemon = async (root: string, socket: string, machineId: string): Promise<Owned> => {
  const state = join(root, "state"), stations = join(root, "stations"), manifest = join(root, "artifact-manifest")
  for (const path of [state, stations]) await mkdir(path, { mode: 0o700 })
  await writeFile(manifest, `runtime ${"a".repeat(64)}\ndaemon ${"b".repeat(64)}\n`, { mode: 0o600 })
  const child = Bun.spawn([process.execPath, join(daemonSource, "bootstrap/daemon-sidecar.ts"), "--socket-path", socket, "--state-directory", state,
    "--stations-directory", stations, "--machine-id", machineId, "--artifact-manifest-path", manifest], { stdout: "pipe", stderr: "pipe", stdin: "ignore" })
  const output = new Response(child.stdout).text(), errors = new Response(child.stderr).text()
  let stopped: Promise<void> | undefined
  const stop = () => stopped ??= (async () => {
    child.kill("SIGTERM")
    const exited = await Promise.race([child.exited, Bun.sleep(8000).then(() => undefined)])
    if (exited === undefined) { child.kill("SIGKILL"); await child.exited }
    await output
    expect(exited, await errors).toBe(0)
  })()
  for (let attempt = 0; attempt < 400; attempt++) {
    const response = await fetch("http://tend.local/v1/health", { unix: socket }).catch(() => undefined)
    await response?.arrayBuffer()
    if (response?.ok) return { stop }
    if (child.exitCode !== null) throw new Error(`The peer daemon exited ${child.exitCode}: ${await errors}`)
    await Bun.sleep(25)
  }
  await stop().catch(() => undefined)
  throw new Error("The peer daemon did not become ready.")
}

