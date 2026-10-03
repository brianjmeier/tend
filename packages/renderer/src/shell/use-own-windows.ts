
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
  readonly detachStation: (stationId: string, screen: ScreenPoint) => void
  readonly carryBoard: (ref: BoardRef, screen: ScreenPoint, from?: string) => Promise<void>
  readonly bringBack: (sessionId: string) => void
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
  readonly active: boolean
  readonly snapshot: TendBoardSnapshot | undefined
  readonly allStationIds: readonly string[]
  readonly tabsOf: () => readonly string[] | null
  readonly closeTab: (stationId: string) => void
  readonly returnTab: (stationId: string, held: boolean) => void
  readonly openSession?: (sessionId: string, how: "replace" | "tab") => void
}): OwnWindows => {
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
    void port.open(subject, frame).then(
      () => closeTab(stationId),
      () => forgetDetachedWindow(subject),
    )
  }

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

  const returnTabRef = useRef(returnTab)
  returnTabRef.current = returnTab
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
