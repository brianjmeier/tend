import { appName, BUILD_KEY, plistValue, type Conf } from "../../pack/src/app"
import { BuildId, newerBuild } from "../../../packages/protocol/src/index"
import { succeeded, type Files } from "../../../packages/world/src/index"
import { stateDir } from "../../../packages/world/src/install"
import { copyDocument, documentPath, KEPT, partPath, readIndex, type Index } from "../../daemon/src/state/disk"
import { BEFORE_SLOT } from "../../daemon/src/state/index"
import { launchctl, ran, ready, stopped, wordsOf, type Asked, type Context, type InstallWorld, type Tools } from "./index"

export type RollbackTools = Tools & { readonly osascript: string; readonly open: string }

export type RollbackAsked = Omit<Asked, "tools"> & { readonly tools: RollbackTools }

export type Said = (to: "out" | "err", line: string) => void

export const ROLLBACK = "bun run rollback:next"

const DONE = 0
const REFUSED = 1
const USAGE = 2

class Refusal extends Error {}

type Facts = { readonly build: BuildId; readonly revision: number; readonly bytes: Uint8Array; readonly index: Index }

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

const decoder = new TextDecoder()

const factsOf = async (files: Files, dir: string): Promise<Facts> => {
  const path = documentPath(dir, 0)
  const read = await readIndex(files, dir, 0)
  if (read.kind === "absent") throw new Refusal(`There is no state document at ${path}.`)
  if (read.kind === "broken") throw new Refusal(`The state document at ${path} does not read as a state document.`)
  if (read.index.build === null) throw new Refusal(`The state document at ${path} names no build that wrote it.`)
  return { build: read.index.build, revision: read.index.revision, bytes: read.bytes, index: read.index }
}

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

const cycleSuffix = (cycle: number): string => (cycle === 1 ? "" : `.~${cycle}~`)

const freeName = async (files: Files, candidate: (suffix: string) => string): Promise<string> => {
  let cycle = 1
  while ((await files.kind(candidate(cycleSuffix(cycle)))).kind !== "missing") cycle += 1
  return candidate(cycleSuffix(cycle))
}

const buildOfApp = async (files: Files, app: string): Promise<string | null> => {
  const plist = await files.read(`${app}/Contents/Info.plist`).then(
    (bytes) => decoder.decode(bytes),
    () => null,
  )
  return plist === null ? null : plistValue(plist, BUILD_KEY)
}

const slotsIn = async (files: Files, state: string): Promise<readonly string[]> => {
  if ((await files.kind(state)).kind !== "folder") return []
  return (await files.list(state)).filter((path) => nameOf(path).startsWith(BEFORE_SLOT))
}

const planned = async (files: Files, conf: Conf, data: string, state: string, app: string): Promise<Plan> => {
  const slots = await slotsIn(files, state)
  if (slots.length > 1) throw new Refusal(`${state} keeps more than one earlier state document (${slots.map(nameOf).join(", ")}); keep the one to return to.`)
  const [slot] = slots
  if (slot === undefined) throw new Refusal(`${state} keeps no state document from an earlier build; there is nothing to roll back to.`)
  const named = BuildId.parse(nameOf(slot).slice(BEFORE_SLOT.length))
  if (named.kind !== "id") throw new Refusal(`${slot} does not name the build that kept it.`)
  const target = named.id
  const current = await factsOf(files, state)
  if (!newerBuild(current.build, target)) throw new Refusal(`The state document was written by ${conf.name} ${current.build}, which is not newer than ${target}; there is nothing to roll back.`)
  const kept = await factsOf(files, slot)
  if (kept.build !== target) throw new Refusal(`${documentPath(slot, 0)} was written by ${conf.name} ${kept.build}, not ${target}.`)
  const previousApplication = `${data}/installs/previous/${appName(conf)}`
  if ((await files.kind(previousApplication)).kind === "missing") throw new Refusal(`There is no previous ${conf.name} at ${previousApplication}.`)
  const previousBuild = await buildOfApp(files, previousApplication)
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
  `  The state document goes back from revision ${plan.current.revision} to revision ${plan.kept.revision}, written by ${plan.conf.name} ${plan.target}.`,
  `  Conversations and changes made under ${plan.conf.name} ${plan.from} will be lost from the app; they stay on disk in ${plan.aside}.`,
]

const returnPreviousApplication = async (files: Files, plan: Plan, say: Said): Promise<void> => {
  await files.createDirAll(plan.rolledBackApplication.slice(0, plan.rolledBackApplication.lastIndexOf("/")))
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

const restoreKeptDocument = async (files: Files, plan: Plan, say: Said): Promise<void> => {
  const { state, slot, aside } = plan
  const kept: number[] = []
  for (let generation = 0; generation <= KEPT; generation += 1) {
    const read = await readIndex(files, state, generation)
    if (read.kind !== "absent") {
      await copyDocument(files, state, aside, generation, read.bytes, read.kind === "index" ? read.index : null)
      kept.push(generation)
    }
  }
  const named = new Set(plan.kept.index.parts.values())
  for (const hash of named) {
    if ((await files.kind(partPath(state, hash))).kind === "missing") await files.writePrivate(partPath(state, hash), await files.read(partPath(slot, hash)))
  }
  for (const generation of kept.filter((one) => one > 0)) {
    await files.remove(documentPath(state, generation))
    say("out", `Moved ${nameOf(documentPath(state, generation))} aside as ${documentPath(aside, generation)}.`)
  }
  await files.rename(documentPath(slot, 0), documentPath(state, 0))
  for (const part of await files.list(`${state}/parts`)) {
    if (!named.has(nameOf(part).replace(/\.json$/, ""))) await files.remove(part)
  }
  await files.remove(slot)
  say("out", `Restored the state document ${plan.conf.name} ${plan.target} kept; the one ${plan.conf.name} ${plan.from} wrote is beside it in ${aside}.`)
}

const rolledBack = async (files: Files, plan: Plan, say: Said): Promise<number> => {
  try {
    await returnPreviousApplication(files, plan, say)
    try {
      await restoreKeptDocument(files, plan, say)
    } catch (error) {
      await putNewerApplicationBack(files, plan, say)
      throw error
    }
    return DONE
  } catch (error) {
    say("err", `${ROLLBACK} stopped part way: ${error instanceof Error ? error.message : String(error)}. Only the steps printed above were done; ${plan.conf.name} starts again as it stands.`)
    return REFUSED
  }
}

const onTheMac = (asked: RollbackAsked): string | null =>
  asked.machine.platform === "darwin" ? null : `${ROLLBACK} runs on the Mac where Tend Gardens is installed, and this machine is ${asked.machine.platform} on ${asked.machine.arch}.`

export const rollback = async (world: InstallWorld, asked: RollbackAsked, args: readonly string[], say: Said): Promise<number> => {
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
    plan = await planned(world.files, conf, install.dataDir, stateDir(install), dest)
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
  if (!succeeded(booted)) say("err", `launchd did not take ${context.agent.plist} back: ${wordsOf(booted)}. Start it with launchctl bootstrap ${domain} ${context.agent.plist}.`)
  await ran(context, asked.tools.open, [plan.app])
  return status
}
