import assert from "node:assert/strict"
import { mkdir, symlink, writeFile } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import { pi as piProgram } from "../../packages/tend/src/agents"
import { materializeProgramAdapters, createProgramAdapterPathPolicy } from "../../apps/daemon/src/agents/source"
import { piTransport } from "../../packages/tend/src/agents"
import { spawnTransport } from "../../apps/daemon/src/conversations/transport-client"
import type { ConversationEvent } from "../../packages/tend/src/index"
import { collectStationTransferSnapshot } from "../../apps/daemon/src/stations/station-discovery"
import { closeWorlds, openWorld } from "../../tests/acceptance/world"

const isolatedArgs = ["--offline", "--no-context-files", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-themes", "--no-tools", "--provider", "openai", "--model", "gpt-5.5"]
const skills = (data: any): Array<{ name: string; sourceInfo: unknown }> => data.commands.filter((entry: any) => entry.source === "skill").map(({ name, sourceInfo }: any) => ({ name, sourceInfo }))

/** Registration and immutable-launch proof only. No prompt or model request. */
export const verifyLivePiGuidance = async (executable: string) => {
  if (!isAbsolute(executable) || !await Bun.file(executable).exists()) throw new Error("Pass an existing absolute Pi executable.")
  const world = await openWorld()
  let primary: unknown
  try {
    const station = join(world.stationsRoot, "guidance")
    await mkdir(station)
    const custom = "---\nname: authored-pairing\ndescription: Private custom pairing preferences.\n---\nDiscuss alternatives before drawing.\n"
    const authored = join(station, "guidance.ts")
    await writeFile(authored, `export default ${JSON.stringify(custom)}\n`)
    await writeFile(join(station, "tend.station.ts"), `
import { defineStation, local } from 'tend'
import { pi } from 'tend/agents'
import guidance from './guidance'
const terminal = {id:'fixture',spawn:()=>({result:Promise.resolve('fixture'),retire:async()=>{}}),alive:async()=>false,kill:async()=>{},attach:()=>({argv:['fixture']})}
export default defineStation({id:'guidance',title:'Guidance',machine:local({terminal,agent:pi({guidance:{source:guidance}})})})
`)
    await world.host.tick()
    const transfer = await collectStationTransferSnapshot(station, world.runtime)
    const transferred = transfer.files.find(file => file.path === "guidance.ts")
    assert.ok(transferred)
    assert.equal(Buffer.from(transferred.contents, "base64").toString("utf8"), `export default ${JSON.stringify(custom)}\n`)
    const summaries: Record<string, unknown> = {}
    for (const [name, guidance] of [["default", undefined], ["custom", { source: custom }], ["disabled", false]] as const) {
      const root = join(world.root, name)
      await mkdir(root, { mode: 0o700 })
      const program = piProgram({ executable, args: isolatedArgs, ...(guidance === undefined ? {} : { guidance }) })
      const { id } = await world.conversations.spawnInto("guidance", {
        displayName: name, cwd: root,
        env: { PI_CODING_AGENT_DIR: root, PI_OFFLINE: "1" },
        program,
      })
      const before = skills((await world.conversations.agentInfo(id)).commands)
      assert.deepEqual(before.map(entry => entry.name).sort(), name === "default" ? ["skill:tend-board", "skill:tend-pairing"] : name === "custom" ? ["skill:authored-pairing", "skill:tend-board"] : ["skill:tend-board"])
      await world.restart()
      await world.conversations.revive(id, { program })
      assert.deepEqual(skills((await world.conversations.agentInfo(id)).commands), before)
      summaries[name] = before
      await world.conversations.rest(id)
    }
    const raw = async (binary: string, name: string, extra: Record<string, string> = {}) => {
      const root = join(world.root, name)
      await mkdir(root, { mode: 0o700 })
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("TEND_")))
      const client = await spawnTransport({ executable: binary, args: [...isolatedArgs, "--mode", "rpc", "--no-session"], cwd: root, env: { ...env, ...extra, PI_CODING_AGENT_DIR: root, PI_OFFLINE: "1" } }, { scope: world.runtime.scope("services"), transport: piTransport(), probeTimeoutMs: 15_000 })
      try {
        /* The probe's describe already spoke: pi's own command list rides
           the description's `detail`. */
        const described: Extract<ConversationEvent, { kind: "described" }>[] = []
        client.events(event => { if (event.kind === "described") described.push(event) })
        const outcome = await client.send({ kind: "describe" })
        assert.equal(outcome.kind, "accepted")
        const detail = described.at(-1)?.program.detail as { commands?: unknown } | undefined
        assert.ok(detail?.commands)
        return skills(detail.commands)
      } finally { await client.close() }
    }
    assert.deepEqual(await raw(executable, "plain-before"), [])
    const adapters = await materializeProgramAdapters({ stateDirectory: world.stateDirectory })
    const actualBin = join(world.root, "actual-bin")
    await mkdir(actualBin)
    await symlink(executable, join(actualBin, "pi"))
    const terminal = await raw(join(adapters.binDirectory, "pi"), "terminal", createProgramAdapterPathPolicy(adapters.binDirectory).environmentFor(`${actualBin}:${process.env.PATH}`))
    assert.deepEqual(terminal.map(entry => entry.name).sort(), ["skill:tend-board", "skill:tend-pairing"])
    assert.deepEqual(await raw(executable, "plain-after"), [])
    assert.equal(await Bun.file(authored).text(), `export default ${JSON.stringify(custom)}\n`)
    return { bunVersion: Bun.version, ...summaries, terminal, importedSourceTransferred: true, authoredSourceUnchanged: true, nonTendUnchanged: true, modelPromptSent: false, proof: "skill registration, source identity and revive; not model behavior" }
  } catch (error) { primary = error; throw error }
  finally {
    try { await closeWorlds() }
    catch (cleanup) { throw new AggregateError(primary === undefined ? [cleanup] : [primary, cleanup], "Pi guidance cleanup failed") }
  }
}

if (import.meta.main) {
  if (process.argv[2] !== "--pi" || process.argv.length !== 4) throw new Error("Usage: bun run tooling/verification/live-pi-guidance.ts --pi /absolute/pi")
  console.log(JSON.stringify(await verifyLivePiGuidance(process.argv[3]!), null, 2))
}
