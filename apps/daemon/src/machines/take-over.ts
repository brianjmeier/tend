import { lengthWords } from "../../../../packages/protocol/src/index"
import { sleep, type Clock } from "../../../../packages/world/src/index"
import type { Entry } from "../diagnostics/index"
import { holderOf, holderWords, type Holder } from "../state/holder"
import type { Opened } from "../state/index"
import type { ThisMachine } from "./here"

export const TAKE_OVER_MS = 30_000

export const HELD_LOOK_MS = 100

const MINUTE_MS = 60_000

export type Held = { readonly kind: "held"; readonly holder: string }

export type StillHeld = { readonly kind: "still-held"; readonly holder: string }

export type TakenOver = Exclude<Opened, Held> | StillHeld

type Asked = { readonly holder: Holder; readonly at: number }

export const takeOver = async <Taken extends { readonly kind: string }>(open: () => Promise<Taken | Held>, askToStop: (pid: number) => void, log: (entry: Entry) => void, clock: Clock): Promise<Exclude<Taken, Held> | StillHeld> => {
  const until = clock.now() + TAKE_OVER_MS
  const asked = new Set<number>()
  let last: Asked | null = null
  let opened = await open()
  while (opened.kind === "held" && clock.now() < until) {
    const holder = holderOf((opened as Held).holder)
    if (holder !== null && !asked.has(holder.pid)) {
      asked.add(holder.pid)
      last = { holder, at: clock.now() }
      askToStop(holder.pid)
    }
    await sleep(clock, HELD_LOOK_MS, null)
    opened = await open()
  }
  if (opened.kind === "held") return { kind: "still-held", holder: (opened as Held).holder }
  if (last !== null) log({ kind: "start", reason: "took over", subject: "the folder", words: `this daemon took its folder over from ${holderSaid(last.holder, last.at, "had")}, and ${letGoWords(clock.now() - last.at)}` })
  return opened as Exclude<Taken, Held>
}

const holderSaid = (holder: Holder, now: number, tense: "has" | "had"): string => {
  if (holder.startedAt === null) return holder.words
  const ran = now - holder.startedAt
  return `${holder.words}, which ${tense} run for ${ran < MINUTE_MS ? "under a minute" : lengthWords(ran)}`
}

const letGoWords = (ms: number): string => (ms < 1_000 ? "let go at once" : `let go ${Math.round(ms / 1_000)} s after it was asked to stop`)

const leftHeld = async (open: () => Promise<Opened>, log: (entry: Entry) => void, clock: Clock): Promise<Opened> => {
  const opened = await open()
  if (opened.kind !== "held") return opened
  const holder = holderOf(opened.holder)
  const who = holder === null ? holderWords(opened.holder) : holderSaid(holder, clock.now(), "has")
  log({ kind: "start", reason: "left running", subject: "the folder", words: `a start found the folder held by ${who}, and left it running` })
  return opened
}

export const openHere = (here: ThisMachine, open: () => Promise<Opened>, log: (entry: Entry) => void, clock: Clock): Promise<Opened | TakenOver> => {
  if (here.kind === "dialing") return open()
  return here.takes === "over" ? takeOver(open, here.askToStop, log, clock) : leftHeld(open, log, clock)
}
