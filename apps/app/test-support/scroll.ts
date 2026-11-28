import type { Anchor, Scroll } from "../src/transcript/scroll"

export type FakeScroll = Scroll & {
  near: Scroll["near"]
  readonly held: Anchor[]
  readonly bottoms: { count: number }
  readonly bottomed: HTMLElement[]
  readonly resize: () => void
  readonly watched: () => number
  readonly under: (element: HTMLElement, changed: (room: number | null) => void) => () => void
  at: Anchor | null
  close: boolean
  shown: readonly number[]
  wide: number
  room: number | null
}

export const fakeScroll = (): FakeScroll => {
  const watchers = new Set<() => void>()
  const fake: FakeScroll = {
    held: [],
    bottoms: { count: 0 },
    bottomed: [],
    at: null,
    close: true,
    shown: [],
    wide: 640,
    room: null,
    size: () => ({ width: fake.wide, height: 0 }),
    anchor: () => fake.at,
    hold: (_log, anchor) => {
      fake.held.push(anchor)
      return true
    },
    seen: () => fake.shown,
    near: () => fake.close,
    bottom: (log) => {
      fake.bottoms.count += 1
      fake.bottomed.push(log)
    },
    resized: (_log, changed) => {
      watchers.add(changed)
      return () => watchers.delete(changed)
    },
    under: (_element, changed) => {
      const told = (): void => changed(fake.room)
      told()
      watchers.add(told)
      return () => watchers.delete(told)
    },
    resize: () => watchers.forEach((changed) => changed()),
    watched: () => watchers.size,
  }
  return fake
}
