import { appName, appPlistValue, BUILD_KEY, type Conf } from "../../pack/src/app"
import { BuildId, newerBuild } from "../../../packages/protocol/src/index"
import { folderOf, nameOf, outputWords, succeeded, thrownWords, type Files, type World } from "../../../packages/world/src/index"
import { stateDir } from "../../../packages/world/src/install"
import { BEFORE_SLOT, databasePath, readState } from "../../daemon/src/state/index"
import { DATABASE_FILES } from "../../daemon/src/state/paths"
import { launchctl, ran, ready, stopped, type Asked, type Context, type InstallWorld, type Tools } from "./index"

export type RollbackTools = Tools & { readonly osascript: string; readonly open: string }

export type RollbackAsked = Omit<Asked, "tools"> & { readonly tools: RollbackTools }

export type Said = (to: "out" | "err", line: string) => void

export const ROLLBACK = "bun run rollback:local"

const DONE = 0
const REFUSED = 1
const USAGE = 2

class Refusal extends Error {}

export type RollbackWorld = InstallWorld & Pick<World, "databases">

type Reads = Pick<World, "files" | "databases">

type Facts = { readonly build: BuildId; readonly revision: number }

type Plan = {
  readonly conf: Conf
  readonly state: string
  readonly app: string
  readonly target: BuildId
  readonly from: BuildId
  readonly current: Facts
  readonly kept: Facts
  readonly slot: string
  readonly aside: string
  readonly previousApplication: string
  readonly rolledBackApplication: string
}

const OLD_DOCUMENT = "state.json"

const byHand = (state: string, slot: string): string =>
  `${slot} holds a state document from before SQLite, which ${ROLLBACK} does not return to. By hand: quit Tend, move ${databasePath(state)} and its -wal and -shm files out of ${state}, and put the previous app back; it reads ${state}/${OLD_DOCUMENT} as it was when the database was made, and everything done since is not in it.`

const factsOf = async (world: Reads, dir: string): Promise<Facts> => {
  const path = databasePath(dir)
  if ((await world.files.kind(path)).kind === "missing") throw new Refusal(`There is no state database at ${path}.`)
  const read = await readState(world, dir)
  if (read === null) throw new Refusal(`The state database at ${path} does not read as a state database.`)
  if (read.build === null) throw new Refusal(`The state database at ${path} names no build that wrote it.`)
  return { build: read.build, revision: read.revision }
}

const cycleSuffix = (cycle: number): string => (cycle === 1 ? "" : `.~${cycle}~`)

const freeName = async (files: Files, candidate: (suffix: string) => string): Promise<string> => {
  let cycle = 1
  while ((await files.kind(candidate(cycleSuffix(cycle)))).kind !== "missing") cycle += 1
  return candidate(cycleSuffix(cycle))
}

const slotsIn = async (files: Files, state: string): Promise<readonly string[]> => {
  if ((await files.kind(state)).kind !== "folder") return []
  return (await files.list(state)).filter((path) => nameOf(path).startsWith(BEFORE_SLOT))
}

const planned = async (world: Reads, conf: Conf, data: string, state: string, app: string): Promise<Plan> => {
  const { files } = world
  const slots = await slotsIn(files, state)
  if (slots.length > 1) throw new Refusal(`${state} keeps more than one earlier state document (${slots.map(nameOf).join(", ")}); keep the one to return to.`)
  const [slot] = slots
  if (slot === undefined) throw new Refusal(`${state} keeps no state document from an earlier build; there is nothing to roll back to.`)
  const named = BuildId.parse(nameOf(slot).slice(BEFORE_SLOT.length))
  if (named.kind !== "id") throw new Refusal(`${slot} does not name the build that kept it.`)
  const target = named.id
  const current = await factsOf(world, state)
  if (!newerBuild(current.build, target)) throw new Refusal(`The state database was written by ${conf.name} ${current.build}, which is not newer than ${target}; there is nothing to roll back.`)
  if ((await files.kind(databasePath(slot))).kind === "missing" && (await files.kind(`${slot}/${OLD_DOCUMENT}`)).kind !== "missing") throw new Refusal(byHand(state, slot))
  const kept = await factsOf(world, slot)
  if (kept.build !== target) throw new Refusal(`${databasePath(slot)} was written by ${conf.name} ${kept.build}, not ${target}.`)
  const previousApplication = `${data}/installs/previous/${appName(conf)}`
  if ((await files.kind(previousApplication)).kind === "missing") throw new Refusal(`There is no previous ${conf.name} at ${previousApplication}.`)
  const previousBuild = await appPlistValue(files, previousApplication, BUILD_KEY)
  if (previousBuild !== target) throw new Refusal(`${previousApplication} is ${conf.name} ${previousBuild ?? "of no stated build"}, not ${target}, which kept the state document.`)
  const from = current.build
  return {
    conf,
    state,
    app,
    target,
    from,
    current,
    kept,
    slot,
    aside: await freeName(files, (suffix) => `${state}/rolled-back-${from}${suffix}`),
    previousApplication,
    rolledBackApplication: await freeName(files, (suffix) => `${data}/installs/rolled-back/${conf.name}-${from}.app${suffix}`),
  }
}

const described = (plan: Plan): readonly string[] => [
  `${ROLLBACK} returns this Mac to ${plan.conf.name} ${plan.target} from ${plan.from}.`,
  `  The state database goes back from revision ${plan.current.revision} to revision ${plan.kept.revision}, written by ${plan.conf.name} ${plan.target}.`,
  `  Conversations and changes made under ${plan.conf.name} ${plan.from} will be lost from the app; they stay on disk in ${plan.aside}.`,
]

const returnPreviousApplication = async (files: Files, plan: Plan, say: Said): Promise<void> => {
  await files.createDirAll(folderOf(plan.rolledBackApplication))
  await files.rename(plan.app, plan.rolledBackApplication)
  try {
    await files.rename(plan.previousApplication, plan.app)
  } catch (error) {
    await files.rename(plan.rolledBackApplication, plan.app)
    throw error
  }
  say("out", `Returned ${plan.conf.name} ${plan.target} to ${plan.app}; ${plan.conf.name} ${plan.from} is at ${plan.rolledBackApplication}.`)
}

const putNewerApplicationBack = async (files: Files, plan: Plan, say: Said): Promise<void> => {
  await files.rename(plan.app, plan.previousApplication)
  await files.rename(plan.rolledBackApplication, plan.app)
  say("out", `Put ${plan.conf.name} ${plan.from} back at ${plan.app}.`)
}

type Move = { readonly from: string; readonly to: string }

const movedBack = async (files: Files, done: readonly Move[]): Promise<void> => {
  for (const move of [...done].reverse()) await files.rename(move.to, move.from)
}

const restoreKeptDatabase = async (files: Files, plan: Plan, say: Said): Promise<void> => {
  const { state, slot, aside } = plan
  const moves: Move[] = []
  for (const name of DATABASE_FILES) {
    if ((await files.kind(`${state}/${name}`)).kind !== "missing") moves.push({ from: `${state}/${name}`, to: `${aside}/${name}` })
  }
  for (const name of DATABASE_FILES) {
    if ((await files.kind(`${slot}/${name}`)).kind !== "missing") moves.push({ from: `${slot}/${name}`, to: `${state}/${name}` })
  }
  await files.writePrivate(`${aside}/${DATABASE_FILES[0]}`, new Uint8Array())
  const done: Move[] = []
  try {
    for (const move of moves) {
      await files.rename(move.from, move.to)
      done.push(move)
    }
  } catch (error) {
    await movedBack(files, done)
    await files.remove(aside)
    throw error
  }
  await files.flushFolder(state)
  await files.remove(slot)
  say("out", `Restored the state database ${plan.conf.name} ${plan.target} kept; the one ${plan.conf.name} ${plan.from} wrote is beside it in ${aside}.`)
}

const rolledBack = async (files: Files, plan: Plan, say: Said): Promise<number> => {
  try {
    await returnPreviousApplication(files, plan, say)
    try {
      await restoreKeptDatabase(files, plan, say)
    } catch (error) {
      await putNewerApplicationBack(files, plan, say)
      throw error
    }
    return DONE
  } catch (error) {
    say("err", `${ROLLBACK} stopped part way: ${thrownWords(error)}. Only the steps printed above were done; ${plan.conf.name} starts again as it stands.`)
    return REFUSED
  }
}

const onTheMac = (asked: RollbackAsked): string | null =>
  asked.machine.platform === "darwin" ? null : `${ROLLBACK} runs on the Mac where Tend is installed, and this machine is ${asked.machine.platform} on ${asked.machine.arch}.`

export const rollback = async (world: RollbackWorld, asked: RollbackAsked, args: readonly string[], say: Said): Promise<number> => {
  const unknown = args.find((arg) => arg !== "--yes")
  if (unknown !== undefined) {
    say("err", `${ROLLBACK} takes only --yes, not ${unknown}.`)
    return USAGE
  }
  const off = onTheMac(asked)
  if (off !== null) {
    say("err", off)
    return USAGE
  }
  const got = await ready(world, asked, (line) => say("out", line))
  if (got.kind === "refused") {
    say("err", got.why)
    return REFUSED
  }
  const { context, conf, install, dest } = got
  let plan: Plan
  try {
    plan = await planned(world, conf, install.dataDir, stateDir(install), dest)
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    say("err", error.message)
    return REFUSED
  }
  for (const line of described(plan)) say("out", line)
  if (!args.includes("--yes")) {
    say("out", `Run ${ROLLBACK} --yes to go ahead.`)
    return REFUSED
  }
  return actOn(context, asked, plan, say)
}

const actOn = async (context: Context, asked: RollbackAsked, plan: Plan, say: Said): Promise<number> => {
  const { conf } = plan
  await ran(context, asked.tools.osascript, ["-e", `if application id "${conf.identifier}" is running then tell application id "${conf.identifier}" to quit`])
  const stuck = await stopped(context, "nothing was moved")
  if (stuck !== null) {
    say("err", `${stuck} Run ${ROLLBACK} --yes again.`)
    return REFUSED
  }
  const status = await rolledBack(context.world.files, plan, say)
  const domain = `gui/${asked.machine.uid}`
  const booted = await launchctl(context, ["bootstrap", domain, context.agent.plist])
  if (!succeeded(booted)) say("err", `launchd did not take ${context.agent.plist} back: ${outputWords(booted)}. Start it with launchctl bootstrap ${domain} ${context.agent.plist}.`)
  await ran(context, asked.tools.open, [plan.app])
  return status
}
