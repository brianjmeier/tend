/**
 * A context page as a tab (h5; gen_s2.py contexts head_row): the 50px
 * header — name · subtitle facts · the view's verbs and + (portalled
 * from today's RegionAdd / RegionActions) · ⋯ — over today's context view
 * (RegionView), which slice 3 ports. The ⋯ is the generic menu (h5) with
 * Close tab in the last slot.
 */

import { useCallback, useRef, useState, type ReactNode } from "react"

import { Banner, IconButton, Menu } from "../kit"
import type { TendBoardContext, TendBoardMachinePin } from "../client"
import { closingVerbs, contextMenuItems, type ContextMenuVerbs } from "./menus"
import { prOpenCount, prsBoardOf, sessionState } from "./sidebar-model"
import { useDismiss } from "./use-dismiss"

/** 'N sessions · M inside · K live' — inside is not on the wire yet, so it
 *  prints only when known; Pull requests prints its own line (h5). */
export const subtitleOf = (context: TendBoardContext, machine: string | undefined): string => {
  const board = prsBoardOf(context.draw)
  if (board !== null) {
    /* h5: 'repo · N open · fixing on/off · reviewing on/off' — the repo is
       not on the board draw (ledger 20). */
    return [
      `${prOpenCount(context.draw)} open`,
      board.switches === undefined ? undefined : `fixing ${board.switches.fixing ? "on" : "off"}`,
      board.switches === undefined ? undefined : `reviewing ${board.switches.reviewing ? "on" : "off"}`,
    ]
      .filter((part): part is string => part !== undefined)
      .join(" · ")
  }
  const live = context.sessions.filter((session) => sessionState(session) !== "resting").length
  return [machine, `${context.sessions.length} sessions`, `${live} live`]
    .filter((part): part is string => part !== undefined)
    .join(" · ")
}

/** The frame's word (h8), the same the sidebar's frame row prints. */
export const FRAME_WORD: Readonly<Record<string, string>> = {
  provisioning: "provisioning",
  reconnecting: "reconnecting",
  "context-unavailable": "unreachable",
  "duplicate-id": "duplicate",
  "loop-failing": "failing",
  "reload-failing": "build failed",
}

export function ContextPage({
  context,
  pin,
  verbs,
  onRetry,
  renderBody,
}: {
  readonly context: TendBoardContext
  readonly pin: TendBoardMachinePin | undefined
  readonly verbs: ContextMenuVerbs
  /** The frame banner's Retry. */
  readonly onRetry?: () => void
  /** The body, handed the header's action slot for the view's + and verbs. */
  readonly renderBody: (host: HTMLElement | null) => ReactNode
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const inside = useCallback(
    (target: EventTarget | null) =>
      target instanceof Node && (menuRef.current?.contains(target) ?? false),
    [],
  )
  const close = useCallback(() => setMenuOpen(false), [])
  useDismiss(menuOpen, inside, close)
  const adrift = pin !== undefined && pin.declared !== null && pin.declared !== pin.pinned
  const resting = context.sessions.filter((session) => !session.alive).length
  const items = contextMenuItems(
    {
      from: "page",
      ...(context.defaults?.model === undefined ? {} : { defaultModel: context.defaults.model.modelId }),
      ...(pin === undefined ? {} : { machine: pin.pinned }),
      ...(adrift
        ? { adrift: { declared: pin.declared!, liveSessions: context.sessions.filter((session) => session.alive).length } }
        : {}),
      pending: context.pendingVersion !== null,
      resting,
      local: pin === undefined || pin.pinned === "local",
    },
    closingVerbs(verbs, close),
  )
  return (
    <>
      <div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3">
        <div className="min-w-0">
          <div className="truncate text-pane-title font-semibold text-ink">{context.title}</div>
          <div className="truncate text-meta text-muted">{subtitleOf(context, pin?.pinned)}</div>
        </div>
        <span className="flex-1" />
        <span
          ref={setHost}
          data-look="worded"
          data-title-actions-for={context.id}
          className="inline-flex items-center gap-2 empty:hidden"
        />
        <IconButton name="dots" label="Context menu" size={15} active={menuOpen} onClick={() => setMenuOpen((open) => !open)} />
        {menuOpen ? (
          <div ref={menuRef} className="absolute right-2 top-11 z-[3]">
            <Menu items={items} width={236} />
          </div>
        ) : null}
      </div>
      {/* h8: the frame is ONE banner row under the header, never a red
          heading (ledger 49); the view's own frame block yields to it. */}
      {context.frame === null ? null : (
        <Banner
          tone={context.frame.kind === "provisioning" || context.frame.kind === "reconnecting" ? "warn" : "lost"}
          {...(onRetry === undefined ? {} : { onRetry })}
        >
          {FRAME_WORD[context.frame.kind] ?? context.frame.kind} · {context.frame.detail}
        </Banner>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto [&_.context-region\\_\\_frame-block]:hidden">
        {renderBody(host)}
      </div>
    </>
  )
}
