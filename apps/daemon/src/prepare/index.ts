import type { BuildId } from "../../../../packages/protocol/src/index"
import { DatabaseError, thrownWords, type World } from "../../../../packages/world/src/index"
import { DATABASE_FILES, databasePath, lockPath } from "../state/paths"
import { stateDir, installUnder } from "../../../../packages/world/src/install"
import { openWriter, writtenByNewer } from "../state/index"

export const PREPARE_FLAG = "--prepare"

export type Prepared = { readonly kind: "opens"; readonly said: string } | { readonly kind: "refused"; readonly why: string }

export type Preparing = { readonly state: string; readonly scratch: string; readonly build: BuildId }

type Place = Pick<World, "files" | "clock" | "ids" | "databases">

const MOST_BYTES = 1 << 30

const copiedInto = async (world: Place, from: string, to: string, skipped: ReadonlySet<string>): Promise<number> => {
  const kind = await world.files.kind(from)
  if (kind.kind === "folder") {
    let copied = 0
    for (const one of await world.files.list(from)) copied += await copiedInto(world, one, `${to}/${one.slice(from.length + 1)}`, skipped)
    return copied
  }
  if (kind.kind !== "file" || skipped.has(from)) return 0
  const copied = await world.files.copyPrivate(from, to, MOST_BYTES)
  if (copied.kind === "over") throw new Error(`${from} is over ${copied.most} bytes`)
  return 1
}

const snapshotInto = async (world: Place, from: string, to: string): Promise<number> => {
  if ((await world.files.kind(databasePath(from))).kind !== "file") return 0
  await world.files.writePrivate(databasePath(to), new Uint8Array())
  const live = world.databases.open(databasePath(from))
  try {
    live.copyTo(databasePath(to))
  } finally {
    live.close()
  }
  return 1
}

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
  const skipped = new Set([lockPath(preparing.state), ...DATABASE_FILES.map((name) => `${preparing.state}/${name}`)])
  try {
    const copied = (await copiedInto(world, preparing.state, copy, skipped)) + (await snapshotInto(world, preparing.state, copy))
    if (copied === 0) return { kind: "opens", said: `No kept state in ${preparing.state}; nothing to open.` }
    return await openedCopy(world, preparing, copy)
  } catch (error) {
    if (error instanceof DatabaseError && error.kind === "unreadable") return unreadable(preparing)
    throw error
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
