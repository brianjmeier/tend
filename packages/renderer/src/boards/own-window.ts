
import type { BoardTarget } from "../../../boards/src/board-geometry"
import { holderOfTarget, sameHolder, type PlaceHolder } from "./board-places"

export type BoardRef = {
  readonly holder: PlaceHolder
  readonly board: string
}

export type DetachedSubject =
  | { readonly kind: "station"; readonly stationId: string }
  | {
      readonly kind: "boards"
      readonly id: string
      readonly boards: readonly BoardRef[]
    }

export type WindowFrame = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export const DETACHED_QUERY = "detached"
const LABEL_PREFIX = "detached-"
export const MAIN_LABEL = "main"

const labelSafe = (value: string): string =>
  value.replace(
    /[^A-Za-z0-9_-]/g,
    (char) => `:${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  )

const labelPlain = (value: string): string =>
  value.replace(/:([0-9a-f]{4})/g, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  )

export const newBoardWindowId = (mint: () => string): string =>
  mint().replace(/-/g, "").slice(0, 10)

export const detachedWindowLabel = (subject: DetachedSubject): string =>
  subject.kind === "station"
    ? `${LABEL_PREFIX}station-${labelSafe(subject.stationId)}`
    : `${LABEL_PREFIX}boards-${labelSafe(subject.id)}`

export const isDetachedWindowLabel = (label: string): boolean =>
  label.startsWith(LABEL_PREFIX)

export const detachedWindowUrl = (subject: DetachedSubject): string => {
  const value =
    subject.kind === "station"
      ? `station:${subject.stationId}`
      : `boards:${subject.id}`
  return `index.html?${DETACHED_QUERY}=${encodeURIComponent(value)}`
}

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

export const boardRefOfTarget = (to: BoardTarget): BoardRef => ({ holder: holderOfTarget(to), board: to.board })

export const targetOfBoardRef = (ref: BoardRef): BoardTarget =>
  "session" in ref.holder ? { session: ref.holder.session, board: ref.board } : { station: ref.holder.station, board: ref.board }

export const sameBoardRef = (a: BoardRef, b: BoardRef): boolean =>
  sameHolder(a.holder, b.holder) && a.board === b.board

export const sameDetachedSubject = (
  a: DetachedSubject,
  b: DetachedSubject,
): boolean =>
  a.kind === b.kind &&
  (a.kind === "station"
    ? a.stationId === (b as { stationId: string }).stationId
    : a.id === (b as { id: string }).id)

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


export type BoardWindowSubject = Extract<DetachedSubject, { kind: "boards" }>

export const windowHolding = (
  windows: readonly BoardWindowSubject[],
  ref: BoardRef,
): BoardWindowSubject | undefined =>
  windows.find((window) => window.boards.some((held) => sameBoardRef(held, ref)))

export const joinBoard = (
  window: BoardWindowSubject,
  ref: BoardRef,
): BoardWindowSubject =>
  window.boards.some((held) => sameBoardRef(held, ref))
    ? window
    : { ...window, boards: [...window.boards, ref] }

export const leaveBoard = (
  window: BoardWindowSubject,
  ref: BoardRef,
): BoardWindowSubject | undefined => {
  const boards = window.boards.filter((held) => !sameBoardRef(held, ref))
  return boards.length === 0 ? undefined : { ...window, boards }
}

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

export const TAB_DRAG_SLOP_PX = 7

export const droppedOutsideViewport = (
  point: { readonly x: number; readonly y: number },
  viewport: { readonly width: number; readonly height: number },
): boolean =>
  point.x < 0 || point.y < 0 || point.x > viewport.width || point.y > viewport.height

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

export const besideThisWindow = (screen: { readonly screenX: number; readonly screenY: number }): { readonly x: number; readonly y: number } => ({
  x: screen.screenX + 120,
  y: screen.screenY + 120,
})

export const DETACHED_STATION_SIZE = { width: 960, height: 720 } as const
export const DETACHED_BOARD_SIZE = { width: 900, height: 640 } as const

export const frameForDrop = (
  screen: { readonly x: number; readonly y: number },
  size: { readonly width: number; readonly height: number },
): WindowFrame => ({
  x: Math.round(screen.x),
  y: Math.round(screen.y),
  width: size.width,
  height: size.height,
})


export type CarryOutIntent = {
  readonly from: string
  readonly ref: BoardRef
  readonly screen: { readonly x: number; readonly y: number }
}

export interface DetachedWindowPort {
  readonly open: (subject: DetachedSubject, frame: WindowFrame) => Promise<void>
  readonly onClosed: (
    listener: (label: string) => void,
  ) => Promise<() => void>
  readonly closeThis: () => Promise<void>
  readonly setTitle: (title: string) => Promise<void>
  readonly frames: () => Promise<
    readonly { readonly label: string; readonly frame: WindowFrame }[]
  >
  readonly tellBoards: (label: string, boards: readonly BoardRef[]) => Promise<void>
  readonly onBoards: (
    listener: (boards: readonly BoardRef[]) => void,
  ) => Promise<() => void>
  readonly carryOut: (intent: CarryOutIntent) => Promise<void>
  readonly onCarryOut: (
    listener: (intent: CarryOutIntent) => void,
  ) => Promise<() => void>
  readonly openSession: (sessionId: string, how: "replace" | "tab") => Promise<void>
  readonly onOpenSession: (listener: (sessionId: string, how: "replace" | "tab") => void) => Promise<() => void>
  readonly monitorName: () => Promise<string | undefined>
  readonly tellMonitor: (name: string | undefined) => Promise<void>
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

const namesSomething = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0

const holderIn = (value: unknown): PlaceHolder | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { session, station } = value as Record<string, unknown>
  if (namesSomething(session) && station === undefined) return { session }
  if (namesSomething(station) && session === undefined) return { station }
  return undefined
}

export const boardRefIn = (value: unknown): BoardRef | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { holder, board, sessionId, boardId } = value as Record<string, unknown>
  const held = holderIn(holder)
  if (held !== undefined && namesSomething(board)) return { holder: held, board }
  if (namesSomething(sessionId) && namesSomething(boardId)) return { holder: { session: sessionId }, board: boardId }
  return undefined
}

export const boardsIn = (value: unknown): readonly BoardRef[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const refs = value.map(boardRefIn)
  return refs.every((ref): ref is BoardRef => ref !== undefined) ? refs : undefined
}

export const carryOutIn = (value: unknown): CarryOutIntent | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { from, ref: asked, screen } = value as Record<string, unknown>
  const ref = boardRefIn(asked)
  if (typeof from !== "string" || ref === undefined) return undefined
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
