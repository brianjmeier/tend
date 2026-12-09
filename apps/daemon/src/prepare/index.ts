import type { BuildId } from "../../../../packages/protocol/src/index"
import { thrownWords, type World } from "../../../../packages/world/src/index"
import { stateDir, installUnder } from "../../../../packages/world/src/install"
import { copiedState, openWriter, writtenByNewer } from "../state/index"

export const PREPARE_FLAG = "--prepare"

export type Prepared = { readonly kind: "opens"; readonly said: string } | { readonly kind: "refused"; readonly why: string }

export type Preparing = { readonly state: string; readonly scratch: string; readonly build: BuildId }

type Place = Pick<World, "files" | "clock" | "ids" | "databases">

const unreadable = (preparing: Preparing): Prepared => ({ kind: "refused", why: `${preparing.state} does not read: a start would set its unreadable writes aside` })

const openedCopy = async (world: Place, preparing: Preparing, copy: string): Promise<Prepared> => {
  const opened = await openWriter(world, copy, `a dry run of build ${preparing.build}`)
  if (opened.kind === "newer") return { kind: "refused", why: writtenByNewer(preparing.state, opened.version) }
  if (opened.kind === "held") return { kind: "refused", why: `the private copy of ${preparing.state} is held by ${opened.holder}` }
  await opened.writer.close()
  if (opened.fellBack?.lost.kind === "unreadable") return unreadable(preparing)
  if (opened.fellBack?.lost.kind === "missing") return { kind: "refused", why: `${preparing.state} holds no state document, though it held one before` }
  if (opened.imported?.kind === "unreadable") return { kind: "refused", why: `${preparing.state} holds a state document from before SQLite that does not read: a start would begin empty` }
  return { kind: "opens", said: `${preparing.state} opens under build ${preparing.build} as it is.` }
}

export const prepare = async (world: Place, preparing: Preparing): Promise<Prepared> => {
  if ((await world.files.kind(preparing.state)).kind !== "folder") return { kind: "opens", said: `No kept state in ${preparing.state}; nothing to open.` }
  const copy = `${preparing.scratch}/tend-prepare-${world.ids.mint()}`
  try {
    const copied = await copiedState(world, preparing.state, copy)
    if (copied.kind === "unreadable") return unreadable(preparing)
    if (copied.files === 0) return { kind: "opens", said: `No kept state in ${preparing.state}; nothing to open.` }
    return await openedCopy(world, preparing, copy)
  } finally {
    await world.files.remove(copy)
  }
}
export const prepareArgs = (args: readonly string[]): { readonly under: string } | string => {
  const under = args.length === 2 && args[0] === "--under" ? args[1]! : null
  if (under !== null && under.startsWith("/")) return { under }
  return `tend-daemon ${PREPARE_FLAG} needs an absolute --under <data folder>, not ${args.length === 0 ? "nothing" : args.join(" ")}`
}


export type Say = (to: "out" | "err", text: string) => void

export const runPrepare = async (world: Place, args: readonly string[], build: BuildId, scratch: string, say: Say): Promise<number> => {
  const asked = prepareArgs(args)
  if (typeof asked === "string") {
    say("err", `${asked}\n`)
    return 2
  }
  try {
    const prepared = await prepare(world, { state: stateDir(installUnder(asked.under)), scratch, build })
    if (prepared.kind === "refused") {
      say("err", `${prepared.why}\n`)
      return 1
    }
    say("out", `${prepared.said}\n`)
    return 0
  } catch (error) {
    say("err", `${thrownWords(error)}\n`)
    return 1
  }
}
