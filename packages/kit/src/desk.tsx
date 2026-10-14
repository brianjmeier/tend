import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { boardElementSelector } from "../../boards/src/board-geometry"
import type { SessionRevealed } from "../../protocol/src/session-reveal"
import { DeskFiles, type DeskFilesPort, type FileShowing } from "./desk-files"
import { Press } from "./primitives"
import { RegionRow, pruneLayout, restoreRegion, tuckRegion, type RegionLayout } from "./regions"
import { useScreen } from "./screen"

const KEYS = ["files", "board", "chat"]
const FIRST: RegionLayout = { sizes: { files: 3, board: 4, chat: 3 }, tucked: ["files"] }
/** What a Desk lends what it holds: whose session it is, and a way to put
 *  one of that session's boards on screen, framed on a shape and maybe an
 *  element inside it. */
export type DeskAim = {
  readonly sessionId: string | undefined
  readonly showBoard: (target: { readonly board: string; readonly shape: string; readonly selector: string | null }) => void
}

const DeskContext = createContext<DeskAim | null>(null)

export const useInDesk = (): boolean => useContext(DeskContext) !== null

export const useDeskAim = (): DeskAim | null => useContext(DeskContext)

type Restored = { readonly layout: RegionLayout; readonly chatTuckedAt: number | null; readonly revealSeen: number }
const FRESH: Restored = { layout: FIRST, chatTuckedAt: null, revealSeen: 0 }

const restore = (bytes: string | undefined): Restored => {
  if (bytes === undefined) return FRESH
  try {
    const value: unknown = JSON.parse(bytes)
    if (typeof value !== "object" || value === null || Array.isArray(value)) return FRESH
    const saved = value as Record<string, unknown>
    if (saved.v !== 1 && saved.v !== 2 && saved.v !== 3) return FRESH
    const sizes = typeof saved.sizes === "object" && saved.sizes !== null && !Array.isArray(saved.sizes)
      ? Object.fromEntries(Object.entries(saved.sizes).filter(([key, size]) => KEYS.includes(key) && typeof size === "number" && Number.isFinite(size) && size > 0))
      : {}
    const tucked = Array.isArray(saved.tucked) ? saved.tucked.filter((key): key is string => typeof key === "string" && KEYS.includes(key)) : []
    return {
      layout: { sizes: { ...FIRST.sizes, ...sizes }, tucked: [...new Set(saved.v === 3 ? tucked : ["files", ...tucked])] },
      chatTuckedAt: saved.v !== 1 && typeof saved.chatTuckedAt === "number" && Number.isSafeInteger(saved.chatTuckedAt) && saved.chatTuckedAt >= 0 ? saved.chatTuckedAt : null,
      revealSeen: typeof saved.revealSeen === "number" && Number.isSafeInteger(saved.revealSeen) && saved.revealSeen >= 0 ? saved.revealSeen : 0,
    }
  } catch {
    return FRESH
  }
}

/** A board to put on screen, framed on a shape when it names one — and on an
 *  element inside that shape when it names one, by the selector that finds it. */
export type BoardAim = { readonly nonce: number; readonly board: string; readonly shape: string | null; readonly selector: string | null }

export type DeskSurfaceProps = {
  readonly label: string
  readonly chat: ReactNode
  /** The board region's content, given the board a reveal aims it at and a
   *  way to ask the row for more room when the target is too small to read. */
  readonly board: ReactNode | ((aim: BoardAim | null, needsRoom: (px: number) => void) => ReactNode)
  readonly sessionId?: string
  readonly remembered?: string
  readonly revision?: number
  readonly onRemember?: (bytes: string) => void
  readonly boardOpen?: boolean
  readonly onBoardOpenChange?: (open: boolean) => void
  readonly boardRequest?: { readonly id: number }
  /** The session's working folder; without it the Desk has no Files region. */
  readonly files?: DeskFilesPort
  /** The last thing the session revealed; the Desk opens each one once. */
  readonly reveal?: SessionRevealed | null
}

export function Desk(props: DeskSurfaceProps) {
  return <DeskContent key={props.sessionId} {...props} />
}

function DeskContent({ label, chat, board, sessionId, remembered, revision = 0, onRemember, boardOpen, onBoardOpenChange, boardRequest, files, reveal = null }: DeskSurfaceProps) {
  const screen = useScreen()
  const [restored] = useState(() => restore(remembered))
  const [layout, setLayout] = useState(() => boardOpen === false ? tuckRegion(restored.layout, "board") : restored.layout)
  const held = useRef(layout)
  const revealSeen = useRef(restored.revealSeen)
  const tuckedAt = useRef(layout.tucked.includes("chat") ? restored.chatTuckedAt ?? revision : null)
  const remember = useRef(onRemember)
  remember.current = onRemember
  const boardChanged = useRef(onBoardOpenChange)
  boardChanged.current = onBoardOpenChange
  const wanted = useRef(boardOpen)
  const arrange = useCallback((next: RegionLayout) => {
    const clean = pruneLayout(next, KEYS)
    const wasOpen = !held.current.tucked.includes("board")
    const isOpen = !clean.tucked.includes("board")
    if (!held.current.tucked.includes("chat") && clean.tucked.includes("chat")) tuckedAt.current = revision
    if (!clean.tucked.includes("chat")) tuckedAt.current = null
    held.current = clean
    setLayout(clean)
    if (wasOpen !== isOpen) boardChanged.current?.(isOpen)
    remember.current?.(JSON.stringify({ v: 3, opened: KEYS, sizes: clean.sizes, tucked: clean.tucked, revealSeen: revealSeen.current, ...(tuckedAt.current === null ? {} : { chatTuckedAt: tuckedAt.current }) }))
  }, [revision])
  useEffect(() => { boardChanged.current?.(!held.current.tucked.includes("board")) }, [])
  useEffect(() => {
    if (boardOpen === undefined || boardOpen === wanted.current) return
    wanted.current = boardOpen
    const next = boardOpen ? restoreRegion(held.current, "board", KEYS) : tuckRegion(held.current, "board")
    if (next !== held.current) arrange(next)
  }, [boardOpen, arrange])
  const requestId = boardRequest?.id
  const delivered = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (requestId === undefined || requestId === delivered.current) return
    delivered.current = requestId
    const next = restoreRegion(held.current, "board", KEYS)
    if (next !== held.current) arrange(next)
  }, [requestId, arrange])
  const [fileShowing, setFileShowing] = useState<FileShowing | null>(null)
  const [boardAim, setBoardAim] = useState<BoardAim | null>(null)
  const [grow, setGrow] = useState<{ readonly key: string; readonly px: number; readonly nonce: number } | null>(null)
  const grows = useRef(0)
  const needsRoom = useCallback((px: number) => {
    grows.current += 1
    setGrow({ key: "board", px, nonce: grows.current })
  }, [])
  const shows = useRef(0)
  const aimBoard = useCallback((aim: Omit<BoardAim, "nonce">) => {
    shows.current += 1
    setBoardAim({ nonce: shows.current, ...aim })
    arrange(restoreRegion(held.current, "board", KEYS))
  }, [arrange])
  const show = useCallback((shown: SessionRevealed) => {
    const target = shown.target
    revealSeen.current = Math.max(revealSeen.current, shown.nonce)
    if (target.kind === "board") {
      aimBoard({ board: target.board, shape: target.shape, selector: target.element === null ? null : boardElementSelector(target.element) })
      return
    }
    shows.current += 1
    setFileShowing({ nonce: shows.current, path: target.path, line: target.line })
    arrange(restoreRegion(held.current, "files", KEYS))
  }, [arrange, aimBoard])
  const lent = useMemo((): DeskAim => ({ sessionId, showBoard: (target) => aimBoard(target) }), [sessionId, aimBoard])
  const showable = reveal === null || (reveal.target.kind === "file" && files === undefined) ? null : reveal
  useEffect(() => {
    if (showable === null || showable.nonce <= revealSeen.current) return
    show(showable)
  }, [showable, show])
  return (
    <DeskContext.Provider value={lent}>
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-desk-surface="" data-session-desk={sessionId}>
      <RegionRow
        label={`${label} regions`}
        touch={screen.touch}
        stacked={screen.kind === "phone"}
        layout={layout}
        onLayout={arrange}
        grow={grow}
        regions={[
          ...(files === undefined ? [] : [{
            key: "files", name: "Files", icon: "folder" as const, min: 240, minBlock: 240,
            node: (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={screen.kind === "phone" ? { height: "min(560px, 70dvh)", minHeight: 320 } : undefined}>
                <DeskFiles files={files} watching={!layout.tucked.includes("files")} revision={revision} showing={fileShowing} />
              </div>
            ),
          }]),
          {
            key: "board", name: "Board", label: "Board region", icon: "shapes", min: 560, minBlock: 240,
            node: layout.tucked.includes("board") ? null : (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={screen.kind === "phone" ? { minHeight: 320 } : undefined}>{typeof board === "function" ? board(boardAim, needsRoom) : board}</div>
            ),
          },
          {
            key: "chat", name: "Chat", icon: "leaf", min: 360, minBlock: 320,
            ...(layout.tucked.includes("chat") && tuckedAt.current !== null && revision > tuckedAt.current ? { dot: "unread" as const } : {}),
            node: (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={screen.kind === "phone" ? { height: "min(640px, 80dvh)", minHeight: 320 } : undefined}>
                {showable === null ? null : (
                  <div data-desk-revealed="" className="flex shrink-0 items-center border-b border-line px-2 py-1">
                    <Press kind="quiet" size="sm" icon={showable.target.kind === "file" ? "file" : "shapes"} title="Show it again" onClick={() => show(showable)}>
                      <span className="font-mono">{labelOf(showable.target)}</span>
                    </Press>
                  </div>
                )}
                {chat}
              </div>
            ),
          },
        ]}
      />
    </div>
    </DeskContext.Provider>
  )
}

const labelOf = (target: SessionRevealed["target"]): string => {
  if (target.kind === "file") return target.line === null ? target.path : `${target.path}:${target.line}`
  return target.shape === null ? target.board : `${target.board} · ${target.shape}`
}
