import type { Anchor, Scroll } from "../src/transcript/scroll"

export type FakeScroll = Scroll & {
  near: Scroll["near"]
  readonly held: Anchor[]
  readonly bottoms: { count: number }
  at: Anchor | null
  close: boolean
  shown: readonly number[]
}

export const fakeScroll = (): FakeScroll => {
  const fake: FakeScroll = {
    held: [],
    bottoms: { count: 0 },
    at: null,
    close: true,
    shown: [],
    anchor: () => fake.at,
    hold: (_log, anchor) => {
      fake.held.push(anchor)
      return true
    },
    seen: () => fake.shown,
    near: () => fake.close,
    bottom: () => {
      fake.bottoms.count += 1
    },
  }
  return fake
}
