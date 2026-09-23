/**
 * How one Worker's desk stands, on a desk that is alive: the arrangement
 * restored once at mount (DK-08), read through the iPad's limit (DK-06),
 * settled back to the daemon on every change the hand makes, and opened or
 * toggled by the doors. `desk-arrangement.ts` knows the memory's shape and
 * its pure rules; this is those rules on a mounted desk.
 */

import { useCallback, useMemo, useRef, useState } from "react"

import { restoreRegion, tuckRegion, type RegionLayout } from "tend/kit"

import { openInArrangement, restoreArrangement, settleLayout, writeArrangement, type DeskArrangement, type DeskCapacity } from "./desk-arrangement"

/** Where a region stands on the desk: not on it, on the rail, or in the row. */
export type Standing = "closed" | "tucked" | "standing"

/** The two regions an iPad can hold honestly are never the file AND the
 *  board (DK-06, decided by the person): a diagram discussion there is board+chat
 *  or file+chat. They are alternates — standing one puts the other on the
 *  rail, one tap away — and this is the whole of that rule. Three narrower
 *  regions is the failure DK-01 exists to kill; portrait, where only one
 *  region stands over the conversation, is the same rule read down the
 *  column. */
const ALTERNATE: Readonly<Record<string, string>> = { files: "board", board: "files" }
/** And the arithmetic behind that decision, spelled on its own so a region
 *  the doors do not open yet cannot make a third one appear in silence. */
const TABLET_PEERS = 2

export function useDeskStanding({
  remembered,
  revision,
  capacity,
  openOn,
  given: givenArrangement,
  onArrangement,
  rememberDesk,
  tablet,
}: {
  /** The bytes the daemon kept beside the session, read once at mount. */
  readonly remembered: string | undefined
  /** The conversation's revision, for the rail's unread dot. */
  readonly revision: number
  readonly capacity: DeskCapacity
  readonly openOn: string | undefined
  readonly given: DeskArrangement | undefined
  readonly onArrangement: ((arrangement: DeskArrangement) => void) | undefined
  readonly rememberDesk: ((bytes: string) => void) | undefined
  readonly tablet: boolean
}) {
  const [restored] = useState(() => {
    const restoration = restoreArrangement(remembered, capacity)
    if (openOn === undefined || capacity[openOn] !== true) return restoration
    return { ...restoration, arrangement: openInArrangement(restoration.arrangement, openOn) }
  })
  const [heldArrangement, setHeldArrangement] = useState<DeskArrangement>(restored.arrangement)
  const desk = givenArrangement ?? heldArrangement
  const opened = desk.opened
  /** The iPad's limit, applied to a layout on its way in or out (DK-06).
   *  It is a *reading* of the arrangement, not an edit of it: the desk keeps
   *  the layout it was given, so turning the iPad back — or carrying the
   *  same remembered desk to a window — stands every region again without
   *  having lost one. What just arrived keeps the screen; what has to go
   *  goes to the rail, one tap away.
   *
   *  Two rules, in order. The **alternates** rule is the person's decision: the
   *  file and the board never share an iPad's screen. The **two peers**
   *  rule is the same decision's arithmetic, and it is written separately
   *  so it still holds for a region that does not exist yet — the doors
   *  already name Web and Terminal, and a rule spelled only as `files` ↔
   *  `board` would let the third one through in silence. */
  const capped = useCallback(
    (before: RegionLayout, next: RegionLayout, keys: readonly string[] = opened): RegionLayout => {
      if (!tablet) return next
      const standing = (layout: RegionLayout): readonly string[] => keys.filter((key) => !layout.tucked.includes(key))
      const stood = standing(before)
      let held = next
      const up = standing(held)
      if (up.includes("files") && up.includes("board")) {
        /* Both stood before this (a turn, or a desk arriving from a window):
           the file is the desk's centre and the board goes, as the artboard
           draws it. Otherwise the one already standing is the one that
           yields to the one just asked for. */
        held = tuckRegion(held, stood.includes("files") && !stood.includes("board") ? "files" : "board")
      }
      /* Whatever is left over two: the ones that were already there go
         first, oldest in `opened` order, so what the hand just asked for is
         the one that stays. */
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
  /* The last bytes the daemon has. The restored file arrives at the editor
     and comes back through `onOpened`; without this the desk would write
     its own memory back at the daemon on every mount. */
  const written = useRef<string | undefined>(remembered)
  const settle = useCallback(
    (next: DeskArrangement) => {
      if (givenArrangement === undefined) setHeldArrangement(next)
      onArrangement?.(next)
      /* Every one of these is settled — the row commits on release, a door
         on a press, a file on the open the editor answered — so it goes
         straight to the daemon with nothing to debounce. */
      const bytes = writeArrangement(next)
      if (bytes === written.current) return
      written.current = bytes
      rememberDesk?.(bytes)
    },
    [givenArrangement, onArrangement, rememberDesk],
  )
  /* A tucked conversation that has moved since it was tucked. The wire has
     no per-conversation unread count, so the desk derives one: the revision
     the conversation stood at when it went to the rail, stamped at the
     moment the desk first draws it there.

     That moment is read off the regions as drawn, not off the gesture:
     the conversation reaches the rail by a tuck this desk makes, by an
     arrangement lent from outside (`given`) that changes under it, by the
     iPad's own reading of a layout — and, for one ALREADY on the rail when
     the desk opens (a remembered desk, DK-08), by the open itself. Whichever
     way, what the person has not seen is whatever comes after that draw,
     and a way onto the rail that stamped nothing would wear no dot however
     much followed. */
  const chatOnRail = regions.tucked.includes("chat")
  const [rail, setRail] = useState<{ readonly tucked: boolean; readonly at: number | null }>(() => ({ tucked: chatOnRail, at: chatOnRail ? revision : null }))
  if (rail.tucked !== chatOnRail) setRail({ tucked: chatOnRail, at: chatOnRail ? revision : null })
  const tuckedAt = rail.tucked === chatOnRail ? rail.at : chatOnRail ? revision : null
  const arrangeOn = (base: DeskArrangement, given: RegionLayout) => settle(settleLayout(base, capped(regions, given, base.opened)))
  const arrange = (next: RegionLayout) => arrangeOn(desk, next)
  const chatActivity = chatOnRail && tuckedAt !== null && revision > tuckedAt

  const standingOf = (key: string): Standing => {
    if (!opened.includes(key)) return "closed"
    return regions.tucked.includes(key) ? "tucked" : "standing"
  }
  const openRegion = (key: string) => {
    /* One settled arrangement carries both the opened region and its
       layout. On the iPad the requested region replaces its alternate. */
    const opening = openInArrangement(desk, key)
    let next = restoreRegion(opening.layout, key, opening.opened)
    const other = tablet ? ALTERNATE[key] : undefined
    if (other !== undefined && opening.opened.includes(other) && !next.tucked.includes(other)) next = tuckRegion(next, other)
    arrangeOn(opening, next)
  }
  /* A door is a toggle where the region is already standing: pressing the
     lit glyph puts the board on the rail, the way the shell's own board
     verb toggles (`menus.ts`). A door that lights up and then does nothing
     is not a door. */
  const toggleRegion = (key: string) => {
    if (standingOf(key) === "standing") arrange(tuckRegion(regions, key))
    else openRegion(key)
  }

  return { restored, desk, opened, regions, settle, arrange, standingOf, open: openRegion, toggle: toggleRegion, chatActivity }
}
