import assert from "node:assert/strict"
import { mkdir, writeFile } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import { pi as piProgram } from "../../packages/tend/src/agents"
import { RESERVED_SETTINGS } from "../../apps/daemon/src/conversations/conversation-state"
import { closeWorlds, expectOk, openWorld } from "../../tests/acceptance/world"

/** The value a program setting wears in a transcript: the program's own word. */
const worn = (transcript: { program: { settings: readonly { id: string; value?: unknown }[] } }, setting: string): unknown =>
  transcript.program.settings.find(entry => entry.id === setting)?.value

const programOptions = (executable: string) => ({
  executable,
  guidance: false as const,
  args: [
    "--offline", "--no-context-files", "--no-extensions", "--no-skills",
    "--no-prompt-templates", "--no-themes", "--no-tools",
    "--system-prompt", "Isolated configuration verification; no prompt will be sent.",
    "--provider", "openai", "--model", "gpt-5.5", "--thinking", "medium",
  ],
})

/** No prompt or provider call: exercise the installed program through Tend. */
export const verifyLivePi = async (executable: string) => {
  if (!isAbsolute(executable) || !await Bun.file(executable).exists()) {
    throw new Error("Pass an absolute path to an already installed Pi executable.")
  }
  const world = await openWorld()
  let primaryFailure: unknown
  try {
    /* The station declares the probe's program: a revive derives the launch
       again from the station's program, never from the spawn's. */
    const directory = join(world.stationsRoot, "live-pi")
    await mkdir(directory)
    await writeFile(join(directory, "tend.station.ts"), `
import { defineStation, local, type Terminal } from 'tend'
import { pi } from 'tend/agents'
const terminal: Terminal = {
  id: 'unused',
  spawn: () => ({ result: Promise.resolve('unused'), retire: async () => {} }),
  alive: async () => false, kill: async () => {}, attach: () => ({ argv: ['unused'] }),
}
const agent = pi(${JSON.stringify(programOptions(executable))})
export default defineStation({ id: 'live-pi', title: 'Live Pi verification', machine: local({ terminal, agent }) })
`)
    await world.host.tick()
    const agentDirectory = join(world.root, "pi-agent")
    const workDirectory = join(world.root, "pi-work")
    await mkdir(agentDirectory, { mode: 0o700 })
    await mkdir(workDirectory, { mode: 0o700 })
    const { id } = await world.conversations.spawnInto("live-pi", {
      displayName: "Real Pi configuration probe",
      cwd: workDirectory,
      env: { PI_CODING_AGENT_DIR: agentDirectory, PI_OFFLINE: "1", PI_TELEMETRY: "0" },
      program: piProgram(programOptions(executable)),
    })
    const before = await expectOk(world, "sessions.transcript", { id })
    const info = await expectOk(world, "sessions.agentInfo", { id })
    assert.equal(before.held, true)
    assert.equal(worn(before, RESERVED_SETTINGS.model), "openai/gpt-5.5", "Pi must provide the openai/gpt-5.5 model metadata")
    assert.equal(worn(before, RESERVED_SETTINGS.effort), "medium", "Pi must support medium/low thinking for this model")
    const thinkingLevel = "low"
    await expectOk(world, "sessions.configure", { id, setting: RESERVED_SETTINGS.effort, value: thinkingLevel })
    const configured = await expectOk(world, "sessions.transcript", { id })
    assert.equal(worn(configured, RESERVED_SETTINGS.effort), thinkingLevel)
    assert.equal(configured.held, true)
    await world.restart()
    const resting = await expectOk(world, "sessions.transcript", { id })
    assert.equal(resting.held, false)
    assert.equal(resting.status, "exited")
    await expectOk(world, "sessions.revive", { id })
    const revived = await expectOk(world, "sessions.transcript", { id })
    assert.equal(revived.held, true)
    assert.equal(worn(revived, RESERVED_SETTINGS.effort), thinkingLevel)
    assert.equal(worn(revived, RESERVED_SETTINGS.model), worn(configured, RESERVED_SETTINGS.model))
    assert.equal(revived.epoch, configured.epoch + 1)
    await expectOk(world, "sessions.archive", { id })
    return {
      bunVersion: Bun.version, executable,
      model: worn(revived, RESERVED_SETTINGS.model),
      beforeThinking: worn(before, RESERVED_SETTINGS.effort), configuredThinking: thinkingLevel,
      agentInfoFields: Object.keys(info).sort(),
      restedOnRestart: true, sameSessionRevived: true, revivedEpoch: revived.epoch,
      modelPromptSent: false, terminalFixture: true,
    }
  } catch (error) {
    primaryFailure = error
    throw error
  } finally {
    try { await closeWorlds() } catch (error) {
      throw new AggregateError(primaryFailure === undefined ? [error] : [primaryFailure, error], "Pi configuration verification cleanup failed")
    }
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  if (args.length !== 2 || args[0] !== "--pi") {
    throw new Error("Usage: bun run tooling/verification/live-pi.ts --pi /absolute/path/to/pi")
  }
  // Only the small evidence summary is emitted, after complete owner teardown.
  console.log(JSON.stringify(await verifyLivePi(args[1]!), null, 2))
}
