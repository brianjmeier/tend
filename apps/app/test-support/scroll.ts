import type { Size } from "../src/kit/measure"
import type { Anchor, Box, Glided, Point, Scroll, Spot } from "../src/transcript/scroll"

export type FakeScroll = Scroll & {
  near: Scroll["near"]
  readonly held: Anchor[]
  readonly bottoms: { count: number }
  readonly bottomed: HTMLElement[]
  readonly resize: () => void
  readonly resizeWhere: (changed: (element: HTMLElement) => boolean) => void
  readonly watched: () => number
  readonly watchedOn: () => readonly HTMLElement[]
  at: Anchor | null
  close: boolean
  top: number
  foot: number
  shown: readonly number[]
  wide: number
  tall: number
  room: number | null
  sizeOf: (element: HTMLElement) => Size | null
  placeOf: (element: HTMLElement) => Size | null
  extent: Size
  boxOf: (element: HTMLElement) => Box
  readonly glided: { readonly element: HTMLElement; readonly from: Point; readonly to: Point }[]
  holdsGlides: boolean
  readonly stilled: HTMLElement[]
  readonly endGlide: (at: number) => Promise<void>
  readonly cutGlide: (at: number) => Promise<void>
  pointedAt: (document: Document, at: Spot) => Element | null
}

export const fakeScroll = (): FakeScroll => {
  const gliding = new Map<number, (how: Glided) => void>()
  const settled =
    (how: Glided) =>
    (at: number): Promise<void> => {
      gliding.get(at)?.(how)
      return Promise.resolve()
    }
  const watchers = new Set<() => void>()
  const on = new Map<() => void, HTMLElement>()
  const fake: FakeScroll = {
    held: [],
    bottoms: { count: 0 },
    bottomed: [],
    at: null,
    close: true,
    top: 0,
    foot: 0,
    shown: [],
    wide: 640,
    tall: 0,
    room: null,
    sizeOf: () => null,
    placeOf: () => null,
    extent: { width: 0, height: 0 },
    size: (element) => fake.sizeOf(element) ?? { width: fake.wide, height: fake.tall },
    place: (element) => fake.placeOf(element) ?? fake.extent,
    boxOf: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    pointedAt: () => null,
    pointed: (document, at) => fake.pointedAt(document, at),
    box: (element) => fake.boxOf(element),
    anchor: () => fake.at,
    hold: (_log, anchor) => {
      fake.held.push(anchor)
      return true
    },
    seen: () => fake.shown,
    near: (_log, within) => fake.close && fake.top >= fake.foot - within,
    position: () => fake.top,
    end: () => fake.foot,
    bottom: (log) => {
      fake.bottoms.count += 1
      fake.bottomed.push(log)
    },
    resized: (log, changed) => {
      watchers.add(changed)
      on.set(changed, log)
      return () => {
        on.delete(changed)
        return watchers.delete(changed)
      }
    },
    under: (_element, changed) => {
      const told = (): void => changed(fake.room)
      told()
      watchers.add(told)
      return () => watchers.delete(told)
    },
    glided: [],
    holdsGlides: false,
    glide: (element, { from, to }) => {
      fake.glided.push({ element, from, to })
      const at = fake.glided.length - 1
      return fake.holdsGlides ? new Promise<Glided>((resolve) => void gliding.set(at, resolve)) : Promise.resolve("ended")
    },
    stilled: [],
    still: (element) => void fake.stilled.push(element),
    endGlide: settled("ended"),
    cutGlide: settled("cut"),
    resize: () => watchers.forEach((changed) => changed()),
    resizeWhere: (changed) => [...on].filter(([, element]) => changed(element)).forEach(([told]) => told()),
    watched: () => watchers.size,
    watchedOn: () => [...on.values()],
  }
  return fake
}

export const stripsUnlaid = (element: HTMLElement): Size | null => (element.closest("[data-pane-strip]") === null ? null : { width: 0, height: 0 })
