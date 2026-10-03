import assert from "node:assert/strict"
import { cp, mkdir, symlink, writeFile } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import { realClock, realTimers, type Clock, type Timers } from "../../packages/protocol/src/timers"
import { closeWorlds, expectOk, openWorld, rpc } from "../../tests/acceptance/world"

type Observation = {
  type: "tend_fixture_surface"
  active: string[]
  all: string[]
  description: string
}

const observer = `export default function(pi) {
  let timer, previous = '';
  pi.on('session_start', () => {
    const sample = () => {
      const tools = pi.getAllTools();
      const next = JSON.stringify({type: 'tend_fixture_surface', active: pi.getActiveTools(),
        all: tools.map(tool => tool.name), description: tools.find(tool => tool.name === 'tend')?.description ?? ''});
      if (next !== previous) { previous = next; process.stdout.write(next + String.fromCharCode(10)); }
    };
    sample(); timer = setInterval(sample, 20);
  });
  pi.on('session_shutdown', () => clearInterval(timer));
}`

export type LivePiIo = {
  readonly clock: Clock & Timers
  readonly environment: Readonly<Record<string, string | undefined>>
  readonly spawn: typeof Bun.spawn
}

const launchProbe = async (
  pi: string, root: string, io: LivePiIo, adapter?: string,
  credential?: { socket: string; token: string },
) => {
  await mkdir(root, { mode: 0o700 })
  const agent = join(root, "agent")
  await mkdir(agent, { mode: 0o700 })
  const observerPath = join(root, "observer.ts")
  await writeFile(observerPath, observer)
  const env = Object.fromEntries(Object.entries(io.environment).filter(([name]) => !name.startsWith("TEND_")))
  Object.assign(env, { PI_CODING_AGENT_DIR: agent, PI_OFFLINE: "1", PI_TELEMETRY: "0" })
  if (credential) Object.assign(env, { TEND_SOCKET: credential.socket, TEND_SESSION_TOKEN: credential.token })
  const child = io.spawn([
    pi, "--offline", "--no-session", "--no-context-files", "--no-extensions",
    "--no-skills", "--no-prompt-templates", "--no-themes", "--mode", "rpc",
    "--provider", "openai", "--model", "gpt-5.5",
    ...(adapter ? ["--extension", adapter] : []), "--extension", observerPath,
  ], { cwd: root, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
  const observations: Observation[] = []
  const states = new Map<string, { sessionId: string }>()
  let outputBytes = 0
  let readerFailure: unknown
  let stopped: Promise<void> | undefined
  const read = async (stream: ReadableStream<Uint8Array>) => {
    let pending = ""
    const decoder = new TextDecoder()
    for await (const chunk of stream) {
      outputBytes += chunk.byteLength
      if (outputBytes > 1024 * 1024) throw new Error("Pi probe exceeded its output budget")
      pending += decoder.decode(chunk, { stream: true })
      let at: number
      while ((at = pending.indexOf("\n")) >= 0) {
        const line = pending.slice(0, at)
        pending = pending.slice(at + 1)
        let value
        try { value = JSON.parse(line) } catch { continue }
        if (value.type === "tend_fixture_surface") observations.push(value)
        if (value.type === "response" && value.command === "get_state" && value.success) states.set(value.id, value.data)
      }
    }
  }
  // Pi redirects extension stdout to stderr; both streams must be drained.
  const readers = [read(child.stdout), read(child.stderr)].map(result => result.catch(error => {
    readerFailure = error
    child.kill()
  }))
  const wait = async <T>(label: string, select: () => T | undefined): Promise<T> => {
    const deadline = io.clock.now() + 15_000
    while (io.clock.now() < deadline) {
      if (readerFailure) throw readerFailure
      const selected = select()
      if (selected !== undefined) return selected
      if (child.exitCode !== null) throw new Error(`Pi exited before ${label}`)
      await new Promise<void>(resolve => { io.clock.setTimeout(resolve, 20) })
    }
    throw new Error(`Timed out waiting for ${label}`)
  }
  return {
    surface: (accept: (value: Observation) => boolean = () => true) => wait("tool catalogue", () => observations.find(accept)),
    state: async (id: string) => {
      child.stdin.write(`${JSON.stringify({ id, type: "get_state" })}\n`)
      return wait("Pi session identity", () => states.get(id))
    },
    stop: () => stopped ??= (async () => {
      let inputClosed: Promise<unknown>
      try { inputClosed = Promise.resolve(child.stdin.end()) }
      catch (error) { inputClosed = Promise.reject(error) }
      child.kill()
      const escalation = io.clock.setTimeout(() => child.kill("SIGKILL"), 1000)
      try {
        const results = await Promise.allSettled([child.exited, inputClosed, ...readers])
        const failures = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
        if (readerFailure) failures.push(readerFailure)
        if (failures.length) throw new AggregateError(failures, "Pi probe child cleanup failed")
      } finally { io.clock.clearTimeout(escalation) }
    })(),
  }
}

export const verifyLivePiScope = async (pi: string, cli: string, io: LivePiIo) => {
  for (const path of [pi, cli]) {
    if (!isAbsolute(path) || !await Bun.file(path).exists()) throw new Error("Pi and Tend CLI paths must name existing absolute files")
  }
  const world = await openWorld()
  let probe: Awaited<ReturnType<typeof launchProbe>> | undefined
  let primaryFailure: unknown
  try {
    const adapter = join(world.root, "pi-adapter.ts")
    await cp(join(import.meta.dir, "../../apps/daemon/src/agents/pi-extension.ts"), adapter)
    await mkdir(join(world.root, "bin"))
    await symlink(cli, join(world.root, "bin", "tend"))
    probe = await launchProbe(pi, join(world.root, "plain"), io)
    const plain = await probe.surface()
    assert.equal(plain.all.includes("tend"), false)
    await probe.stop(); probe = undefined
    probe = await launchProbe(pi, join(world.root, "unbound"), io, adapter)
    const unbound = await probe.surface()
    assert.deepEqual([...unbound.active].sort(), [...plain.active].sort())
    assert.deepEqual([...unbound.all].sort(), [...plain.all].sort())
    await probe.stop(); probe = undefined
    for (const id of ["alpha", "beta"]) {
      const directory = join(world.stationsRoot, id)
      await mkdir(directory)
      await writeFile(join(directory, "tend.station.ts"), `
import { defineStation, local, type Terminal } from 'tend'
const terminal: Terminal = { id: 'fixture', spawn: () => ({result: Promise.resolve('fixture-terminal'), retire: async () => {}}), alive: async () => true, kill: async () => {}, attach: () => ({argv: ['fixture']}) }
export default defineStation({id: '${id}', title: '${id}', machine: local({terminal}), sessionCapabilities: {forSession: () => [{resources: ['@action'], operations: ['actions.${id}.${id}']}]}, actions: {${id}: {description: 'Fixture ${id} action.', input: {}, async run() {return {source: '${id}'}}}}})
`)
    }
    await world.host.tick()
    const { id } = await expectOk(world, "sessions.spawn", { stationId: "alpha", displayName: "Pi scope fixture", launch: { executable: "fixture" } })
    const token = world.writer.current().stations.flatMap(station => station.sessions).find(session => session.id === id)!.token
    probe = await launchProbe(pi, join(world.root, "bound"), io, adapter, { socket: world.socketPath, token })
    const before = await probe.surface(value => value.description.includes("actions.alpha.alpha"))
    const beforeState = await probe.state("before")
    assert.equal(typeof beforeState.sessionId, "string")
    await expectOk(world, "sessions.move", { id, stationId: "beta" })
    const after = await probe.surface(value => value.description.includes("actions.beta.beta") && !value.description.includes("actions.alpha.alpha"))
    const afterState = await probe.state("after")
    assert.equal(afterState.sessionId, beforeState.sessionId)
    assert.equal(world.writer.current().stations.find(station => station.id === "beta")?.sessions.some(session => session.id === id), true)
    assert.deepEqual([...after.active].sort(), [...plain.active, "tend"].sort())
    assert.deepEqual([...before.active].sort(), [...after.active].sort())
    const accepted = await rpc(world, "actions.beta.beta", { invocationId: "pi-scope-beta" }, token)
    const refused = await rpc(world, "actions.alpha.alpha", { invocationId: "pi-scope-alpha" }, token)
    assert.equal(accepted.status, 200)
    assert.equal(refused.status, 400)
    await probe.stop(); probe = undefined
    return { bunVersion: Bun.version, plainActiveTools: plain.active, unboundUnchanged: true,
      boundActiveTools: after.active, catalogueChangedAfterMove: true, samePiSession: true,
      sameTendSession: true, acceptedStatus: accepted.status, refusedStatus: refused.status,
      modelPromptSent: false, terminalFixture: true }
  } catch (error) {
    primaryFailure = error
    throw error
  } finally {
    const cleanupFailures: unknown[] = []
    try { await probe?.stop() } catch (error) { cleanupFailures.push(error) }
    try { await closeWorlds() } catch (error) { cleanupFailures.push(error) }
    if (cleanupFailures.length) throw new AggregateError(
      primaryFailure === undefined ? cleanupFailures : [primaryFailure, ...cleanupFailures],
      "Pi scope verification cleanup failed",
    )
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length !== 4 || args[0] !== "--pi" || args[2] !== "--cli") {
    throw new Error("Usage: bun run tooling/verification/live-pi-scope.ts --pi /absolute/pi --cli /absolute/tend")
  }
  console.log(JSON.stringify(await verifyLivePiScope(args[1]!, args[3]!, { clock: { ...realClock, ...realTimers }, environment: process.env, spawn: Bun.spawn }), null, 2))
}
