import type { DaemonScope } from "../runtime/daemon-runtime"

import {
  BOARD_VIEWER_NAME_MAX_CHARS,
  BOARD_VIEWERS_MAX,
  boardViewerKey,
  isBoardViewerKind,
  withBoardViewers,
  type BoardViewer,
  type BoardViewerKind,
} from "../../../../packages/boards/src/board-hands"
import { hostname as machineHostname } from "node:os"

import type { OwnerClock } from "../runtime/timers"
import { createLivenessLedger, createPeriodicSweep } from "../runtime/liveness"
import { admitOperation } from "../runtime/owned-operation"
import type { Caller } from "../transport/caller"
import { findLive, resolveBoardOwner } from "./session-boards"
import { mapConversationRun, type ConversationRunRecord, type StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { report as defaultReport } from "../runtime/report"
import { speakably } from "../../../../packages/protocol/src/errors"

export const BOARD_PRESENCE_TTL_MS = 30_000
export const BOARD_PRESENCE_SWEEP_MS = 5_000

export type BoardPresenceInput = {
  session: string
  board: string
  viewer: { kind: BoardViewerKind; name?: string; id?: string }
}

export type BoardViewerFace = { kind: BoardViewerKind; name: string }

export const presenceFaceName = (
  caller: Caller,
  wireName: string | undefined,
  hostname: string = machineHostname(),
): string => {
  if (caller.kind === "device") return caller.name.slice(0, BOARD_VIEWER_NAME_MAX_CHARS)
  return wireName ?? hostname
}

export const forwardedPresence = (
  input: unknown,
  caller: Caller,
  hostname: string = machineHostname(),
): unknown => {
  if (!isRecord(input)) return input
  const viewer = isRecord(input.viewer) ? input.viewer : {}
  return {
    ...input,
    viewer: {
      ...viewer,
      name: presenceFaceName(
        caller,
        typeof viewer.name === "string" ? viewer.name : undefined,
        hostname,
      ),
    },
  }
}

export type BoardPresence = {
  present(input: unknown, caller: Caller): Promise<{ viewer: BoardViewerFace }>
  absent(input: unknown, caller: Caller): Promise<void>
  sweep(): Promise<void>
  stop(): Promise<void>
}

const decodeInput = (value: unknown, name: string): BoardPresenceInput => {
  if (!isRecord(value)) speakably(`${name} takes an object.`)
  for (const key of Object.keys(value)) {
    if (!["session", "board", "viewer"].includes(key)) {
      speakably(`${name} does not take "${key}".`)
    }
  }
  if (typeof value.session !== "string" || value.session.length === 0) {
    speakably(`${name} needs "session".`)
  }
  if (typeof value.board !== "string" || value.board.length === 0) {
    speakably(`${name} needs "board".`)
  }
  if (!isRecord(value.viewer)) speakably(`${name} needs "viewer".`)
  const viewer = value.viewer
  for (const key of Object.keys(viewer)) {
    if (!["kind", "name", "id"].includes(key)) speakably(`${name}.viewer does not take "${key}".`)
  }
  if (!isBoardViewerKind(viewer.kind)) {
    speakably(`${name}.viewer.kind must be desktop, phone, or tablet.`)
  }
  if (viewer.name !== undefined) {
    if (typeof viewer.name !== "string" || viewer.name.trim().length === 0) {
      speakably(`${name}.viewer.name must be a non-empty string.`)
    }
    if (viewer.name.length > BOARD_VIEWER_NAME_MAX_CHARS) {
      speakably(`${name}.viewer.name is at most ${BOARD_VIEWER_NAME_MAX_CHARS} characters.`)
    }
  }
  if (viewer.id !== undefined) {
    if (typeof viewer.id !== "string" || viewer.id.length === 0 || viewer.id.length > 64) {
      speakably(`${name}.viewer.id is a string of at most 64 characters.`)
    }
  }
  return {
    session: value.session,
    board: value.board,
    viewer: {
      kind: viewer.kind,
      ...(viewer.name === undefined ? {} : { name: viewer.name }),
      ...(viewer.id === undefined ? {} : { id: viewer.id }),
    },
  }
}

type Heard = {
  session: string
  board: string
  viewer: BoardViewerFace
}

const heardKey = (
  session: string,
  board: string,
  caller: Caller,
  handle: string | undefined,
  face: BoardViewerFace,
) => {
  const hand =
    caller.kind === "device"
      ? `device:${caller.deviceId}:${handle ?? ""}`
      : (handle ?? boardViewerKey(face))
  return `${session}\u0000${board}\u0000${hand}`
}

const runOf = (
  document: StateDocument,
  sessionId: string,
): ConversationRunRecord | undefined => {
  const run = findLive(document, sessionId)?.run
  return run?.kind === "conversation" ? run : undefined
}

export const setBoardViewersInDocument = (
  document: StateDocument,
  sessionId: string,
  boardId: string,
  viewers: readonly BoardViewer[],
): StateDocument => ({
  ...document,
  stations: document.stations.map((station) => ({
    ...station,
    sessions: station.sessions.map((session) => {
      if (session.id !== sessionId || session.run?.kind !== "conversation") return session
      const run = session.run
      const { boardViewers: _standing, ...rest } = run
      const next = withBoardViewers(run.boardViewers, boardId, viewers)
      return mapConversationRun(session, () =>
        next === undefined ? rest : { ...rest, boardViewers: next },
      )
    }),
  })),
})

export const createBoardPresence = (options: {
  scope: DaemonScope
  writer: StateWriter
  clock: OwnerClock
  ttlMs?: number
  sweepMs?: number
  hostname?: string
}): BoardPresence => {
  const { writer } = options
  const timers = options.clock.timers
  const now = options.clock.now
  const hostname = options.hostname ?? machineHostname()
  const ttlMs = options.ttlMs ?? BOARD_PRESENCE_TTL_MS
  const sweepMs = options.sweepMs ?? BOARD_PRESENCE_SWEEP_MS
  const heard = createLivenessLedger<string, Heard>({ ttlMs, reaping: { kind: "caller" } })

  const scope = options.scope.child(() => {
    sweeper.stop()
  }, async () => {
    await operations.close()
    heard.clear()
  })
  const operations = scope.child()

  const admit = <T>(operation: () => Promise<T>): Promise<T> =>
    scope.accepting
      ? admitOperation(operations, operation, "The publication owner is closed.")
      : Promise.reject(new Error("The publication owner is closed."))

  const requirePerson = (caller: Caller, name: string): void => {
    if (caller.kind === "agent") {
      speakably(`${name} is a person's: an agent is on the board by its selection, not by looking.`)
    }
  }

  const sweeper = createPeriodicSweep({
    timers,
    everyMs: sweepMs,
    sweep: () => sweep(),
    report: (error) => { defaultReport("[tend] the board presence sweep failed:", error) },
    again: () => heard.size > 0,
  })
  const arm = (): void => sweeper.arm()

  const sweep = (): Promise<void> => admit(async () => {
    const at = now()
    heard.expire(at)
    await writer.writeIfChanged((document) => {
      let next = document
      let touched = false
      for (const station of document.stations) {
        for (const session of station.sessions) {
          const run = session.run
          if (run?.kind !== "conversation" || run.boardViewers === undefined) continue
          for (const [boardId, viewers] of Object.entries(run.boardViewers)) {
            const boardStands = run.boards?.[boardId] !== undefined
            const kept = boardStands
              ? viewers.filter((viewer) => vouched(session.id, boardId, viewer))
              : []
            if (kept.length === viewers.length) continue
            touched = true
            next = setBoardViewersInDocument(next, session.id, boardId, kept)
          }
        }
      }
      forgetBoardsGone(next)
      return touched ? next : undefined
    })
  })

  const vouched = (
    session: string,
    board: string,
    viewer: { kind: BoardViewerKind; name: string },
  ): boolean => {
    const face = boardViewerKey(viewer)
    for (const [, entry] of heard.entries()) {
      if (
        entry.session === session &&
        entry.board === board &&
        boardViewerKey(entry.viewer) === face
      ) {
        return true
      }
    }
    return false
  }

  const forgetBoardsGone = (document: StateDocument): void => {
    for (const [key, entry] of [...heard.entries()]) {
      const run = runOf(document, entry.session)
      if (run === undefined || run.boards?.[entry.board] === undefined) {
        heard.forget(key)
      }
    }
  }

  const present: BoardPresence["present"] = (input, caller) => admit(async () => {
    requirePerson(caller, "boards.present")
    const { session, board, viewer: hand } = decodeInput(input, "boards.present")
    const viewer: BoardViewerFace = {
      kind: hand.kind,
      name: presenceFaceName(caller, hand.name, hostname),
    }
    const key = heardKey(session, board, caller, hand.id, viewer)
    const known = heard.get(key)
    const at = now()
    if (known !== undefined) {
      heard.heard(key, known, at)
      return { viewer }
    }
    await writer.write((document) => {
      const { run } = resolveBoardOwner(document, session)
      if (run.boards?.[board] === undefined) {
        speakably(`The session "${session}" holds no board "${board}".`)
      }
      const standing = run.boardViewers?.[board] ?? []
      if (standing.some((held) => boardViewerKey(held) === boardViewerKey(viewer))) {
        return document
      }
      if (standing.length >= BOARD_VIEWERS_MAX) {
        speakably(`The board "${board}" already has ${BOARD_VIEWERS_MAX} hands on it.`)
      }
      return setBoardViewersInDocument(document, session, board, [
        ...standing,
        { kind: viewer.kind, name: viewer.name, since: new Date(at).toISOString() },
      ])
    })
    heard.heard(key, { session, board, viewer }, at)
    arm()
    return { viewer }
  })

  const absent: BoardPresence["absent"] = (input, caller) => admit(async () => {
    requirePerson(caller, "boards.absent")
    const { session, board, viewer: hand } = decodeInput(input, "boards.absent")
    const viewer: BoardViewerFace = {
      kind: hand.kind,
      name: presenceFaceName(caller, hand.name, hostname),
    }
    heard.forget(heardKey(session, board, caller, hand.id, viewer))
    if (vouched(session, board, viewer)) return
    await writer.writeIfChanged((document) => {
      const standing = runOf(document, session)?.boardViewers?.[board]
      if (standing === undefined) return undefined
      const kept = standing.filter((held) => boardViewerKey(held) !== boardViewerKey(viewer))
      return kept.length === standing.length
        ? undefined
        : setBoardViewersInDocument(document, session, board, kept)
    })
  })

  void sweep().catch((error: unknown) => {
    defaultReport("[tend] the board presence sweep at birth failed:", error)
  })

  return {
    present,
    absent,
    sweep,
    stop: () => scope.close(),
  }
}
