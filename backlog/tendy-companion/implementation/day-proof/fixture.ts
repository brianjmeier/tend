import { cp, mkdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

const repo = resolve(import.meta.dir, "../../../..")

export async function installDayFixture({ sourceDirectory, stateHome, runtimeExecutable }: {
  sourceDirectory: string
  stateHome: string
  runtimeExecutable: string
  mode?: "continuity" | "goals"
}) {
  await mkdir(stateHome, { recursive: true })
  await cp(join(repo, "examples/stations/brian/stations/day"), sourceDirectory, {
    recursive: true, dereference: true,
    filter: source => !/\.test\.[cm]?[jt]sx?$/.test(source),
  })
  const fake = await Bun.build({ entrypoints: [join(repo, "packages/tend/src/testing.ts")], target: "bun" })
  if (!fake.success || fake.outputs.length !== 1) throw new AggregateError(fake.logs, "The deterministic agent fixture did not build")
  await writeFile(join(sourceDirectory, "fake-agent.ts"), await fake.outputs[0]!.text())
  const now = Date.parse("2026-10-06T13:00:00Z")
  const clockPath = join(stateHome, "clock.json")
  const statePath = join(stateHome, "day.json")
  await writeFile(clockPath, JSON.stringify({ now }))
  await writeFile(join(sourceDirectory, "tend.station.ts"), `
import { readFileSync } from 'node:fs'
import { local } from 'tend'
import { tmux } from 'tend/terminals'
import { fakeAgent } from './fake-agent'
import { createDayStation } from './station'
import { realStationIo } from './lib/station-io'
import { createWorkflowProfile } from './lib/workflow-profile'
import { EXAMPLE_WORKFLOW_SETTINGS } from './example-settings'
import { NO_ITEMS } from './lib/published-items'
import { daySettingsOf } from './settings'
const environment = { XDG_STATE_HOME: ${JSON.stringify(stateHome)}, HOME: ${JSON.stringify(join(stateHome, "home"))}, PATH: '/opt/homebrew/bin:/usr/bin:/bin', PI_OFFLINE: '1' }
const io = realStationIo(environment)
const now = () => JSON.parse(readFileSync(${JSON.stringify(clockPath)}, 'utf8')).now
const original = createWorkflowProfile({ ...EXAMPLE_WORKFLOW_SETTINGS, machine: 'local', repositories: [], namingModel: '', agentShell: '', gcloudAuth: false, tunnels: false }, io)
const profile = { ...original, execution: { ...original.execution, machine: (withAgent = true) => local({ terminal: tmux(), ...(withAgent ? { agent: fakeAgent({ executable: ${JSON.stringify(runtimeExecutable)} }) } : {}) }) } }
export default createDayStation(profile, { ...daySettingsOf({ zone: 'UTC' }, environment), statePath: ${JSON.stringify(statePath)} }, {
  environment, now, newId: () => 'b-' + io.newId(), newGoalId: () => 'g-' + io.newId(), ids: io.newId,
  names: { read: async () => NO_ITEMS }, seats: async () => [],
  workerFeed: async () => ({ status: 'fresh', at: now(), workers: [] }),
  assistant: true,
  sleep: ms => { const controller = new AbortController(); return { result: io.wait(ms, controller.signal), teardown: () => controller.abort() } },
})
`)
  return {
    stationId: "day" as const, sourceDirectory, stateHome, statePath, clockPath, now,
    memoryPath: join(stateHome, "tend", "day", "assistant-memory.md"),
  }
}
