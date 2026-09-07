import type { DaemonScope } from "../runtime/daemon-runtime"
/**
 * Presence, the host: `boards.present` is a renderer's heartbeat on one
 * board of one conversation, `boards.absent` its leave. The daemon holds
 * the last-heard clock in memory and writes the DOCUMENT only when the set
 * of hands changes — join, leave, expiry — so the snapshot's revision moves
 * with the picture, never with the pulse.
 *
 * A hand that stops beating (the phone locked, the tab closed without a
 * goodbye, the network went away) is swept after `BOARD_PRESENCE_TTL_MS`.
 * The same sweep is what makes a restored document honest: a daemon that
 * comes back from a crash restores viewers it never heard from, and its
 * memory is empty, so the first sweep drops every one of them. A board
 * that was dropped, or a session that left the board, sheds its viewers
 * the same way.
 *
 * Only a person looks at a board this way: agents draw and are drawn (the
 * selection ring is theirs already); the wire refuses their credential here.
 *
 * The daemon names every hand: a phone wears the name it was paired under
 * (the caller is a device), the desktop wears the machine's hostname. A
 * name on the wire is honoured only from the user's own authority — that
 * is how a reading daemon forwards a phone's hand to the hosting daemon
 * that holds the board — and never from a device, which cannot rename
 * itself by looking.
 */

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

import { realTimers, type Timers } from "../contexts/loop-host"
import type { Caller } from "../transport/caller"
import { findLive, resolveBoardOwner } from "./session-boards"
import type { RunRecord, StateDocument } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

export const BOARD_PRESENCE_TTL_MS = 30_000
export const BOARD_PRESENCE_SWEEP_MS = 5_000

export type BoardPresenceInput = {
  session: string
  board: string
  /** `id` is the renderer's own handle for its hand (one per page load), so two
   *  phones wearing the same name never share one heartbeat. `name` rides
   *  only on a forwarded hand (see the module comment). */
  viewer: { kind: BoardViewerKind; name?: string; id?: string }
}

/** The face a hand wears in the document — what the heartbeat answers. */
export type BoardViewerFace = { kind: BoardViewerKind; name: string }

/** The name a hand wears: a device's pairing name; a name the user's own
 *  authority vouches for; else this machine. Shared with the routing that
 *  forwards a hand to the daemon holding the board. */
export const presenceFaceName = (
  caller: Caller,
  wireName: string | undefined,
  hostname: string = machineHostname(),
): string => {
  if (caller.kind === "device") return caller.name.slice(0, BOARD_VIEWER_NAME_MAX_CHARS)
  return wireName ?? hostname
}

/** A hand as the daemon holding the board must hear it: the name settled
 *  here, where the caller is known — the hosting daemon sees only the
 *  reading daemon, as the user, and would otherwise wear that machine's
 *  name on a phone's hand. The body is otherwise passed through untouched. */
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
  /** The heartbeat: joins the first time, refreshes after. Answers the
   *  face the daemon recorded, so the renderer knows its own hand. */
  present(input: unknown, caller: Caller): Promise<{ viewer: BoardViewerFace }>
  /** The goodbye: best effort — a hand already gone is not an error. */
  absent(input: unknown, caller: Caller): Promise<void>
  /** Drop every viewer the daemon has not heard from lately, or whose
   *  board is gone. Runs on the sweep timer; callable for a test. */
  sweep(): Promise<void>
  stop(): Promise<void>
}

const speakably: (message: string) => never = (message) => {
  throw new Error(message)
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
  heardAt: number
}

/** Memory is keyed by the hand: a device by its pairing plus the page's
 *  handle, the user by the handle it gave, else by the face it wears; the
 *  document only ever shows one entry per face. */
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

/** The conversation run a session holds — undefined for a terminal or a
 *  session that is not on the board. */
const runOf = (
  document: StateDocument,
  sessionId: string,
): Extract<RunRecord, { kind: "conversation" }> | undefined => {
  const run = findLive(document, sessionId)?.run
  return run?.kind === "conversation" ? run : undefined
}

/** The pure write: one conversation's viewers for one board replaced. */
export const setBoardViewersInDocument = (
  document: StateDocument,
  sessionId: string,
  boardId: string,
  viewers: readonly BoardViewer[],
): StateDocument => ({
  ...document,
  contexts: document.contexts.map((context) => ({
    ...context,
    sessions: context.sessions.map((session) => {
      if (session.id !== sessionId || session.run?.kind !== "conversation") return session
      const run = session.run
      const { boardViewers: _standing, ...rest } = run
      const next = withBoardViewers(run.boardViewers, boardId, viewers)
      return {
        ...session,
        run: next === undefined ? rest : { ...rest, boardViewers: next },
      }
    }),
  })),
})

export const createBoardPresence = (options: {
  scope: DaemonScope
  writer: StateWriter
  timers?: Timers
  now?: () => number
  ttlMs?: number
  sweepMs?: number
  /** The name the desktop's hand wears — this machine's, by default. */
  hostname?: string
}): BoardPresence => {
  const { writer } = options
  const timers = options.timers ?? realTimers
  const now = options.now ?? (() => Date.now())
  const hostname = options.hostname ?? machineHostname()
  const ttlMs = options.ttlMs ?? BOARD_PRESENCE_TTL_MS
  const sweepMs = options.sweepMs ?? BOARD_PRESENCE_SWEEP_MS
  const heard = new Map<string, Heard>()
  let sweeper: unknown
  let stopped = false

  const scope = options.scope.child(() => {
    stopped = true
    if (sweeper !== undefined) timers.clearTimeout(sweeper)
    sweeper = undefined
  }, async () => {
    await operations.close()
    heard.clear()
  })
  const operations = scope.child()

  const admit = <T>(operation: () => Promise<T>): Promise<T> => {
    if (stopped) return Promise.reject(new Error("The publication owner is closed."))
    let work: DaemonScope
    try { work = operations.child() } catch (error) { return Promise.reject(error) }
    const settled = Promise.withResolvers<void>()
    work.own(() => settled.promise)
    return (async () => {
      try { return await operation() }
      finally { settled.resolve(); await work.close() }
    })()
  }

  const requirePerson = (caller: Caller, name: string): void => {
    if (caller.kind === "agent") {
      speakably(`${name} is a person's: an agent is on the board by its selection, not by looking.`)
    }
  }

  const arm = (): void => {
    if (stopped || sweeper !== undefined) return
    sweeper = timers.setTimeout(() => {
      sweeper = undefined
      if (stopped) return
      void sweep()
        .catch((error: unknown) => {
          console.error("[tend] the board presence sweep failed:", error)
        })
        .finally(() => {
          if (heard.size > 0) arm()
        })
    }, sweepMs)
  }

  /** Every viewer the document holds that memory does not vouch for, or
   *  whose board is gone, leaves in one write. */
  const sweep = (): Promise<void> => admit(async () => {
    const at = now()
    for (const [key, entry] of heard) {
      if (at - entry.heardAt > ttlMs) heard.delete(key)
    }
    await writer.writeIfChanged((document) => {
      let next = document
      let touched = false
      for (const context of document.contexts) {
        for (const session of context.sessions) {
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

  /** Some hand in memory still wears this face on this board. */
  const vouched = (
    session: string,
    board: string,
    viewer: { kind: BoardViewerKind; name: string },
  ): boolean => {
    const face = boardViewerKey(viewer)
    for (const entry of heard.values()) {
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

  /* Memory of a board that left the document is dropped too, so the sweep
     timer can rest; the document already lacks it, so nothing is written. */
  const forgetBoardsGone = (document: StateDocument): void => {
    for (const [key, entry] of heard) {
      const run = runOf(document, entry.session)
      if (run === undefined || run.boards?.[entry.board] === undefined) {
        heard.delete(key)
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
      known.heardAt = at
      return { viewer }
    }
    await writer.write((document) => {
      const { run } = resolveBoardOwner(document, session)
      if (run.boards?.[board] === undefined) {
        speakably(`The session "${session}" holds no board "${board}".`)
      }
      const standing = run.boardViewers?.[board] ?? []
      if (standing.some((held) => boardViewerKey(held) === boardViewerKey(viewer))) {
        /* The document remembers a hand memory forgot (a restart): adopt it. */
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
    heard.set(key, { session, board, viewer, heardAt: at })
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
    heard.delete(heardKey(session, board, caller, hand.id, viewer))
    /* Another hand wearing the same face keeps the document's entry. */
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

  /* A restored document may hold hands this daemon never heard from: a
     fresh memory vouches for nobody, so one sweep at birth lets them all
     go — no timer, because a host with nobody looking keeps none. */
  void sweep().catch((error: unknown) => {
    console.error("[tend] the board presence sweep at birth failed:", error)
  })

  return {
    present,
    absent,
    sweep,
    stop: () => scope.close(),
  }
}
