
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { Menu, SessionHeader, type MenuEntry, type PaneNav, type RefChip } from "../../../kit/src/index"
import type { TendBoardStation, TendBoardSession } from "../../../protocol/src/client"
import { shortMachine, shortModel } from "../sessions/names"
import { ageOf } from "../sessions/subagents"
import { useNow } from "./clock"
import { sessionMenuItems, type SessionMenuFacts } from "./menus"
import { sessionDownloads, useDownloads } from "../sessions/downloads"
import { insideOf, sessionState, stateWord } from "./sidebar-model"
import { useDismiss } from "./use-dismiss"

const NO_SESSIONS: ReadonlyMap<string, TendBoardSession> = new Map()

export type SessionVerbs = {
  readonly rename: (name: string) => void
  readonly split: (edge: "right" | "bottom") => void
  readonly board: () => void
  readonly move: (stationId: string) => void
  readonly copyId: () => void
  readonly archive: () => void
  readonly revive: () => void
  readonly restart: () => void
  readonly openInWindow: () => void
  readonly downloads: () => void
}

export const crumbOf = (session: TendBoardSession, station: TendBoardStation | undefined, now: number): string =>
  [
    station?.title,
    shortMachine(session.machine),
    session.conversation?.model === undefined ? undefined : shortModel(session.conversation.model),
    session.createdAt === undefined ? undefined : ageOf(session.createdAt, now),
  ]
    .filter((part): part is string => part !== undefined && part.length > 0)
    .join(" · ")

export function SessionPane({
  session,
  station,
  stations,
  detached,
  lost,
  sheetOpen,
  link,
  parent,
  refs,
  nav,
  phone,
  inset,
  renameRequest,
  boardRequest,
  consumeBoardRequest,
  verbs,
  children,
}: {
  readonly session: TendBoardSession
  readonly station: TendBoardStation | undefined
  readonly stations: readonly TendBoardStation[]
  readonly detached: boolean
  readonly lost?: boolean
  readonly sheetOpen?: boolean
  readonly link?: { readonly board: string; readonly box: string; readonly title?: string; readonly onJump?: () => void }
  readonly parent?: { readonly name: string; readonly onJump: () => void }
  readonly refs?: readonly RefChip[]
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
  readonly renameRequest: number
  readonly boardRequest?: { readonly id: number }
  readonly consumeBoardRequest?: (id: number) => void
  readonly verbs: SessionVerbs
  readonly children: ReactNode
}) {
  const now = useNow()
  const [editing, setEditing] = useState(false)
  const [menu, setMenu] = useState<"closed" | "verbs" | "move">("closed")
  const menuRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (renameRequest > 0) setEditing(true)
  }, [renameRequest])
  const boardRequestId = boardRequest?.id
  const answerBoard = useRef({ sheetOpen, board: verbs.board, consume: consumeBoardRequest })
  answerBoard.current = { sheetOpen, board: verbs.board, consume: consumeBoardRequest }
  useEffect(() => {
    if (boardRequestId === undefined) return
    const { sheetOpen: open, board, consume } = answerBoard.current
    if (open !== true) board()
    consume?.(boardRequestId)
  }, [boardRequestId])
  const inside = useCallback(
    (target: EventTarget | null) => target instanceof Node && (menuRef.current?.contains(target) ?? false),
    [],
  )
  const close = useCallback(() => setMenu("closed"), [])
  useDismiss(menu !== "closed", inside, close)

  const state = lost ? "lost" : sessionState(session)
  const name = session.displayName.length > 0 ? session.displayName : session.id
  const childCount = station === undefined ? 0 : insideOf(station, session.id).length
  const facts: SessionMenuFacts = {
    resting: !session.alive,
    conversation: session.conversation !== undefined,
    hasSheet: Object.keys(session.conversation?.boards ?? {}).length > 0,
    detached,
    downloads: sessionDownloads(useDownloads(), session.id).length,
    ...(phone === true ? { phone: true } : {}),
  }
  const closing = (run: () => void) => () => {
    close()
    run()
  }
  const items: readonly MenuEntry[] =
    menu === "move"
      ? stations
          .filter((candidate) => candidate.id !== station?.id)
          .map((candidate) => ({
            label: candidate.title,
            onSelect: closing(() => verbs.move(candidate.id)),
          }))
      : sessionMenuItems(facts, {
          rename: closing(() => setEditing(true)),
          split: (edge) => {
            close()
            verbs.split(edge)
          },
          board: closing(verbs.board),
          move: () => setMenu("move"),
          copyId: closing(verbs.copyId),
          archive: closing(verbs.archive),
          revive: closing(verbs.revive),
          restart: closing(verbs.restart),
          openInWindow: closing(verbs.openInWindow),
          downloads: closing(verbs.downloads),
        })
  return (
    <>
      <SessionHeader
        name={name}
        callsign={session.callsign}
        subtitle={session.subtitle}
        meta={crumbOf(session, station, now)}
        state={state}
        word={stateWord(state)}
        inside={childCount}
        detached={detached}
        sheet={session.conversation !== undefined}
        sheetOpen={sheetOpen}
        link={link}
        parent={parent}
        refs={refs}
        nav={nav}
        phone={phone}
        inset={inset}
        editing={editing}
        menuOpen={menu !== "closed"}
        menu={
          <div ref={menuRef}>
            {


}
            <Menu
              key={menu}
              title={menu === "move" ? { label: name, fact: "Move to…" } : { label: name }}
              items={
                menu === "move" && items.length === 0
                  ? [{ label: "No other station", disabled: true }]
                  : items
              }
            />
          </div>
        }
        onRename={() => setEditing(true)}
        onRenameSubmit={(next) => {
          setEditing(false)
          if (next.length > 0 && next !== name) verbs.rename(next)
        }}
        onRenameCancel={() => setEditing(false)}
        onBoard={verbs.board}
        onMore={() => setMenu((open) => (open === "closed" ? "verbs" : "closed"))}
      />
      {children}
    </>
  )
}
