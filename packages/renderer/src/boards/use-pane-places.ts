import { useCallback, useRef, useState } from "react"

import type { BoardTarget } from "../../../boards/src/board-geometry"
import { sameHolder } from "../../../boards/src/board-holder"
import { placeOfTarget, settled, type BoardPlace, type PlaceTrail } from "./board-places"
import { pushed, stepped } from "../shell/history"
import type { BoardPlacesPort, PlaceLanding } from "./board-places-port"
import { boardRefOfTarget, type BoardRef } from "./own-window"

type Held<T> = { readonly tab: string; readonly value: T }

export type PanePlacesWorld = {
  readonly trailAt: (path: readonly number[]) => PlaceTrail
  readonly keepTrail: (path: readonly number[], trail: PlaceTrail) => void
  readonly live: (place: BoardPlace) => boolean
  readonly nameOf: (place: BoardPlace) => string
  readonly showSession: (path: readonly number[], sessionId: string) => { readonly tab: string; readonly path: readonly number[] } | null
  readonly openWindow: (ref: BoardRef) => void
}

const keyOf = (path: readonly number[]): string => path.join(".")

export const usePanePlaces = (world: PanePlacesWorld) => {
  const worldRef = useRef(world)
  worldRef.current = world
  const nonce = useRef(0)
  const readers = useRef(new Map<string, () => BoardPlace | null>())
  const attachers = useRef(new Map<string, BoardPlacesPort["attach"]>())
  const [landings, setLandings] = useState<ReadonlyMap<string, Held<PlaceLanding>>>(new Map())
  const [overs, setOvers] = useState<ReadonlyMap<string, Held<string>>>(new Map())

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
    const { showSession, keepTrail } = worldRef.current
    let landedAt = path
    let landedOn = tab
    if (here === null || !sameHolder(here.holder, place.holder)) {
      if ("session" in place.holder) {
        const shown = showSession(path, place.holder.session)
        if (shown === null) return
        landedAt = shown.path
        landedOn = shown.tab
        const key = keyOf(landedAt)
        setOvers((held) => {
          if (!held.has(key)) return held
          const next = new Map(held)
          next.delete(key)
          return next
        })
      } else {
        const station = place.holder.station
        setOvers((held) => new Map(held).set(keyOf(path), { tab, value: station }))
      }
    }
    keepTrail(landedAt, trail)
    nonce.current += 1
    const landing = { place, nonce: nonce.current }
    setLandings((held) => new Map(held).set(keyOf(landedAt), { tab: landedOn, value: landing }))
  }, [])

  const walk = useCallback((path: readonly number[], tab: string, delta: -1 | 1) => {
    const here = readers.current.get(keyOf(path))?.() ?? null
    const step = stepped(settled(worldRef.current.trailAt(path), here), delta, worldRef.current.live)
    if (step !== null) land(path, tab, here, step.entry, step.trail)
  }, [land])

  const portOf = (path: readonly number[], tab: string): BoardPlacesPort => {
    const key = keyOf(path)
    const trail = world.trailAt(path)
    const stepTo = (delta: -1 | 1) => {
      const step = stepped(trail, delta, world.live)
      return step === null ? null : { label: world.nameOf(step.entry), go: () => walk(path, tab, delta) }
    }
    const landing = landings.get(key)
    const over = overs.get(key)
    return {
      landing: landing !== undefined && landing.tab === tab ? landing.value : null,
      over: over !== undefined && over.tab === tab ? over.value : null,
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
          worldRef.current.openWindow(boardRefOfTarget(to))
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
