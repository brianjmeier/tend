/**
 * A session as a tab (h3): the 50px header with every verb — inline
 * rename (R / Enter / Esc), the crumb line, state, the sheet toggle, the
 * ⋯ menu (Kill behind a confirm, Move to… as a second menu) — over today's
 * chat surface, which slice 2 ports. The verbs are the shell's; this
 * renders the header and the menus.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { Menu, SessionHeader, type MenuEntry, type PaneNav, type RefChip } from "../../../kit/src/index"
import type { TendBoardStation, TendBoardSession } from "../../../protocol/src/client"
import { shortMachine, shortModel } from "../sessions/names"
import { ageOf } from "../sessions/subagents"
import { useNow } from "./clock"
import { sessionMenuItems, type SessionMenuFacts } from "./menus"
import { insideOf, sessionState, stateWord } from "./sidebar-model"
import { useDismiss } from "./use-dismiss"

const NO_SESSIONS: ReadonlyMap<string, TendBoardSession> = new Map()

export type SessionVerbs = {
  readonly rename: (name: string) => void
  readonly split: (edge: "right" | "bottom") => void
  readonly board: () => void
  readonly move: (contextId: string) => void
  readonly copyId: () => void
  readonly archive: () => void
  readonly kill: () => void
  readonly revive: () => void
  readonly openInWindow: () => void
}

/** context · machine · model · age — what the wire carries of h3's crumb
 *  line (repo/branch is not on the snapshot: ledger 23; the age is the
 *  session's, ledger 18 a), in the drawing's spellings (ledger 46). */
export const crumbOf = (session: TendBoardSession, context: TendBoardStation | undefined, now: number = Date.now()): string =>
  [
    context?.title,
    shortMachine(session.machine),
    session.conversation?.model === undefined ? undefined : shortModel(session.conversation.model),
    session.createdAt === undefined ? undefined : ageOf(session.createdAt, now),
  ]
    .filter((part): part is string => part !== undefined && part.length > 0)
    .join(" · ")

export function SessionPane({
  session,
  context,
  contexts,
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
  readonly context: TendBoardStation | undefined
  /** Every context, for Move to…. */
  readonly contexts: readonly TendBoardStation[]
  /** The sheet is in a window of its own. */
  readonly detached: boolean
  /** A shell whose attachment failed (G8, ledger 247): the word 'lost'. */
  readonly lost?: boolean
  /** The sheet is open beside the chat. */
  readonly sheetOpen?: boolean
  /** A board's box stands for this session (page 4): the header chip. */
  readonly link?: { readonly board: string; readonly box: string; readonly title?: string; readonly onJump?: () => void }
  /** A child's parent (G22b): the jump-back chip in the crumb. */
  readonly parent?: { readonly name: string; readonly onJump: () => void }
  /** What the session is on: the shell's chips for its refs. */
  readonly refs?: readonly RefChip[]
  /** The phone's bar carries the pane's trail (G21). */
  readonly nav?: PaneNav
  readonly phone?: boolean
  /** The slide-over's handle sits in the header's left inset (T3). */
  readonly inset?: boolean
  /** Bumped by the R key: the name becomes a field. */
  readonly renameRequest: number
  /** The shell's `⋯ → Open board` for this session, asked from outside
   *  the pane — a row, a tab, ⌘K (DK-09). This surface answers it with its
   *  sheet, and consumes it by id so it is answered once; a view's own desk
   *  answers the same request with its board region instead. */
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
  /* The desktop's menu hangs inside menuRef; the phone's sheet is the
     kit's own rule (use-dismiss, UX-20). */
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
  /* 'N inside': the LIVE children the context's roster hangs under this
     session — the same rule the sidebar and the plates count by (ledger
     119 a / 280); a returned child has left the tree, and one whose seat is
     still being prepared is counted, because the pane already lists it. */
  const childCount = context === undefined ? 0 : insideOf(context, session.id).length
  const facts: SessionMenuFacts = {
    resting: !session.alive,
    hasSheet: Object.keys(session.conversation?.boards ?? {}).length > 0,
    detached,
    ...(phone === true ? { phone: true } : {}),
  }
  /** Picking a verb closes the menu it was picked from, then runs it. */
  const closing = (run: () => void) => () => {
    close()
    run()
  }
  const items: readonly MenuEntry[] =
    menu === "move"
      ? contexts
          .filter((candidate) => candidate.id !== context?.id)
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
          kill: closing(verbs.kill),
          revive: closing(verbs.revive),
          openInWindow: closing(verbs.openInWindow),
        })
  return (
    <>
      <SessionHeader
        name={name}
        subtitle={session.subtitle}
        /* The crumb's age moves with the shell's clock (ledger 210 #11). */
        meta={crumbOf(session, context, now)}
        state={state}
        word={stateWord(state)}
        inside={childCount}
        detached={detached}
        /* A shell has no board: no sheet toggle (page 5 G7). */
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
            {/* Move to… swaps the rows in place, so the menu remounts on the
                swap (key): the overlay contract takes focus on mount, and
                the first destination gets it — on the desktop and in the
                phone's sheet, whose header then says what the rows are. */}
            <Menu
              key={menu}
              title={menu === "move" ? { label: name, fact: "Move to…" } : { label: name }}
              items={
                menu === "move" && items.length === 0
                  ? [{ label: "No other context", disabled: true }]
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
