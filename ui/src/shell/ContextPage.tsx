/**
 * A context page as a tab (h5; gen_s2.py contexts head_row): the 50px
 * header — name · subtitle facts · the view's verbs and + (portalled from
 * RegionActions / RegionIntake) · ⋯ — over the context's view. The ⋯ is the
 * GENERIC menu (S2ContextsMenu): Default model (the composer's model menu
 * with ★ → contexts.configure) · Machine · Reload context when pending ·
 * Archive all resting (confirms with the count) · Reveal in Finder / Copy
 * path · Close tab; Pull requests inserts Reviewing · Fixing · Post review ·
 * Refresh after Machine. The page scrolls; plates stick (the view's).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { Banner, IconButton, Menu } from "../kit"
import type { TendBoardContext, TendBoardMachinePin, TendBoardSession, TendClientPort } from "../client"
import { ModelMenu } from "../session/model-menu"
import { shortMachine } from "../session/names"
import { rosterChildrenOf } from "../session/subagents"
import { paletteOf, type ModelChoice } from "../session/use-chat"
import { closingVerbs, contextMenuItems, type ContextMenuVerbs } from "./menus"
import { prOpenCount, prsBoardOf, sessionState } from "./sidebar-model"
import { useDismiss } from "./use-dismiss"

/** 'N sessions · M inside · K live' (h5): sessions and live count top-level
 *  rows; inside = the roster's live children. Pull requests prints its own
 *  line: 'repo · N open · fixing on/off · reviewing on/off'. */
export const subtitleOf = (context: TendBoardContext, machine: string | undefined): string => {
  const board = prsBoardOf(context.draw)
  if (board !== null) {
    return [
      typeof board.repository === "string" ? board.repository : undefined,
      `${prOpenCount(context.draw)} open`,
      board.switches === undefined ? undefined : `fixing ${board.switches.fixing ? "on" : "off"}`,
      board.switches === undefined ? undefined : `reviewing ${board.switches.reviewing ? "on" : "off"}`,
    ]
      .filter((part): part is string => part !== undefined)
      .join(" · ")
  }
  const roster = rosterChildrenOf(context.draw)
  const known = new Set(context.sessions.map((session) => session.id))
  const children = context.sessions.filter((session) => {
    const child = roster.get(session.id)
    return child !== undefined && child.parent !== session.id && known.has(child.parent)
  })
  const inside = children.filter((session) => roster.get(session.id)?.live === true).length
  const childIds = new Set(children.map((session) => session.id))
  const top = context.sessions.filter((session) => !childIds.has(session.id))
  const live = top.filter((session) => sessionState(session) !== "resting").length
  return [machine, `${top.length} sessions`, inside === 0 ? undefined : `${inside} inside`, `${live} live`]
    .filter((part): part is string => part !== undefined)
    .join(" · ")
}

/** The sessions 'Archive all resting' takes (h5; ledger 134): top-level,
 *  not alive — a roster child (live or returned) is its parent's, never
 *  a resting row of the plate. */
export const restingSessionsOf = (context: TendBoardContext): readonly TendBoardSession[] => {
  const roster = rosterChildrenOf(context.draw)
  const known = new Set(context.sessions.map((session) => session.id))
  return context.sessions.filter((session) => {
    const child = roster.get(session.id)
    const isChild = child !== undefined && child.parent !== session.id && known.has(child.parent)
    return !session.alive && !isChild
  })
}

/** The frame's word (h8), the same the sidebar's frame row prints — in
 *  sentence case (Brian; the words themselves wait on ledger 32). */
export const FRAME_WORD: Readonly<Record<string, string>> = {
  provisioning: "Provisioning",
  reconnecting: "Reconnecting",
  "context-unavailable": "Unreachable",
  "duplicate-id": "Duplicate",
  "loop-failing": "Failing",
  "reload-failing": "Build failed",
}

/** A frame in motion: its clock sweeps, it offers no Retry. */
export const frameBusy = (kind: string): boolean => kind === "provisioning" || kind === "reconnecting"

/** What the prs board says its publication policy is, as the menu's word. */
const POST_REVIEW_WORD: Readonly<Record<string, string>> = {
  "agent-choice": "Agent decides",
  "auto-post": "Auto post",
  "approval-required": "Ask me",
}
/* The item cycles the three policies the prs context takes (h5). */
const POST_REVIEW_NEXT: Readonly<Record<string, string>> = {
  "agent-choice": "auto-post",
  "auto-post": "approval-required",
  "approval-required": "agent-choice",
}

export function ContextPage({
  context,
  pin,
  client,
  verbs,
  onRefuse,
  onRetry,
  renderBody,
}: {
  readonly context: TendBoardContext
  readonly pin: TendBoardMachinePin | undefined
  /** The daemon's hands the ⋯ speaks through: the model list (off a live
   *  session's agent), the context default, the context's actions. */
  readonly client: Pick<TendClientPort, "chat" | "configureContext" | "dispatchAction">
  readonly verbs: Omit<ContextMenuVerbs, "defaultModel" | "prs">
  readonly onRefuse: (error: unknown) => void
  /** The frame banner's Retry. */
  readonly onRetry?: () => void
  /** The body, handed the header's action slot for the view's + and verbs. */
  readonly renderBody: (host: HTMLElement | null) => ReactNode
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [menu, setMenu] = useState<"closed" | "open" | "model">("closed")
  const menuRef = useRef<HTMLDivElement | null>(null)
  const inside = useCallback(
    (target: EventTarget | null) => target instanceof Node && (menuRef.current?.contains(target) ?? false),
    [],
  )
  const close = useCallback(() => setMenu("closed"), [])
  useDismiss(menu !== "closed", inside, close)

  /* The model list comes off a live session's agent (the page has no agent
     of its own): asked once per menu opening, from the first live session. */
  const [models, setModels] = useState<readonly ModelChoice[]>([])
  const liveSessionId = context.sessions.find((session) => session.alive && session.conversation !== undefined)?.id
  useEffect(() => {
    if (menu !== "model" || liveSessionId === undefined) {
      setModels([])
      return
    }
    let cancelled = false
    void client.chat.agentInfo(liveSessionId).then(
      (info) => {
        if (!cancelled) setModels(paletteOf(info).models)
      },
      (error: unknown) => {
        if (!cancelled) onRefuse(error)
      },
    )
    return () => {
      cancelled = true
    }
  }, [menu, liveSessionId, client, onRefuse])

  const subtitle = useMemo(() => subtitleOf(context, pin?.pinned), [context, pin?.pinned])
  const adrift = pin !== undefined && pin.declared !== null && pin.declared !== pin.pinned
  const resting = restingSessionsOf(context).length
  const board = prsBoardOf(context.draw)
  const policy = typeof board?.reviewPublication === "string" ? board.reviewPublication : undefined
  const act = (action: string, input: object) => void client.dispatchAction(context.id, action, input).catch(onRefuse)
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
      ...(board?.switches === undefined
        ? {}
        : {
            prs: {
              reviewing: board.switches.reviewing,
              fixing: board.switches.fixing,
              postReview: policy === undefined ? "—" : (POST_REVIEW_WORD[policy] ?? policy),
            },
          }),
    },
    {
      ...closingVerbs(verbs, close),
      /* The submenu keeps the menu: the model rows take its place. */
      defaultModel: () => setMenu("model"),
      ...(board?.switches === undefined
        ? {}
        : {
            /* Reviewing / Fixing / Post review toggle IN PLACE and keep the
               menu open (Brian, notes 3; the drawn switch and choice rows
               wait on G20); Refresh closes it. */
            prs: {
              reviewing: () => act("reviewing", { on: !board.switches!.reviewing }),
              fixing: () => act("fixing", { on: !board.switches!.fixing }),
              postReview: () => act("review-publication", { policy: POST_REVIEW_NEXT[policy ?? "agent-choice"] ?? "agent-choice" }),
              refresh: () => {
                close()
                act("refresh", {})
              },
            },
          }),
    },
  )
  const defaultKey = context.defaults?.model === undefined ? null : `${context.defaults.model.provider}/${context.defaults.model.modelId}`
  return (
    <>
      <div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-tauri-drag-region="">
        <div className="min-w-0">
          <div className="truncate text-pane-title font-semibold text-ink">{context.title}</div>
          <div className="truncate text-meta text-muted">{subtitle}</div>
        </div>
        <span className="flex-1" data-tauri-drag-region="" />
        <span
          ref={setHost}
          data-look="worded"
          data-title-actions-for={context.id}
          className="inline-flex items-center gap-[10px] empty:hidden"
        />
        <IconButton name="dots" label="Context menu" size={15} active={menu !== "closed"} onClick={() => setMenu((held) => (held === "closed" ? "open" : "closed"))} />
        {menu === "closed" ? null : (
          <div ref={menuRef} className="absolute right-2 top-11 z-[3]">
            {menu === "open" ? (
              <Menu items={items} width={236} />
            ) : (
              <ModelMenu
                rows={models}
                current={null}
                defaultKey={defaultKey}
                onChoose={(choice) => {
                  close()
                  void client.configureContext(context.id, { model: { provider: choice.provider, modelId: choice.id } }).catch(onRefuse)
                }}
                onDefault={(choice) => {
                  close()
                  void client
                    .configureContext(context.id, { model: choice === null ? null : { provider: choice.provider, modelId: choice.id } })
                    .catch(onRefuse)
                }}
              />
            )}
          </div>
        )}
      </div>
      {/* h8: the frame is ONE banner row under the header, never a red
          heading (ledger 49); the view's own frame block yields to it. */}
      {context.frame === null ? null : (
        <Banner
          tone={frameBusy(context.frame.kind) ? "warn" : "lost"}
          busy={frameBusy(context.frame.kind)}
          {...(onRetry === undefined ? {} : { onRetry })}
        >
          {/* The word and the machine, never the sentence (h1; the words are
              ledger 32's pending ruling). */}
          {[FRAME_WORD[context.frame.kind] ?? context.frame.kind, pin === undefined ? undefined : shortMachine(pin.pinned)]
            .filter((part): part is string => part !== undefined && part.length > 0)
            .join(" · ")}
        </Banner>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto [&_.context-region\\_\\_frame-block]:hidden">
        {renderBody(host)}
      </div>
    </>
  )
}
