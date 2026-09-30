import assert from "node:assert/strict"
import { mkdir, writeFile } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import { piSessionFileOf, piTransport } from "../../packages/tend/src/agents"
import { closeWorlds, expectOk, openWorld } from "../../tests/acceptance/world"

/** No prompt or provider call: exercise the installed program through Tend. */
export const verifyLivePi = async (pi: string) => {
  if (!isAbsolute(pi) || !await Bun.file(pi).exists()) {
    throw new Error("Pass an absolute path to an already installed Pi executable.")
  }
  const world = await openWorld()
  let primaryFailure: unknown
  try {
    const directory = join(world.stationsRoot, "live-pi")
    await mkdir(directory)
    await writeFile(join(directory, "tend.station.ts"), `
import { defineStation, local, type Terminal } from 'tend'
const terminal: Terminal = {
  id: 'unused',
  spawn: () => ({ result: Promise.resolve('unused'), retire: async () => {} }),
  alive: async () => false, kill: async () => {}, attach: () => ({ argv: ['unused'] }),
}
export default defineStation({ id: 'live-pi', title: 'Live Pi verification', machine: local({ terminal }) })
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
      program: {
        id: "pi",
        transport: piTransport(),
        command: ({ stateDir, resume }) => ({
          executable: pi,
          args: [
            "--offline", "--no-context-files", "--no-extensions", "--no-skills",
            "--no-prompt-templates", "--no-themes", "--no-tools",
            "--system-prompt", "Isolated configuration verification; no prompt will be sent.",
            "--provider", "openai", "--model", "gpt-5.5", "--thinking", "medium",
            "--mode", "rpc", "--session", piSessionFileOf(stateDir, resume),
          ],
        }),
      },
    })
    const before = await expectOk(world, "sessions.transcript", { id })
    const info = await expectOk(world, "sessions.agentInfo", { id })
    assert.equal(before.held, true)
    assert.equal(before.model?.id, "gpt-5.5", "Pi must provide the openai/gpt-5.5 model metadata")
    assert.equal(before.model?.provider, "openai")
    assert.equal(before.thinkingLevel, "medium", "Pi must support medium/low thinking for this model")
    const thinkingLevel = "low"
    await expectOk(world, "sessions.configure", { id, thinkingLevel })
    const configured = await expectOk(world, "sessions.transcript", { id })
    assert.equal(configured.thinkingLevel, thinkingLevel)
    assert.equal(configured.held, true)
    await world.restart()
    const resting = await expectOk(world, "sessions.transcript", { id })
    assert.equal(resting.held, false)
    assert.equal(resting.status, "exited")
    await expectOk(world, "sessions.revive", { id })
    const revived = await expectOk(world, "sessions.transcript", { id })
    assert.equal(revived.held, true)
    assert.equal(revived.thinkingLevel, thinkingLevel)
    assert.deepEqual(revived.model, configured.model)
    assert.equal(revived.epoch, configured.epoch + 1)
    await expectOk(world, "sessions.archive", { id })
    return {
      bunVersion: Bun.version, executable: pi,
      model: { provider: revived.model.provider, id: revived.model.id },
      beforeThinking: before.thinkingLevel, configuredThinking: thinkingLevel,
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
