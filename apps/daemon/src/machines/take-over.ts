import { sleep, type Clock } from "../../../../packages/world/src/index"
import type { Entry } from "../diagnostics/index"
import { holderOf } from "../state/holder"
import type { Opened } from "../state/index"
import type { ThisMachine } from "./here"

export const TAKE_OVER_MS = 30_000

export const HELD_LOOK_MS = 100

export type Held = { readonly kind: "held"; readonly holder: string }

export type StillHeld = { readonly kind: "still-held"; readonly holder: string }

export type TakenOver = Exclude<Opened, Held> | StillHeld

export const takeOver = async <Taken extends { readonly kind: string }>(open: () => Promise<Taken | Held>, askToStop: (pid: number) => void, _log: (entry: Entry) => void, clock: Clock): Promise<Exclude<Taken, Held> | StillHeld> => {
  const until = clock.now() + TAKE_OVER_MS
  const asked = new Set<number>()
  let opened = await open()
  while (opened.kind === "held" && clock.now() < until) {
    const holder = holderOf((opened as Held).holder)
    if (holder !== null && !asked.has(holder.pid)) {
      asked.add(holder.pid)
      askToStop(holder.pid)
    }
    await sleep(clock, HELD_LOOK_MS, null)
    opened = await open()
  }
  return opened.kind === "held" ? { kind: "still-held", holder: (opened as Held).holder } : (opened as Exclude<Taken, Held>)
}

export const openHere = (here: ThisMachine, open: () => Promise<Opened>, log: (entry: Entry) => void, clock: Clock): Promise<Opened | TakenOver> => (here.kind === "linked" ? takeOver(open, here.askToStop, log, clock) : open())
