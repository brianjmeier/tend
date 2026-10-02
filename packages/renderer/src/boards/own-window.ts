/**
 * Windows of their own: a station tab, or a worker's whiteboard, carried out
 * of the main window into a window of its own — the same board, read through
 * the same daemon, drawn by a second renderer on another screen. A board
 * window holds any number of boards, from one worker or several, each on a
 * tab; a board tab dropped inside a standing board window joins it, and one
 * dragged out of a board window leaves for a window of its own.
 *
 * Pure here: what a window shows (its subject), how a subject rides a URL
 * and a window label, the gesture decisions — a tab let go outside the
 * window's own viewport becomes a window; one let go inside another board
 * window's frame joins it — and the bookkeeping of boards joining and
 * leaving a window. The main window keeps every memory; a board window
 * only asks (carry this out) and hears (these are your boards now). The
 * shell's part — opening native windows, hearing them close, telling one
 * window what another decided — sits behind a port, installed once by the
 * entry like the other shell ports: the Tauri shell's in own-window-shell,
 * the browser harness's popups in own-window-browser.
 */

/** One of a worker's boards, named by both ids. */
export type BoardRef = {
  readonly sessionId: string
  readonly boardId: string
}

export type DetachedSubject =
  | { readonly kind: "station"; readonly stationId: string }
  | {
      /** A window of boards. `id` is the window's own handle — the label's
       *  identity never moves when boards join or leave. */
      readonly kind: "boards"
      readonly id: string
      readonly boards: readonly BoardRef[]
    }

/** A window's place on the screens, in logical px. */
export type WindowFrame = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export const DETACHED_QUERY = "detached"
const LABEL_PREFIX = "detached-"
export const MAIN_LABEL = "main"

/* Window labels admit letters, digits and `-/:_.`; a subject id (the
   daemon's `[A-Za-z0-9][A-Za-z0-9_-]*`) rides the label as it is, and any
   other character escapes as `:XXXX` — `:` never occurs in an id, so the
   label alone names the subject again. */
const labelSafe = (value: string): string =>
  value.replace(
    /[^A-Za-z0-9_-]/g,
    (char) => `:${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  )

const labelPlain = (value: string): string =>
  value.replace(/:([0-9a-f]{4})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  )

/** A fresh handle for a window of boards, from the renderer's id source. */
export const newBoardWindowId = (mint: () => string): string =>
  mint().replace(/-/g, "").slice(0, 10)

export const detachedWindowLabel = (subject: DetachedSubject): string =>
  subject.kind === "station"
    ? `${LABEL_PREFIX}station-${labelSafe(subject.stationId)}`
    : `${LABEL_PREFIX}boards-${labelSafe(subject.id)}`

export const isDetachedWindowLabel = (label: string): boolean =>
  label.startsWith(LABEL_PREFIX)

/** The entry's URL for a subject: the one `index.html`, told what to be. A
 *  window of boards is told only its handle — the boards themselves come
 *  from the remembered document and, afterwards, from the main window. */
export const detachedWindowUrl = (subject: DetachedSubject): string => {
  const value =
    subject.kind === "station"
      ? `station:${subject.stationId}`
      : `boards:${subject.id}`
  return `index.html?${DETACHED_QUERY}=${encodeURIComponent(value)}`
}

/** What a window was opened for, read off its own `location.search`;
 *  undefined for the main window. A window of boards knows its handle
 *  here and nothing more. */
export type DetachedOpening =
  | { readonly kind: "station"; readonly stationId: string }
  | { readonly kind: "boards"; readonly id: string }

export const detachedSubjectFromSearch = (
  search: string,
): DetachedOpening | undefined => {
  const value = new URLSearchParams(search).get(DETACHED_QUERY)
  if (value === null) return undefined
  const colon = value.indexOf(":")
  if (colon <= 0) return undefined
  const kind = value.slice(0, colon)
  const id = value.slice(colon + 1)
  if (id === "") return undefined
  if (kind === "station") return { kind: "station", stationId: id }
  if (kind === "boards") return { kind: "boards", id }
  return undefined
}

export const sameBoardRef = (a: BoardRef, b: BoardRef): boolean =>
  a.sessionId === b.sessionId && a.boardId === b.boardId

/** Two subjects name the same window. */
export const sameDetachedSubject = (
  a: DetachedSubject,
  b: DetachedSubject,
): boolean =>
  a.kind === b.kind &&
  (a.kind === "station"
    ? a.stationId === (b as { stationId: string }).stationId
    : a.id === (b as { id: string }).id)

/** The opening a window label names — the label's own inverse. */
export const detachedSubjectFromLabel = (
  label: string,
): DetachedOpening | undefined => {
  if (!label.startsWith(LABEL_PREFIX)) return undefined
  const rest = label.slice(LABEL_PREFIX.length)
  if (rest.startsWith("station-")) {
    const id = labelPlain(rest.slice("station-".length))
    return id === "" ? undefined : { kind: "station", stationId: id }
  }
  if (rest.startsWith("boards-")) {
    const id = labelPlain(rest.slice("boards-".length))
    return id === "" ? undefined : { kind: "boards", id }
  }
  return undefined
}

// ---------------------------------------------------------------------------
// Boards joining and leaving windows — pure bookkeeping over the memories.
// ---------------------------------------------------------------------------

export type BoardWindowSubject = Extract<DetachedSubject, { kind: "boards" }>

/** The window with `ref` on a tab, if any — a board is on one window at
 *  most. */
export const windowHolding = (
  windows: readonly BoardWindowSubject[],
  ref: BoardRef,
): BoardWindowSubject | undefined =>
  windows.find((window) => window.boards.some((held) => sameBoardRef(held, ref)))

/** `ref` joins `window` at its end (already there: unchanged). */
export const joinBoard = (
  window: BoardWindowSubject,
  ref: BoardRef,
): BoardWindowSubject =>
  window.boards.some((held) => sameBoardRef(held, ref))
    ? window
    : { ...window, boards: [...window.boards, ref] }

/** `ref` leaves `window`; an emptied window is answered as undefined. */
export const leaveBoard = (
  window: BoardWindowSubject,
  ref: BoardRef,
): BoardWindowSubject | undefined => {
  const boards = window.boards.filter((held) => !sameBoardRef(held, ref))
  return boards.length === 0 ? undefined : { ...window, boards }
}

/** A tab moved to another place in its window's strip. */
export const reorderBoard = (
  window: BoardWindowSubject,
  ref: BoardRef,
  to: number,
): BoardWindowSubject => {
  const from = window.boards.findIndex((held) => sameBoardRef(held, ref))
  if (from === -1) return window
  const boards = [...window.boards]
  const [moved] = boards.splice(from, 1)
  boards.splice(Math.max(0, Math.min(to, boards.length)), 0, moved!)
  return { ...window, boards }
}

/** A press that travels less than this on screen is a press, not a drag —
 *  the one slop every tab (workspace, board) lifts past. */
export const TAB_DRAG_SLOP_PX = 7

/** The gesture: a tab let go with the pointer outside the viewport is a tab
 *  carried out of the window. Inside — even on the last pixel — it is the
 *  ordinary drop the tree already handles. */
export const droppedOutsideViewport = (
  point: { readonly x: number; readonly y: number },
  viewport: { readonly width: number; readonly height: number },
): boolean =>
  point.x < 0 || point.y < 0 || point.x > viewport.width || point.y > viewport.height

/** Where a board tab let go at a screen point lands: the last-listed board
 *  window whose frame holds the point (the one most recently placed sits
 *  on top), else nowhere — a new window. `except` keeps a window from
 *  catching its own tab. */
export const dropTargetFor = (
  point: { readonly x: number; readonly y: number },
  frames: readonly { readonly label: string; readonly frame: WindowFrame }[],
  except?: string,
): string | undefined => {
  for (let index = frames.length - 1; index >= 0; index -= 1) {
    const { label, frame } = frames[index]!
    if (label === except) continue
    if (!label.startsWith(`${LABEL_PREFIX}boards-`)) continue
    if (
      point.x >= frame.x &&
      point.x <= frame.x + frame.width &&
      point.y >= frame.y &&
      point.y <= frame.y + frame.height
    ) {
      return label
    }
  }
  return undefined
}

export const DETACHED_STATION_SIZE = { width: 960, height: 720 } as const
export const DETACHED_BOARD_SIZE = { width: 900, height: 640 } as const

/** Where a window opens for a drop at a screen point: the drop point is the
 *  window's top-left. Negative coordinates are real — a display left of or
 *  above the main one — so nothing is clamped. */
export const frameForDrop = (
  screen: { readonly x: number; readonly y: number },
  size: { readonly width: number; readonly height: number },
): WindowFrame => ({
  x: Math.round(screen.x),
  y: Math.round(screen.y),
  width: size.width,
  height: size.height,
})

// ---------------------------------------------------------------------------
// The port.
// ---------------------------------------------------------------------------

/** A board window asking the main window to carry one of its tabs away. */
export type CarryOutIntent = {
  readonly from: string
  readonly ref: BoardRef
  readonly screen: { readonly x: number; readonly y: number }
}

export interface DetachedWindowPort {
  readonly open: (subject: DetachedSubject, frame: WindowFrame) => Promise<void>
  /** Hears a detached window close; answers the unsubscribe. */
  readonly onClosed: (
    listener: (label: string) => void,
  ) => Promise<() => void>
  /** Closes the window this renderer runs in — the detached window's own
   *  "Return"; the main window never calls it. */
  readonly closeThis: () => Promise<void>
  /** Names the window this renderer runs in, once it knows what it holds. */
  readonly setTitle: (title: string) => Promise<void>
  /** Where every detached window stands right now, in logical px. */
  readonly frames: () => Promise<
    readonly { readonly label: string; readonly frame: WindowFrame }[]
  >
  /** The main window telling a board window what it holds now. */
  readonly tellBoards: (label: string, boards: readonly BoardRef[]) => Promise<void>
  /** A board window hearing what it holds now. */
  readonly onBoards: (
    listener: (boards: readonly BoardRef[]) => void,
  ) => Promise<() => void>
  /** A board window asking the main window to carry a tab out. */
  readonly carryOut: (intent: CarryOutIntent) => Promise<void>
  /** The main window hearing such requests. */
  readonly onCarryOut: (
    listener: (intent: CarryOutIntent) => void,
  ) => Promise<() => void>
  /** A board window asking the main window to open a session in its
   *  focused pane (a linked card's click, h4) — and to come to the front. */
  readonly openSession: (sessionId: string, how: "replace" | "tab") => Promise<void>
  /** The main window hearing such requests. */
  readonly onOpenSession: (listener: (sessionId: string, how: "replace" | "tab") => void) => Promise<() => void>
  /** The display this renderer's window stands on, by its name — undefined
   *  when the shell cannot say (the dock then says 'in its own window'). */
  readonly monitorName: () => Promise<string | undefined>
  /** A board window telling the main window which display it stands on. */
  readonly tellMonitor: (name: string | undefined) => Promise<void>
  /** The main window hearing where its board windows stand. */
  readonly onMonitor: (
    listener: (report: { readonly label: string; readonly name: string | undefined }) => void,
  ) => Promise<() => void>
}

export const DETACHED_CLOSED_EVENT = "tend://detached-closed"
export const DETACHED_BOARDS_EVENT = "tend://detached-boards"
export const DETACHED_CARRY_OUT_EVENT = "tend://detached-carry-out"
export const DETACHED_OPEN_SESSION_EVENT = "tend://detached-open-session"
export const DETACHED_MONITOR_EVENT = "tend://detached-monitor"

export const openSessionIn = (value: unknown): { readonly sessionId: string; readonly how: "replace" | "tab" } | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { sessionId, how } = value as Record<string, unknown>
  if (typeof sessionId !== "string" || sessionId.length === 0) return undefined
  return { sessionId, how: how === "tab" ? "tab" : "replace" }
}

export const monitorReportIn = (value: unknown): { readonly label: string; readonly name: string | undefined } | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { label, name } = value as Record<string, unknown>
  if (typeof label !== "string") return undefined
  return { label, name: typeof name === "string" ? name : undefined }
}

let installedPort: DetachedWindowPort | null = null

export const installDetachedWindowPort = (port?: DetachedWindowPort): void => {
  installedPort = port ?? null
}

export const detachedWindowPort = (): DetachedWindowPort | null => installedPort

/* Ledger 171 (#17): what another window sends is read strictly — an empty
   id names no session and no board, and a non-finite coordinate lands
   nowhere on any screen. Neither is a fact this side can act on. */
const namesSomething = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0

export const isBoardRef = (value: unknown): value is BoardRef =>
  typeof value === "object" &&
  value !== null &&
  namesSomething((value as { sessionId?: unknown }).sessionId) &&
  namesSomething((value as { boardId?: unknown }).boardId)

export const boardsIn = (value: unknown): readonly BoardRef[] | undefined =>
  Array.isArray(value) && value.every(isBoardRef) ? value : undefined

export const carryOutIn = (value: unknown): CarryOutIntent | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { from, ref, screen } = value as Record<string, unknown>
  if (typeof from !== "string" || !isBoardRef(ref)) return undefined
  if (
    typeof screen !== "object" ||
    screen === null ||
    !Number.isFinite((screen as { x?: unknown }).x) ||
    !Number.isFinite((screen as { y?: unknown }).y)
  ) {
    return undefined
  }
  return { from, ref, screen: screen as { x: number; y: number } }
}
