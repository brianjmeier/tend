import { sleep, type Clock } from "../../../../packages/world/src/index"
import { holderOf } from "../state/holder"
import type { Opened } from "../state/index"
import type { ThisMachine } from "./here"

export const TAKE_OVER_MS = 30_000

export const HELD_LOOK_MS = 100

export type TakenOver = Exclude<Opened, { readonly kind: "held" }> | { readonly kind: "still-held"; readonly holder: string }

export const takeOver = async (open: () => Promise<Opened>, askToStop: (pid: number) => void, clock: Clock): Promise<TakenOver> => {
  const until = clock.now() + TAKE_OVER_MS
  const asked = new Set<number>()
  let opened = await open()
  while (opened.kind === "held" && clock.now() < until) {
    const holder = holderOf(opened.holder)
    if (holder !== null && !asked.has(holder.pid)) {
      asked.add(holder.pid)
      askToStop(holder.pid)
    }
    await sleep(clock, HELD_LOOK_MS, null)
    opened = await open()
  }
  return opened.kind === "held" ? { kind: "still-held", holder: opened.holder } : opened
}

export const openHere = (here: ThisMachine, open: () => Promise<Opened>, clock: Clock): Promise<Opened | TakenOver> => (here.kind === "linked" ? takeOver(open, here.askToStop, clock) : open())
