
import { useCallback, useMemo, useRef, useState } from "react"

import { restoreRegion, tuckRegion, type RegionLayout } from "tend/kit"

import { openInArrangement, restoreArrangement, settleLayout, writeArrangement, type DeskArrangement, type DeskCapacity } from "./desk-arrangement"

export type Standing = "closed" | "tucked" | "standing"

const ALTERNATE: Readonly<Record<string, string>> = { files: "board", board: "files" }
const TABLET_PEERS = 2

export function useDeskStanding({
  remembered,
  first,
  revision,
  capacity,
  given: givenArrangement,
  onArrangement,
  rememberDesk,
  tablet,
}: {
  readonly remembered: string | undefined
  readonly first: DeskArrangement
  readonly revision: number
  readonly capacity: DeskCapacity
  readonly given: DeskArrangement | undefined
  readonly onArrangement: ((arrangement: DeskArrangement) => void) | undefined
  readonly rememberDesk: ((bytes: string) => void) | undefined
  readonly tablet: boolean
}) {
  const [restored] = useState(() => restoreArrangement(remembered, capacity, first))
  const [heldArrangement, setHeldArrangement] = useState<DeskArrangement>(restored.arrangement)
  const desk = givenArrangement ?? heldArrangement
  const opened = desk.opened
  const capped = useCallback(
    (before: RegionLayout, next: RegionLayout, keys: readonly string[] = opened): RegionLayout => {
      if (!tablet) return next
      const standing = (layout: RegionLayout): readonly string[] => keys.filter((key) => !layout.tucked.includes(key))
      const stood = standing(before)
      let held = next
      const up = standing(held)
      if (up.includes("files") && up.includes("board")) {
        held = tuckRegion(held, stood.includes("files") && !stood.includes("board") ? "files" : "board")
      }
      for (const key of standing(held).filter((one) => stood.includes(one))) {
        if (standing(held).length <= TABLET_PEERS) break
        held = tuckRegion(held, key)
      }
      return held
    },
    [tablet, opened],
  )

  const rawRegions = desk.layout
  const regions = useMemo(() => capped(rawRegions, rawRegions), [capped, rawRegions])
  const chatOnRail = regions.tucked.includes("chat")
  const [rail, setRail] = useState<{ readonly tucked: boolean; readonly at: number | null }>(() => ({
    tucked: chatOnRail,
    at: chatOnRail ? (desk.chatTuckedAt ?? revision) : null,
  }))
  if (rail.tucked !== chatOnRail) setRail({ tucked: chatOnRail, at: chatOnRail ? revision : null })
  const tuckedAt = chatOnRail ? (desk.chatTuckedAt ?? (rail.tucked === chatOnRail ? rail.at : revision)) : null
  const written = useRef<string | undefined>(remembered)
  const settle = useCallback(
    (next: DeskArrangement) => {
      const { chatTuckedAt: _seen, ...withoutBaseline } = next
      const settled = next.layout.tucked.includes("chat")
        ? { ...next, chatTuckedAt: chatOnRail ? (next.chatTuckedAt ?? tuckedAt ?? revision) : revision }
        : withoutBaseline
      if (givenArrangement === undefined) setHeldArrangement(settled)
      onArrangement?.(settled)
      const bytes = writeArrangement(settled)
      if (bytes === written.current) return
      written.current = bytes
      rememberDesk?.(bytes)
    },
    [chatOnRail, givenArrangement, onArrangement, rememberDesk, revision, tuckedAt],
  )
  const arrangeOn = (base: DeskArrangement, given: RegionLayout) => settle(settleLayout(base, capped(regions, given, base.opened)))
  const arrange = (next: RegionLayout) => arrangeOn(desk, next)
  const chatActivity = chatOnRail && tuckedAt !== null && revision > tuckedAt

  const standingOf = (key: string): Standing => {
    if (!opened.includes(key)) return "closed"
    return regions.tucked.includes(key) ? "tucked" : "standing"
  }
  const openRegion = (key: string) => {
    const opening = openInArrangement(desk, key)
    let next = restoreRegion(opening.layout, key, opening.opened)
    const other = tablet ? ALTERNATE[key] : undefined
    if (other !== undefined && opening.opened.includes(other) && !next.tucked.includes(other)) next = tuckRegion(next, other)
    arrangeOn(opening, next)
  }
  const toggleRegion = (key: string) => {
    if (standingOf(key) === "standing") arrange(tuckRegion(regions, key))
    else openRegion(key)
  }

  return { restored, desk, opened, regions, settle, arrange, standingOf, open: openRegion, toggle: toggleRegion, chatActivity }
}
