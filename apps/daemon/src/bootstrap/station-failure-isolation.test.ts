import { expect, test } from "bun:test"
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { daemonLogPathFor } from "../runtime/daemon-log"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const stationSource = (id: string) => `
import { defineStation, local } from "tend"
const terminal = {
  id: "isolated-test", spawn: () => ({ result: Promise.resolve("test"), retire: async () => {} }),
  alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["true"] }),
}
export default defineStation({ starterBoard: "blank", childRoles: [], id: ${JSON.stringify(id)}, title: ${JSON.stringify(id)}, machine: local({ terminal }),
  actions: { echo: { description: "Echo health", input: {}, run: async () => ({ healthy: true }) } },
})
`

const launch = (root: string) => {
  const socket = join(root, "state", "tend.sock")
  const child = Bun.spawn([
    process.execPath, new URL("./daemon-sidecar.ts", import.meta.url).pathname,
    "--socket-path", socket, "--stations-directory", join(root, "stations"),
    "--linux-runtime-path", join(root, "unused.gz"),
    "--linux-daemon-bundle-path", join(root, "unused.mjs"),
    "--linux-artifact-descriptor-path", join(root, "unused.json"),
  ], { env: { ...process.env, CLOUDSDK_CONFIG: root }, stdout: "pipe", stderr: "pipe" })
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

type Board = { stations: Array<{ id: string; title: string; frame: { kind: string; detail: string } | null }> }
const waitForHealth = async (daemon: ReturnType<typeof launch>): Promise<Response> => {
  for (;;) {
    const health = await daemon.request("/v1/health").catch(() => undefined)
    if (health?.ok) return health
    if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
    await Bun.sleep(25)
  }
}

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

test("an isolated daemon serves healthy work and actionable station failures, then recovers in place", async () => {
  const root = await temporary.create("tend-station-isolation-")
  const stations = join(root, "stations")
  for (const name of ["healthy", "invalid", "transfer"]) await mkdir(join(stations, name), { recursive: true })
  await writeFile(join(stations, "outside.ts"), "export const value = 1")
  await writeFile(join(stations, "healthy", "tend.station.ts"), stationSource("healthy"))
  await writeFile(join(stations, "invalid", "tend.station.ts"), "export default { id: 'invalid' }")
  const transferPath = join(stations, "transfer", "tend.station.ts")
  await writeFile(transferPath, 'import "../outside"\n' + stationSource("transfer"))
  const daemon = launch(root)
  try {
    const health = await waitForHealth(daemon)
    expect(health.ok).toBe(true)
    const identity = await health.json() as { daemonInstanceId: string }
    let first = await snapshot(daemon.request)
    for (;;) {
      const isSettled = ["healthy", "dir:invalid", "dir:transfer"].every(id =>
        first.stations.some(station => station.id === id))
      if (isSettled && first.stations.find(c => c.id === "healthy")?.frame === null) break
      if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
      await Bun.sleep(50)
      first = await snapshot(daemon.request)
    }
    expect(first.stations.find(c => c.id === "healthy")?.frame).toBeNull()
    expect(first.stations.find(c => c.id === "dir:transfer")).toMatchObject({
      title: "transfer", frame: { kind: "reload-failing", detail: expect.stringContaining("outside that station") },
    })
    expect(first.stations.find(c => c.id === "dir:invalid")?.frame?.kind).toBe("reload-failing")
    const action = await daemon.request("/v1/rpc/actions.healthy.echo", { method: "POST", body: "{}" })
    expect(action.ok).toBe(true)
    expect(await action.json()).toEqual({ healthy: true })
    await writeFile(transferPath, stationSource("transfer"))
    await writeFile(join(stations, "invalid", "tend.station.ts"), stationSource("invalid"))
    let repaired = first
    for (;;) {
      repaired = await snapshot(daemon.request)
      const ready = ["healthy", "invalid", "transfer"].every(id =>
        repaired.stations.some(station => station.id === id && station.frame === null))
      if (ready) break
      if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
      await Bun.sleep(50)
    }
    expect(repaired.stations.map(c => c.id).sort()).toEqual(["healthy", "invalid", "transfer"])
    expect(repaired.stations.every(c => c.frame === null)).toBe(true)
    expect(await (await daemon.request("/v1/health")).json()).toMatchObject(identity)
  } finally { await daemon.stop() }
}, 60_000)

const leakingSource = `
import { defineStation, local } from "tend"
const terminal = {
  id: "isolated-test", spawn: () => ({ result: Promise.resolve("test"), retire: async () => {} }),
  alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["true"] }),
}
const started = crypto.randomUUID()
export default defineStation({ starterBoard: "blank", childRoles: [], id: "leaky", title: "Leaky", machine: local({ terminal }),
  actions: {
    leak: { description: "Arm a timer whose promise rejects with nobody listening", input: {}, run: () => {
      setTimeout(() => { Promise.reject(new Error("The leaky timer failed with nobody listening.")) }, 0)
      return { armed: true }
    } },
    started: { description: "When this activation's code was evaluated", input: {}, run: () => ({ started }) },
  },
})
`

test("a station whose timer rejects with nobody listening is reported and restarted alone; the daemon and the other stations keep serving", async () => {
  const root = await temporary.create("tend-station-leak-")
  const stations = join(root, "stations")
  for (const name of ["healthy", "leaky"]) await mkdir(join(stations, name), { recursive: true })
  await writeFile(join(stations, "healthy", "tend.station.ts"), stationSource("healthy"))
  await writeFile(join(stations, "leaky", "tend.station.ts"), leakingSource)
  const daemon = launch(root)
  try {
    const health = await waitForHealth(daemon)
    const identity = await health.json() as { daemonInstanceId: string }
    const call = async (path: string) => {
      const answer = await daemon.request(path, { method: "POST", body: "{}" })
      expect(answer.ok).toBe(true)
      return answer.json() as Promise<Record<string, unknown>>
    }
    for (;;) {
      const board = await snapshot(daemon.request)
      if (["healthy", "leaky"].every(id => board.stations.some(station => station.id === id && station.frame === null))) break
      if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
      await Bun.sleep(50)
    }
    const before = await call("/v1/rpc/actions.leaky.started")
    expect(await call("/v1/rpc/actions.leaky.leak")).toEqual({ armed: true })
    let board = await snapshot(daemon.request)
    for (;;) {
      if (board.stations.find(station => station.id === "leaky")?.frame?.kind === "restarted-after-failure") break
      if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
      await Bun.sleep(50)
      board = await snapshot(daemon.request)
    }
    expect(board.stations.find(station => station.id === "leaky")?.frame).toEqual({
      kind: "restarted-after-failure", detail: expect.stringContaining("The leaky timer failed with nobody listening."),
    })
    expect(daemon.child.exitCode).toBeNull()
    expect(await (await daemon.request("/v1/health")).json()).toMatchObject(identity)
    expect(await call("/v1/rpc/actions.healthy.echo")).toEqual({ healthy: true })
    expect((await call("/v1/rpc/actions.leaky.started")).started).not.toBe(before.started)
    const log = await readFile(daemonLogPathFor(join(root, "state")), "utf8")
    expect(log).toContain('the station "leaky" failed with nobody listening')
    expect(log).not.toContain("Fatal unhandled rejection")
  } finally { await daemon.stop() }
}, 60_000)

test("a station restarted once that fails again stays stopped with its failure until the person restarts it; no pin is needed", async () => {
  const root = await temporary.create("tend-station-stop-")
  const stations = join(root, "stations")
  for (const name of ["healthy", "leaky"]) await mkdir(join(stations, name), { recursive: true })
  await writeFile(join(stations, "healthy", "tend.station.ts"), stationSource("healthy"))
  await writeFile(join(stations, "leaky", "tend.station.ts"), leakingSource)
  const daemon = launch(root)
  try {
    await waitForHealth(daemon)
    const post = (path: string, body: object = {}) => daemon.request(path, { method: "POST", body: JSON.stringify(body) })
    const call = async (path: string, body: object = {}) => {
      const answer = await post(path, body)
      expect(answer.ok).toBe(true)
      return answer.json() as Promise<Record<string, unknown>>
    }
    const frameOf = async (): Promise<{ kind: string; detail: string } | null | undefined> =>
      (await snapshot(daemon.request)).stations.find(station => station.id === "leaky")?.frame
    const until = async (probe: (frame: { kind: string; detail: string } | null | undefined) => boolean) => {
      for (;;) {
        const frame = await frameOf()
        if (probe(frame)) return frame
        if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
        await Bun.sleep(50)
      }
    }
    await until(frame => frame === null)
    await rm(join(root, "state", "station-pins"), { recursive: true, force: true })
    await call("/v1/rpc/actions.leaky.leak")
    await until(frame => frame?.kind === "restarted-after-failure")
    await call("/v1/rpc/actions.leaky.leak")
    expect(await until(frame => frame?.kind === "stopped-after-failure")).toEqual({
      kind: "stopped-after-failure", detail: expect.stringContaining("The leaky timer failed with nobody listening."),
    })
    expect((await post("/v1/rpc/actions.leaky.started")).ok).toBe(false)
    expect(await call("/v1/rpc/actions.healthy.echo")).toEqual({ healthy: true })
    expect(daemon.child.exitCode).toBeNull()
    await call("/v1/rpc/host.restart", { stationId: "leaky" })
    await until(frame => frame === null)
    expect(await call("/v1/rpc/actions.leaky.started")).toHaveProperty("started")
    await call("/v1/rpc/actions.leaky.leak")
    await until(frame => frame?.kind === "restarted-after-failure")
    const log = await readFile(daemonLogPathFor(join(root, "state")), "utf8")
    expect(log).not.toContain("Fatal unhandled rejection")
  } finally { await daemon.stop() }
}, 60_000)

const reloadingSource = (generation: number) => `
import { defineStation, local } from "tend"
const terminal = {
  id: "isolated-test", spawn: () => ({ result: Promise.resolve("test"), retire: async () => {} }),
  alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["true"] }),
}
let waiting = false
export default defineStation({ starterBoard: "blank", childRoles: [], id: "reloading", title: "Reloading", machine: local({ terminal }),
  loop: { every: "1m", run: async (_tend, ctx) => {
    void new Promise((_, reject) => ctx.signal.addEventListener("abort", () => { reject(ctx.signal.reason) }, { once: true }))
    waiting = true
    await new Promise((resolve) => ctx.signal.addEventListener("abort", resolve, { once: true }))
  } },
  actions: {
    waiting: { description: "Whether this activation's pass waits on its signal", input: {}, run: () => ({ waiting, generation: ${generation} }) },
  },
})
`

test("reloading a station while its loop pass waits on signal-tied work leaves the daemon serving; the stopped pass's abort is reported against the station", async () => {
  const root = await temporary.create("tend-station-reload-abort-")
  const stations = join(root, "stations")
  await mkdir(join(stations, "reloading"), { recursive: true })
  const sourcePath = join(stations, "reloading", "tend.station.ts")
  await writeFile(sourcePath, reloadingSource(1))
  const daemon = launch(root)
  try {
    const health = await waitForHealth(daemon)
    const identity = await health.json() as { daemonInstanceId: string }
    const waiting = async (): Promise<{ waiting: boolean; generation: number } | undefined> => {
      const answer = await daemon.request("/v1/rpc/actions.reloading.waiting", { method: "POST", body: "{}" }).catch(() => undefined)
      return answer?.ok ? await answer.json() as { waiting: boolean; generation: number } : undefined
    }
    const until = async (probe: (seen: { waiting: boolean; generation: number } | undefined) => boolean) => {
      for (;;) {
        if (probe(await waiting())) return
        if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
        await Bun.sleep(50)
      }
    }
    await until(seen => seen?.waiting === true && seen.generation === 1)
    await writeFile(sourcePath, reloadingSource(2))
    await until(seen => seen?.waiting === true && seen.generation === 2)
    await Bun.sleep(500)
    expect(daemon.child.exitCode).toBeNull()
    expect(await (await daemon.request("/v1/health")).json()).toMatchObject(identity)
    const log = await readFile(daemonLogPathFor(join(root, "state")), "utf8")
    expect(log).toContain('[tend] the "reloading" loop pass was stopped while work it did not await was pending; that work ended with the stop:')
    expect(log).not.toContain("Fatal unhandled rejection")
  } finally { await daemon.stop() }
}, 60_000)

test("a local daemon answers health and logs ready while a station build waits, then publishes it live", async () => {
  const root = await temporary.create("tend-station-serving-first-")
  const release = join(root, "release")
  await mkdir(join(root, "stations", "gated"), { recursive: true })
  await writeFile(join(root, "stations", "gated", "tend.station.ts"), `
import { existsSync } from "node:fs"
import { defineStation, local } from "tend"
while (!existsSync(${JSON.stringify(release)})) await new Promise((resolve) => setTimeout(resolve, 20))
const terminal = { id: "gated", spawn: () => ({ result: Promise.resolve("test"), retire: async () => {} }),
  alive: async () => true, kill: async () => {}, attach: () => ({ argv: ["true"] }) }
export default defineStation({ starterBoard: "blank", childRoles: [], id: "gated", title: "Gated", machine: local({ terminal }) })
`)
  const daemon = launch(root)
  const logPath = daemonLogPathFor(join(root, "state"))
  const until = async (probe: (log: string) => boolean): Promise<string> => {
    const deadline = performance.now() + 15_000
    for (;;) {
      const log = await readFile(logPath, "utf8")
      if (probe(log)) return log
      if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
      if (performance.now() > deadline) throw new Error(`The daemon did not reach the expected state within 15 s: ${log}`)
      await Bun.sleep(50)
    }
  }
  try {
    const health = await waitForHealth(daemon)
    expect(health.ok).toBe(true)
    expect(await until((log) => log.includes("Tend daemon ready."))).not.toContain("Boot: local hosting pass done")
    await writeFile(release, "")
    await until((log) => log.includes("Boot: local hosting pass done"))
    const deadline = performance.now() + 15_000
    let board = await snapshot(daemon.request)
    while (board.stations.find(c => c.id === "gated")?.frame !== null) {
      if (daemon.child.exitCode !== null) throw new Error(await daemon.stderr)
      if (performance.now() > deadline) throw new Error(`The gated station never went live: ${JSON.stringify(board)}`)
      await Bun.sleep(50)
      board = await snapshot(daemon.request)
    }
  } finally { await daemon.stop() }
}, 30_000)

test("an unsafe state-document.json is set aside and the daemon still serves health and an empty board", async () => {
  const root = await temporary.create("tend-station-global-failure-")
  await mkdir(join(root, "stations"), { mode: 0o700 })
  await mkdir(join(root, "state"), { mode: 0o700 })
  await writeFile(join(root, "state", "state-document.json"), "{invalid", { mode: 0o600 })
  const daemon = launch(root)
  try {
    const health = await waitForHealth(daemon)
    expect(health.ok).toBe(true)
    expect((await snapshot(daemon.request)).stations).toEqual([])
    const rejected = (await readdir(join(root, "state"))).filter((name) => name.startsWith("state-document.json.rejected-"))
    expect(rejected).toHaveLength(1)
    expect(await readFile(join(root, "state", rejected[0]!), "utf8")).toBe("{invalid")
  } finally { await daemon.stop() }
}, 20_000)

for (const [file, content] of [
  ["source-publication-authority.json", "{}"],
] as const) {
  test(`unsafe ${file} still refuses startup before health or board is served`, async () => {
    const root = await temporary.create("tend-station-global-failure-")
    await mkdir(join(root, "stations"), { mode: 0o700 })
    await mkdir(join(root, "state"), { mode: 0o700 })
    await writeFile(join(root, "state", file), content, { mode: 0o600 })
    const daemon = launch(root)
    try {
      expect(await daemon.child.exited).toBe(1)
      await expect(daemon.request("/v1/health")).rejects.toThrow()
      await expect(daemon.request("/v1/board/stream")).rejects.toThrow()
      expect(await readFile(join(root, "state", file), "utf8")).toBe(content)
    } finally { await daemon.stop() }
  }, 10_000)
}
