import type { Size } from "../src/kit/measure"
import type { Anchor, Box, NearView, RevealWay, Scroll, Spot } from "../src/transcript/scroll"

export type FakeScroll = Scroll & {
  near: Scroll["near"]
  readonly held: Anchor[]
  readonly bottoms: { count: number }
  readonly bottomed: HTMLElement[]
  readonly revealed: { readonly element: HTMLElement; readonly way: RevealWay }[]
  readonly revealedAcross: { readonly element: HTMLElement; readonly row: HTMLElement }[]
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
  aboveOf: (element: HTMLElement) => number | null
  pointedAt: (document: Document, at: Spot) => Element | null
  isNearView: (element: Element) => boolean
  readonly moveView: () => void
}

export const fakeScroll = (): FakeScroll => {
  const watchers = new Set<() => void>()
  const on = new Map<() => void, HTMLElement>()
  const views = new Set<() => void>()
  const fake: FakeScroll = {
    held: [],
    bottoms: { count: 0 },
    bottomed: [],
    revealed: [],
    revealedAcross: [],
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
    aboveOf: () => null,
    roomAbove: (element) => fake.aboveOf(element),
    pointedAt: () => null,
    isNearView: () => true,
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
    reveal: (element, way) => void fake.revealed.push({ element, way }),
    revealAcross: (element, row) => void fake.revealedAcross.push({ element, row }),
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
    nearView: (_root, elements, _marginPx, changed) => {
      const tell = (): void => changed(elements.map((element): NearView => ({ element, shown: fake.isNearView(element) })))
      tell()
      views.add(tell)
      return () => void views.delete(tell)
    },
    moveView: () => views.forEach((tell) => tell()),
    resize: () => watchers.forEach((changed) => changed()),
    resizeWhere: (changed) => [...on].filter(([, element]) => changed(element)).forEach(([told]) => told()),
    watched: () => watchers.size,
    watchedOn: () => [...on.values()],
  }
  return fake
}

export const stripsUnlaid = (element: HTMLElement): Size | null => (element.closest("[data-pane-strip]") === null ? null : { width: 0, height: 0 })
