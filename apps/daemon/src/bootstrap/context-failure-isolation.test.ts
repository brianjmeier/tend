import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const contextSource = (id: string) => `
import { defineContext, local } from "tend"
const terminal = {
  id: "isolated-test", spawn: () => ({ result: Promise.resolve("test"), retire: async () => {} }),
  alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["true"] }),
}
export default defineContext({ id: ${JSON.stringify(id)}, title: ${JSON.stringify(id)}, machine: local({ terminal }),
  actions: { echo: { description: "Echo health", input: {}, run: async () => ({ healthy: true }) } },
})
`

const launch = (root: string) => {
  const socket = join(root, "state", "tend.sock")
  const child = Bun.spawn([
    process.execPath, new URL("./daemon-sidecar.ts", import.meta.url).pathname,
    "--socket-path", socket, "--contexts-directory", join(root, "contexts"),
    "--linux-runtime-path", join(root, "unused.gz"),
    "--linux-daemon-bundle-path", join(root, "unused.mjs"),
    "--linux-artifact-descriptor-path", join(root, "unused.json"),
  ], { stdout: "pipe", stderr: "pipe" })
  const stderr = new Response(child.stderr).text()
  const stdout = new Response(child.stdout).text()
  const request = (path: string, init?: RequestInit) => fetch(`http://tend.local${path}`, {
    ...init, unix: socket, signal: AbortSignal.timeout(2_000),
  })
  return {
    child, stderr, request,
    stop: async () => {
      if (child.exitCode === null) child.kill("SIGTERM")
      await Promise.all([child.exited, stderr, stdout])
      await rm(root, { recursive: true, force: true })
    },
  }
}

type Board = { contexts: Array<{ id: string; title: string; frame: { kind: string; detail: string } | null }> }
const snapshot = async (request: ReturnType<typeof launch>["request"]): Promise<Board> => {
  const response = await request("/v1/board/stream")
  expect(response.ok).toBe(true)
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let text = ""
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) throw new Error("Board stream ended before its snapshot")
      text += decoder.decode(chunk.value, { stream: true })
      let end: number
      while ((end = text.indexOf("\n")) >= 0) {
        const line = JSON.parse(text.slice(0, end))
        text = text.slice(end + 1)
        if (line.type === "snapshot") return line.snapshot
      }
    }
  } finally { await reader.cancel() }
}

test("an isolated daemon serves healthy work and actionable context failures, then recovers in place", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-context-isolation-"))
  const contexts = join(root, "contexts")
  for (const name of ["healthy", "invalid", "transfer"]) await mkdir(join(contexts, name), { recursive: true })
  await writeFile(join(contexts, "outside.ts"), "export const value = 1")
  await writeFile(join(contexts, "healthy", "tend.context.ts"), contextSource("healthy"))
  await writeFile(join(contexts, "invalid", "tend.context.ts"), "export default { id: 'invalid' }")
  const transferPath = join(contexts, "transfer", "tend.context.ts")
  await writeFile(transferPath, 'import "../outside"\n' + contextSource("transfer"))
  const daemon = launch(root)
  try {
    let health: Response | undefined
    for (let attempt = 0; attempt < 200; attempt++) {
      health = await daemon.request("/v1/health").catch(() => undefined)
      if (health?.ok) break
      if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
      await Bun.sleep(25)
    }
    expect(health?.ok).toBe(true)
    const identity = await health!.json() as { daemonInstanceId: string }
    const first = await snapshot(daemon.request)
    expect(first.contexts.find(c => c.id === "healthy")?.frame).toBeNull()
    expect(first.contexts.find(c => c.id === "dir:transfer")).toMatchObject({
      title: "transfer", frame: { kind: "reload-failing", detail: expect.stringContaining("outside that context") },
    })
    expect(first.contexts.find(c => c.id === "dir:invalid")?.frame?.kind).toBe("reload-failing")
    const action = await daemon.request("/v1/rpc/actions.healthy.echo", { method: "POST", body: "{}" })
    expect(action.ok).toBe(true)
    expect(await action.json()).toEqual({ healthy: true })
    await writeFile(transferPath, contextSource("transfer"))
    await writeFile(join(contexts, "invalid", "tend.context.ts"), contextSource("invalid"))
    let repaired = first
    for (let attempt = 0; attempt < 100; attempt++) {
      repaired = await snapshot(daemon.request)
      if (repaired.contexts.length === 3 && repaired.contexts.every(c => c.frame === null)) break
      await Bun.sleep(50)
    }
    expect(repaired.contexts.map(c => c.id).sort()).toEqual(["healthy", "invalid", "transfer"])
    expect(repaired.contexts.every(c => c.frame === null)).toBe(true)
    expect(await (await daemon.request("/v1/health")).json()).toMatchObject(identity)
  } finally { await daemon.stop() }
}, 20_000)

/* An undecodable state document is no longer a boot failure (CS-05): it is
   set aside by name, the daemon boots from the newest decodable document —
   here, none — and the board serves empty. The file itself is kept whole. */
test("an unsafe state-document.json is set aside and the daemon still serves health and an empty board", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-context-global-failure-"))
  await mkdir(join(root, "contexts"), { mode: 0o700 })
  await mkdir(join(root, "state"), { mode: 0o700 })
  await writeFile(join(root, "state", "state-document.json"), "{invalid", { mode: 0o600 })
  const daemon = launch(root)
  try {
    let health: Response | undefined
    for (let attempt = 0; attempt < 100 && !health?.ok; attempt++) {
      health = await daemon.request("/v1/health").catch(() => undefined)
      if (!health?.ok) await Bun.sleep(50)
    }
    expect(health?.ok).toBe(true)
    expect((await snapshot(daemon.request)).contexts).toEqual([])
    const rejected = (await readdir(join(root, "state"))).filter((name) => name.startsWith("state-document.json.rejected-"))
    expect(rejected).toHaveLength(1)
    expect(await readFile(join(root, "state", rejected[0]!), "utf8")).toBe("{invalid")
  } finally { await daemon.stop() }
}, 20_000)

for (const [file, content] of [
  ["source-publication-authority.json", "{}"],
] as const) {
  test(`unsafe ${file} still refuses startup before health or board is served`, async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-context-global-failure-"))
    await mkdir(join(root, "contexts"), { mode: 0o700 })
    await mkdir(join(root, "state"), { mode: 0o700 })
    await writeFile(join(root, "state", file), content, { mode: 0o600 })
    const daemon = launch(root)
    try {
      expect(await Promise.race([daemon.child.exited, Bun.sleep(5_000).then(() => "timeout")])).toBe(1)
      await expect(daemon.request("/v1/health")).rejects.toThrow()
      await expect(daemon.request("/v1/board/stream")).rejects.toThrow()
      expect(await readFile(join(root, "state", file), "utf8")).toBe(content)
    } finally { await daemon.stop() }
  }, 10_000)
}
