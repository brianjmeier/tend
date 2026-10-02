/**
 * Windows of their own, as the main window keeps them: a station tab
 * carried past the edge opens as a window showing that station alone; a
 * board tab the same, or — let go inside a standing board window's frame —
 * joins that window. A station tab leaves the strip and returns when its
 * window closes. A carried board puts its main workspace away; the app-bar
 * pen opens it again independently of the detached window. The board
 * remembers every window it carried out, so a quit reopens them. A board
 * is on one detached window at most, so it first leaves the window that
 * held it; a window left empty is told so and closes itself. Every memory
 * is this window's to keep; the board windows only ask (carry this out) and
 * hear (these are your boards).
 *
 * The shell's part sits behind the detached-window port; without one (a
 * browser tab) nothing here does anything.
 */

import { useEffect, useRef, useState } from "react"
import { useMintId } from "../platform/ids"

import {
  closeBoardWorkspace,
  forgetDetachedWindow,
  openBoardWorkspace,
  readBoardPreferences,
  rememberDetachedWindow,
  updateDetachedBoards,
} from "../boards/board-preferences"
import type { TendBoardSnapshot } from "../../../protocol/src/client"
import {
  DETACHED_BOARD_SIZE,
  DETACHED_STATION_SIZE,
  detachedSubjectFromLabel,
  detachedWindowLabel,
  detachedWindowPort,
  frameForDrop,
  newBoardWindowId,
  type BoardRef,
  type BoardWindowSubject,
  type DetachedSubject,
} from "../boards/own-window"

type ScreenPoint = { readonly x: number; readonly y: number }

export interface OwnWindows {
  /** A station tab carried out at a screen point. */
  readonly detachStation: (stationId: string, screen: ScreenPoint) => void
  /** A board tab let go on the screens — from this window or from a board
   *  window (`from`). */
  readonly carryBoard: (ref: BoardRef, screen: ScreenPoint, from?: string) => Promise<void>
  /** The sheet comes back to its pane (h4): the window holding the
   *  session's board is told it holds nothing and closes itself; the
   *  pane's sheet opens again. Closing the tab takes the same road. */
  readonly bringBack: (sessionId: string) => void
  /** The display name of the window a session's sheet stands on, when the
   *  window has said (the dock's tooltip); undefined until then. */
  readonly monitorOf: (sessionId: string) => string | undefined
}

export const useOwnWindows = ({
  active,
  snapshot,
  allStationIds,
  tabsOf,
  closeTab,
  returnTab,
  openSession,
}: {
  /** False in a window of its own: it keeps no memories and opens none. */
  readonly active: boolean
  readonly snapshot: TendBoardSnapshot | undefined
  readonly allStationIds: readonly string[]
  /** The tabs the workspace holds right now, for a returning station. */
  readonly tabsOf: () => readonly string[] | null
  /** The tab leaves the strip once its window stands. */
  readonly closeTab: (stationId: string) => void
  /** The tab returns where it stood when its window closes. */
  readonly returnTab: (stationId: string, held: boolean) => void
  /** A board window asked for a session in this window's focused pane (a
   *  tab with ⌘). */
  readonly openSession?: (sessionId: string, how: "replace" | "tab") => void
}): OwnWindows => {
  /* Where each board window stands, as it reports (label → display name). */
  const [monitors, setMonitors] = useState<ReadonlyMap<string, string | undefined>>(new Map())
  const mint = useMintId()
  const windowOf = (sessionId: string): BoardWindowSubject | undefined =>
    (readBoardPreferences().detached ?? [])
      .flatMap((memory) => (memory.subject.kind === "boards" ? [memory.subject] : []))
      .find((subject) => subject.boards.some((ref) => ref.sessionId === sessionId))
  const monitorOf = (sessionId: string): string | undefined => {
    const subject = windowOf(sessionId)
    return subject === undefined ? undefined : monitors.get(detachedWindowLabel(subject))
  }
  const bringBack = (sessionId: string) => {
    const port = detachedWindowPort()
    const subject = windowOf(sessionId)
    openBoardWorkspace(sessionId)
    if (subject === undefined || port === null || !active) return
    const left = subject.boards.filter((ref) => ref.sessionId !== sessionId)
    if (left.length === 0) forgetDetachedWindow(subject)
    else updateDetachedBoards(subject.id, left)
    void port.tellBoards(detachedWindowLabel(subject), left)
  }
  const detachStation = (stationId: string, screen: ScreenPoint) => {
    const port = detachedWindowPort()
    if (port === null || !active) return
    const subject: DetachedSubject = { kind: "station", stationId }
    const frame = frameForDrop(screen, DETACHED_STATION_SIZE)
    rememberDetachedWindow({ subject, frame })
    /* The tab leaves only once the window stands; a refused window leaves
       the tab where it was. */
    void port.open(subject, frame).then(
      () => closeTab(stationId),
      () => forgetDetachedWindow(subject),
    )
  }

  /* A window belongs to ONE session (h4): a board carried out lands in the
     window that session already has, or in a new one; never in another
     session's window. */
  const carryBoard = async (ref: BoardRef, screen: ScreenPoint, from?: string) => {
    const port = detachedWindowPort()
    if (port === null) return
    if (!active) {
      void port.carryOut({ from: from ?? "", ref, screen })
      return
    }
    const holder = windowOf(ref.sessionId)
    if (holder !== undefined) {
      updateDetachedBoards(holder.id, [ref])
      closeBoardWorkspace(ref.sessionId)
      void port.tellBoards(detachedWindowLabel(holder), [ref])
      return
    }
    const subject: BoardWindowSubject = { kind: "boards", id: newBoardWindowId(mint), boards: [ref] }
    const frame = frameForDrop(screen, DETACHED_BOARD_SIZE)
    rememberDetachedWindow({ subject, frame })
    void port.open(subject, frame).then(
      () => closeBoardWorkspace(ref.sessionId),
      () => forgetDetachedWindow(subject),
    )
  }
  const carryBoardRef = useRef(carryBoard)
  carryBoardRef.current = carryBoard

  /* Board windows ask this window to carry their tabs away. */
  useEffect(() => {
    const port = detachedWindowPort()
    if (port === null || !active) return
    let unsubscribe: (() => void) | undefined
    let cancelled = false
    void port
      .onCarryOut((intent) => {
        void carryBoardRef.current(intent.ref, intent.screen, intent.from)
      })
      .then((stop) => {
        if (cancelled) stop()
        else unsubscribe = stop
      })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [active])

  /* Board windows open sessions in this window's focused pane and say
     which display they stand on. */
  const openSessionRef = useRef(openSession)
  openSessionRef.current = openSession
  useEffect(() => {
    const port = detachedWindowPort()
    if (port === null || !active) return
    const stops: (() => void)[] = []
    let cancelled = false
    void port.onOpenSession((sessionId, how) => openSessionRef.current?.(sessionId, how)).then((stop) => {
      if (cancelled) stop()
      else stops.push(stop)
    })
    void port
      .onMonitor((report) => setMonitors((held) => new Map(held).set(report.label, report.name)))
      .then((stop) => {
        if (cancelled) stop()
        else stops.push(stop)
      })
    return () => {
      cancelled = true
      for (const stop of stops) stop()
    }
  }, [active])

  /* A window closed: a station's tab returns to the strip; a board window
     closing — Bring back, ×, or the OS — brings its sheet back to the
     pane, silently (h8). */
  const returnTabRef = useRef(returnTab)
  returnTabRef.current = returnTab
  /* What a closing board window held, read before its memory is forgotten. */
  const heldBoardsOf = (label: string): readonly BoardRef[] =>
    (readBoardPreferences().detached ?? [])
      .flatMap((memory) => (memory.subject.kind === "boards" ? [memory.subject] : []))
      .find((subject) => detachedWindowLabel(subject) === label)?.boards ?? []
  const tabsOfRef = useRef(tabsOf)
  tabsOfRef.current = tabsOf
  useEffect(() => {
    const port = detachedWindowPort()
    if (port === null || !active) return
    let unsubscribe: (() => void) | undefined
    let cancelled = false
    void port
      .onClosed((label) => {
        const opening = detachedSubjectFromLabel(label)
        if (opening === undefined) return
        const subject: DetachedSubject =
          opening.kind === "station" ? opening : { ...opening, boards: [] }
        const heldBoards = subject.kind === "station" ? [] : heldBoardsOf(label)
        forgetDetachedWindow(subject)
        if (subject.kind !== "station") {
          for (const ref of heldBoards) openBoardWorkspace(ref.sessionId)
          return
        }
        const tabs = tabsOfRef.current()
        returnTabRef.current(subject.stationId, tabs !== null && tabs.includes(subject.stationId))
      })
      .then((stop) => {
        if (cancelled) stop()
        else unsubscribe = stop
      })
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [active])

  /* At boot, once the board has been seen: the windows left open at quit
     open again where they stood; one whose subject is gone is forgotten. */
  const reopened = useRef(false)
  useEffect(() => {
    if (reopened.current || snapshot === undefined || !active) return
    reopened.current = true
    const port = detachedWindowPort()
    const sessionIds = new Set(
      snapshot.stations.flatMap((station) => station.sessions.map((session) => session.id)),
    )
    const boardsOf = new Map(
      snapshot.stations.flatMap((station) =>
        station.sessions.map((session) => [session.id, session.conversation?.boards] as const),
      ),
    )
    for (const memory of readBoardPreferences().detached ?? []) {
      let subject = memory.subject
      if (subject.kind === "boards") {
        /* Boards whose worker or drawing left are shed; a window with none
           left is forgotten. */
        const standing = subject.boards.filter(
          (ref) =>
            sessionIds.has(ref.sessionId) && boardsOf.get(ref.sessionId)?.[ref.boardId] !== undefined,
        )
        if (standing.length !== subject.boards.length) {
          subject = { ...subject, boards: standing }
          if (standing.length > 0) updateDetachedBoards(subject.id, standing)
        }
      }
      const stands =
        subject.kind === "station"
          ? allStationIds.includes(subject.stationId)
          : subject.boards.length > 0
      if (!stands || port === null) {
        forgetDetachedWindow(subject)
        continue
      }
      void port.open(subject, memory.frame).then(
        () => {
          if (subject.kind === "boards") {
            for (const ref of subject.boards) closeBoardWorkspace(ref.sessionId)
          }
        },
        () => forgetDetachedWindow(subject),
      )
    }
  }, [snapshot, active, allStationIds])

  return { detachStation, carryBoard, bringBack, monitorOf }
}
