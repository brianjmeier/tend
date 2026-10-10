import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react"

import { RegionRow, pruneLayout, restoreRegion, tuckRegion, type RegionLayout } from "./regions"
import { useScreen } from "./screen"

const KEYS = ["board", "chat"]
const FIRST: RegionLayout = { sizes: { board: 4, chat: 3 }, tucked: [] }
const DeskContext = createContext(false)

export const useInDesk = (): boolean => useContext(DeskContext)

type Restored = { readonly layout: RegionLayout; readonly chatTuckedAt: number | null }
const FRESH: Restored = { layout: FIRST, chatTuckedAt: null }

const restore = (bytes: string | undefined): Restored => {
  if (bytes === undefined) return FRESH
  try {
    const value: unknown = JSON.parse(bytes)
    if (typeof value !== "object" || value === null || Array.isArray(value)) return FRESH
    const saved = value as Record<string, unknown>
    if (saved.v !== 1 && saved.v !== 2) return FRESH
    const sizes = typeof saved.sizes === "object" && saved.sizes !== null && !Array.isArray(saved.sizes)
      ? Object.fromEntries(Object.entries(saved.sizes).filter(([key, size]) => KEYS.includes(key) && typeof size === "number" && Number.isFinite(size) && size > 0))
      : {}
    const tucked = Array.isArray(saved.tucked) ? saved.tucked.filter((key): key is string => typeof key === "string" && KEYS.includes(key)) : []
    return {
      layout: { sizes: { ...FIRST.sizes, ...sizes }, tucked: [...new Set(tucked)] },
      chatTuckedAt: saved.v === 2 && typeof saved.chatTuckedAt === "number" && Number.isSafeInteger(saved.chatTuckedAt) && saved.chatTuckedAt >= 0 ? saved.chatTuckedAt : null,
    }
  } catch {
    return FRESH
  }
}

export type DeskSurfaceProps = {
  readonly label: string
  readonly chat: ReactNode
  readonly board: ReactNode
  readonly sessionId?: string
  readonly remembered?: string
  readonly revision?: number
  readonly onRemember?: (bytes: string) => void
  readonly boardOpen?: boolean
  readonly onBoardOpenChange?: (open: boolean) => void
  readonly boardRequest?: { readonly id: number }
}

export function Desk(props: DeskSurfaceProps) {
  return <DeskContent key={props.sessionId} {...props} />
}

function DeskContent({ label, chat, board, sessionId, remembered, revision = 0, onRemember, boardOpen, onBoardOpenChange, boardRequest }: DeskSurfaceProps) {
  const screen = useScreen()
  const [restored] = useState(() => restore(remembered))
  const [layout, setLayout] = useState(() => boardOpen === false ? tuckRegion(restored.layout, "board") : restored.layout)
  const held = useRef(layout)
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
    remember.current?.(JSON.stringify({ v: 2, opened: KEYS, sizes: clean.sizes, tucked: clean.tucked, ...(tuckedAt.current === null ? {} : { chatTuckedAt: tuckedAt.current }) }))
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
  return (
    <DeskContext.Provider value={true}>
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-desk-surface="" data-session-desk={sessionId}>
      <RegionRow
        label={`${label} regions`}
        touch={screen.touch}
        stacked={screen.kind === "phone"}
        layout={layout}
        onLayout={arrange}
        regions={[
          {
            key: "board", name: "Board", label: "Board region", icon: "shapes", min: 560, minBlock: 240,
            node: layout.tucked.includes("board") ? null : (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={screen.kind === "phone" ? { minHeight: 320 } : undefined}>{board}</div>
            ),
          },
          {
            key: "chat", name: "Chat", icon: "leaf", min: 360, minBlock: 320,
            ...(layout.tucked.includes("chat") && tuckedAt.current !== null && revision > tuckedAt.current ? { dot: "unread" as const } : {}),
            node: <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={screen.kind === "phone" ? { height: "min(640px, 80dvh)", minHeight: 320 } : undefined}>{chat}</div>,
          },
        ]}
      />
    </div>
    </DeskContext.Provider>
  )
}
