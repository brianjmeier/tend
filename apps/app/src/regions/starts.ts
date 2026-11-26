import type { Keep, Written } from "../../../../packages/client/src/pairing"
import type { PageBody } from "../../../../packages/protocol/src/index"
import type { PressedOn } from "../../../../packages/view/src/index"
import type { Timers } from "../../../../packages/world/src/index"
import { storageKeep } from "../phone/keep"

export type Scripted = Extract<PageBody, { readonly kind: "scripted" }>

export type StartNotes = (key: string) => Keep

export const storageNotes =
  (storage: Pick<Storage, "getItem" | "setItem" | "removeItem">): StartNotes =>
  (key) =>
    storageKeep(storage, key)

export const SETTLED_MS = 5_000

export const STARTS_PREFIX = "tend.page.starting."

export const startKey = (on: PressedOn): string => `${STARTS_PREFIX}${JSON.stringify([on.board, on.region])}`

export const markOf = (body: Scripted): string => JSON.stringify([body.html, body.presses, body.tells])

export type PageStart = {
  readonly stoppedLastTime: () => boolean
  readonly starting: () => Written
  readonly settle: () => () => void
  readonly ended: () => void
}

export const pageStart = (notes: StartNotes, timers: Pick<Timers, "setTimeout" | "clearTimeout">, on: PressedOn, body: Scripted): PageStart => {
  const keep = notes(startKey(on))
  const mark = markOf(body)
  const ended = (): void => {
    if (keep.read() === mark) keep.clear()
  }
  return {
    stoppedLastTime: () => keep.read() === mark,
    starting: () => keep.write(mark),
    settle: () => {
      const handle = timers.setTimeout(ended, SETTLED_MS)
      return () => timers.clearTimeout(handle)
    },
    ended,
  }
}
