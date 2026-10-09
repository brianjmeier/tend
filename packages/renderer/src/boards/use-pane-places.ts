import { useCallback, useMemo, useRef, useState } from "react"
import type { BoardTarget } from "../../../boards/src/board-geometry"
import { sameHolder, type BoardHolder } from "../../../boards/src/board-holder"
import { placeOfTarget, settled, type BoardPlace, type PlaceTrail } from "./board-places"
import { pushed, stepped } from "../shell/history"
import type { BoardPlacesPort, PlaceLanding } from "./board-places-port"
import { boardAt } from "./board-link-standing"
import type { TendBoardStation } from "../../../protocol/src/client"
import { boardRefOf, type BoardRef } from "../../../boards/src/board-holder"

type Held<T> = { readonly tab: string; readonly value: T }

export type PaneShowing =
  | { readonly kind: "moved"; readonly tab: string; readonly path: readonly number[] }
  | { readonly kind: "shown-here" }
  | { readonly kind: "nowhere" }

export type PanePlacesWorld = {
  readonly trailAt: (path: readonly number[]) => PlaceTrail
  readonly keepTrail: (path: readonly number[], trail: PlaceTrail) => void
  readonly stations: readonly TendBoardStation[]
  readonly show: (path: readonly number[], place: BoardPlace) => PaneShowing
  readonly openWindow: (ref: BoardRef) => void
}

const keyOf = (path: readonly number[]): string => path.join(".")

export const usePanePlaces = (world: PanePlacesWorld) => {
  const worldRef = useRef(world)
  worldRef.current = world
  const boardOf = useMemo(() => boardAt(world.stations), [world.stations])
  const live = (place: BoardPlace): boolean => boardOf(place) !== undefined
  const liveRef = useRef(live)
  liveRef.current = live
  const nonce = useRef(0)
  const readers = useRef(new Map<string, () => BoardPlace | null>())
  const attachers = useRef(new Map<string, BoardPlacesPort["attach"]>())
  const [landings, setLandings] = useState<ReadonlyMap<string, Held<PlaceLanding>>>(new Map())
  const [shown, setShown] = useState<ReadonlyMap<string, Held<BoardHolder>>>(new Map())

  const attachFor = (key: string): BoardPlacesPort["attach"] => {
    const standing = attachers.current.get(key)
    if (standing !== undefined) return standing
    const attach: BoardPlacesPort["attach"] = (read) => {
      readers.current.set(key, read)
      return () => {
        if (readers.current.get(key) === read) readers.current.delete(key)
      }
    }
    attachers.current.set(key, attach)
    return attach
  }

  const land = useCallback((path: readonly number[], tab: string, here: BoardPlace | null, place: BoardPlace, trail: PlaceTrail) => {
    const { show, keepTrail } = worldRef.current
    let landedAt = path
    let landedOn = tab
    if (here === null || !sameHolder(here.holder, place.holder)) {
      const showing = show(path, place)
      if (showing.kind === "nowhere") return
      if (showing.kind === "moved") {
        landedAt = showing.path
        landedOn = showing.tab
        const key = keyOf(landedAt)
        setShown((held) => {
          if (!held.has(key)) return held
          const next = new Map(held)
          next.delete(key)
          return next
        })
      } else {
        setShown((held) => new Map(held).set(keyOf(path), { tab, value: place.holder }))
      }
    }
    keepTrail(landedAt, trail)
    nonce.current += 1
    const landing = { place, nonce: nonce.current }
    setLandings((held) => new Map(held).set(keyOf(landedAt), { tab: landedOn, value: landing }))
  }, [])

  const walk = useCallback((path: readonly number[], tab: string, delta: -1 | 1) => {
    const here = readers.current.get(keyOf(path))?.() ?? null
    const step = stepped(settled(worldRef.current.trailAt(path), here), delta, liveRef.current)
    if (step !== null) land(path, tab, here, step.entry, step.trail)
  }, [land])

  const portOf = (path: readonly number[], tab: string): BoardPlacesPort => {
    const key = keyOf(path)
    const trail = world.trailAt(path)
    const stepTo = (delta: -1 | 1) => {
      const step = stepped(trail, delta, live)
      return step === null ? null : { label: boardOf(step.entry)?.name ?? step.entry.board, go: () => walk(path, tab, delta) }
    }
    const landing = landings.get(key)
    const showing = shown.get(key)
    return {
      landing: landing !== undefined && landing.tab === tab ? landing.value : null,
      shows: showing !== undefined && showing.tab === tab ? showing.value : null,
      back: stepTo(-1),
      forward: stepTo(1),
      attach: attachFor(key),
      landed: (done) =>
        setLandings((held) => {
          if (held.get(key)?.value.nonce !== done) return held
          const next = new Map(held)
          next.delete(key)
          return next
        }),
      follow: (to: BoardTarget, how) => {
        if (how === "window") {
          worldRef.current.openWindow(boardRefOf(to))
          return
        }
        const here = readers.current.get(key)?.() ?? null
        const place = placeOfTarget(to)
        land(path, tab, here, place, pushed(settled(worldRef.current.trailAt(path), here), place))
      },
      switched: (from, to) => worldRef.current.keepTrail(path, pushed(settled(worldRef.current.trailAt(path), from), to)),
    }
  }

  return { portOf, walk }
}
