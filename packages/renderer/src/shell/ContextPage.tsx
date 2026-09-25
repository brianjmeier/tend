import { usePresentationMenu } from "./presentation-menu"
/**
 * A context page as a tab (h5; gen_s2.py contexts head_row): the 50px
 * header — name · subtitle facts · the view's verbs and + (portalled from
 * RegionActions / RegionIntake) · ⋯ — over the context's view. The ⋯ is the
 * GENERIC menu (S2ContextsMenu): Default model (the composer's model menu
 * with ★ → contexts.configure) · Machine · Reload context when pending · History (the change log, WC-08) ·
 * Archive all resting (confirms with the count) · Reveal in Finder / Copy
 * path · Close tab; authored presentation adds its own actions. The page scrolls; plates stick (the view's).
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react"

import { cx, FOCUS_RING, IconButton, Menu, PageHeader, RequestList, type HeaderStateProps, type PaneNav } from "../../../kit/src/index"
import type { TendBoardStation, TendBoardMachinePin, TendBoardSession, TendClientPort, TendContextRequest, TendStationChange } from "../../../protocol/src/client"
import { requestCountWords, requestRowsFor, type RequestNames } from "./request-rows"
import { ContextHistoryMenu } from "./context-history-menu"
import { ModelMenu } from "../sessions/model-menu"
import { shortMachine } from "../sessions/names"
import { childrenIndexOf } from "../sessions/subagents"
import { modelsFromInfo, paletteOf, type ModelChoice } from "../sessions/use-chat"
import { closingVerbs, contextMenuItems, type ContextMenuVerbs } from "./menus"
import { sessionState } from "./sidebar-model"
import { focusIsDropped, useDismiss } from "./use-dismiss"

/** An authored subtitle, or generic session and machine facts. */
export const subtitleOf = (context: TendBoardStation, machine: string | undefined): string => {
  if (context.presentation?.subtitle !== undefined) return context.presentation.subtitle
  const related = childrenIndexOf(context.presentation, context.sessions)
  const known = new Set(context.sessions.map((session) => session.id))
  const children = context.sessions.filter((session) => {
    const child = related.get(session.id)
    return child !== undefined && child.parent !== session.id && known.has(child.parent)
  })
  const inside = children.filter((session) => related.get(session.id)?.live === true).length
  const childIds = new Set(children.map((session) => session.id))
  const top = context.sessions.filter((session) => !childIds.has(session.id))
  const live = top.filter((session) => sessionState(session) !== "resting").length
  return [machine, `${top.length} sessions`, inside === 0 ? undefined : `${inside} inside`, `${live} live`]
    .filter((part): part is string => part !== undefined)
    .join(" · ")
}

/** The sessions 'Archive all resting' takes (h5; ledger 134): top-level,
 *  not alive — a declared child (live or returned) is its parent's, never
 *  a resting row of the plate. */
export const restingSessionsOf = (context: TendBoardStation): readonly TendBoardSession[] => {
  const related = childrenIndexOf(context.presentation, context.sessions)
  const known = new Set(context.sessions.map((session) => session.id))
  return context.sessions.filter((session) => {
    const child = related.get(session.id)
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
  "program-missing": "Missing program",
  "reload-failing": "Build failed",
}

/** Names nobody gave: a party reads as its id. */
const UNNAMED: RequestNames = { context: () => undefined, session: () => undefined }

/** A frame in motion: its clock sweeps, it offers no Retry. */
export const frameBusy = (kind: string): boolean => kind === "provisioning" || kind === "reconnecting"

/** Where each context's page was left, so it comes back there — across a
 *  tab switch, a remount, and a redraw that empties the page for a beat
 *  (the box clamps to the top while the rows are away; ledger 322). */
const scrollLeftAt = new Map<string, number>()

const canHold = (box: HTMLElement, top: number): boolean => box.scrollHeight - box.clientHeight >= top

const usePageScrollMemory = (contextId: string) => {
  const box = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    const left = scrollLeftAt.get(contextId)
    if (element === null || left === undefined || element.scrollTop === left || !canHold(element, left)) return
    element.scrollTop = left
  })
  const onScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const element = event.currentTarget
      const isClamp = element.scrollHeight <= element.clientHeight
      if (!isClamp) scrollLeftAt.set(contextId, element.scrollTop)
    },
    [contextId],
  )
  return { box, onScroll }
}

export function ContextPage({
  context,
  pin,
  client,
  verbs,
  onRefuse,
  onRetry,
  renderBody,
  nav,
  phone,
  inset,
  now = Date.now,
  names = UNNAMED,
  onFix,
}: {
  readonly context: TendBoardStation
  readonly pin: TendBoardMachinePin | undefined
  /** The phone's bar carries the pane's trail (G21). */
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
  /** The daemon's hands the ⋯ speaks through: the model list (off a live
   *  session's agent), the context default, the context's actions. */
  readonly client: Pick<TendClientPort, "chat" | "configureContext" | "dispatchAction" | "stationHistory" | "listRequests" | "refuseRequest">
  readonly verbs: Omit<ContextMenuVerbs, "defaultModel" | "history">
  readonly onRefuse: (error: unknown) => void
  /** The frame slot's verb (Reload while a version waits, Retry otherwise). */
  readonly onRetry?: () => void
  /** Hand this station to an agent (ST-19): a failing frame lends the
   *  person the agent beside its Retry. The shell lends it for every
   *  station — one that never evaluated, or declares no settings, included. */
  readonly onFix?: () => void
  /** The body, handed the header's action slot for the view's + and verbs. */
  readonly renderBody: (host: HTMLElement | null) => ReactNode
  /** The clock a request row's age is read from. */
  readonly now?: () => number
  /** How a request's other party is named: the board's contexts and
   *  sessions, which this page does not hold. */
  readonly names?: RequestNames
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const scroll = usePageScrollMemory(context.id)
  const [menu, setMenu] = useState<"closed" | "open" | "model" | "history">("closed")
  const menuRef = useRef<HTMLDivElement | null>(null)
  const inside = useCallback(
    (target: EventTarget | null) => target instanceof Node && (menuRef.current?.contains(target) ?? false),
    [],
  )
  const close = useCallback(() => setMenu("closed"), [])
  useDismiss(menu !== "closed", inside, close)

  /* The model list comes off a live session's agent (the page has no agent
     of its own): refresh while the menu is open, from the first live session. */
  const [models, setModels] = useState<readonly ModelChoice[]>([])
  const liveSessionId = context.sessions.find((session) => session.alive && session.conversation !== undefined)?.id
  useEffect(() => {
    if (menu !== "model" || liveSessionId === undefined) {
      setModels([])
      return
    }
    let cancelled = false
    let pending = false
    let notified = false
    /* A live read asks the program for its latest catalog each time this
       menu opens; older ports can still use the captured description. */
    const refresh = () => {
      if (pending) return
      pending = true
      const read = client.chat.agentInfo === undefined
        ? client.chat.transcript(liveSessionId).then(answer => {
          const program = (answer as { program?: unknown } | null)?.program
          return typeof program === "object" && program !== null ? paletteOf(program as Parameters<typeof paletteOf>[0]).models : []
        })
        : client.chat.agentInfo(liveSessionId).then(modelsFromInfo)
      void read.then(
        (rows) => { if (!cancelled) { setModels(rows); notified = false } },
        (error: unknown) => {
          if (!cancelled && !notified) { notified = true; onRefuse(error) }
        },
      ).finally(() => { pending = false })
    }
    refresh()
    const timer = client.chat.agentInfo === undefined ? null : setInterval(refresh, 30_000)
    return () => {
      cancelled = true
      if (timer !== null) clearInterval(timer)
    }
  }, [menu, liveSessionId, client, onRefuse])

  /* The requests (SDK-08) are read as their list opens — bodies never ride
     the snapshot, only the count the header prints — and read again while
     it stays open whenever the station's counts or its recency move, so a
     request arriving, answered or forgotten reaches the rows too. The rows
     standing stay until the fresh read lands. A refusal reaches the shell's
     refuse hand and the list stays empty with its reason. */
  const [requestsOpen, setRequestsOpen] = useState(false)
  const [requests, setRequests] = useState<readonly TendContextRequest[] | null>(null)
  const requestsRef = useRef<HTMLDivElement | null>(null)
  const insideRequests = useCallback(
    (target: EventTarget | null) => target instanceof Node && (requestsRef.current?.contains(target) ?? false),
    [],
  )
  const closeRequests = useCallback(() => setRequestsOpen(false), [])
  useDismiss(requestsOpen, insideRequests, closeRequests)
  /* The overlays' focus contract (use-dismiss): the list leaving with focus
     inside it — Escape, a press outside — hands focus back to the count
     that opened it. The count itself, not whatever held focus as the list
     opened: a click in WebKit leaves a button unfocused. */
  const requestCountRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (!requestsOpen) return
    return () => {
      if (focusIsDropped()) requestCountRef.current?.focus()
    }
  }, [requestsOpen])
  useEffect(() => {
    setRequests(null)
  }, [requestsOpen, context.id])
  const requestsMoved = `${context.updatedRevision}:${context.requests?.waiting ?? 0}:${context.requests?.asked ?? 0}`
  useEffect(() => {
    if (!requestsOpen) return
    let cancelled = false
    void client.listRequests(context.id).then(
      (listed) => {
        if (!cancelled) setRequests(listed)
      },
      (error: unknown) => {
        if (cancelled) return
        setRequests([])
        onRefuse(error)
      },
    )
    return () => {
      cancelled = true
    }
  }, [requestsOpen, context.id, requestsMoved, client, onRefuse])
  const requestWords = requestCountWords(context.requests)
  /* Refuse by hand (Brian, 2026-09-24): the person's one-line reason goes
     to `requests.settle` as the person, and the rows are read again so the
     refused row stands as such before the snapshot's count catches up. The
     daemon's refusal of the refusal is the row's to show; a read that
     fails after a settle that landed reaches the shell's hand. */
  const refuseRequest = useCallback(
    async (id: string, refusal: string) => {
      await client.refuseRequest(context.id, id, refusal)
      try {
        setRequests(await client.listRequests(context.id))
      } catch (error) {
        onRefuse(error)
      }
    },
    [client, context.id, onRefuse],
  )

  /* The change log is read as the History opens (null until the daemon
     answers); a refusal reaches the shell's refuse hand and the list stays
     empty with its reason. */
  const [history, setHistory] = useState<readonly TendStationChange[] | null>(null)
  useEffect(() => {
    setHistory(null)
    if (menu !== "history") return
    let cancelled = false
    void client.stationHistory(context.id).then(
      (changes) => {
        if (!cancelled) setHistory(changes)
      },
      (error: unknown) => {
        if (cancelled) return
        setHistory([])
        onRefuse(error)
      },
    )
    return () => {
      cancelled = true
    }
  }, [menu, context.id, client, onRefuse])

  const subtitle = useMemo(() => subtitleOf(context, pin?.pinned), [context, pin?.pinned])
  const adrift = pin !== undefined && pin.declared !== null && pin.declared !== pin.pinned
  const resting = restingSessionsOf(context).length
  const authoredMenu = usePresentationMenu(context, client.dispatchAction, close, onRefuse)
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
      authored: authoredMenu,
    },
    {
      ...closingVerbs(verbs, close),
      /* The submenus keep the menu: the model rows, or the history, take its place. */
      defaultModel: () => setMenu("model"),
      history: () => setMenu("history"),

    },
  )
  const defaultKey = context.defaults?.model === undefined ? null : `${context.defaults.model.provider}/${context.defaults.model.modelId}`
  /* D-17 / TDA-01: the frame is the context's runtime state, so it stands
     in the header's state slot — the word and the machine, never the
     sentence (h1; the sentence is the word's detail) — with the verb that
     really runs: Reload while a version waits, Retry otherwise; nothing
     while the frame is in motion. Daemon loss is the shell's to say, once. */
  const frame = context.frame
  const frameState: HeaderStateProps | undefined =
    frame === null
      ? undefined
      : {
          state: frameBusy(frame.kind) ? "needs" : "broken",
          word: [FRAME_WORD[frame.kind] ?? frame.kind, pin === undefined ? undefined : shortMachine(pin.pinned)]
            .filter((part): part is string => part !== undefined && part.length > 0)
            .join(" · "),
          sentence: frame.detail,
          busy: frameBusy(frame.kind),
          actions: frameBusy(frame.kind)
            ? []
            : [
                ...(onFix !== undefined && frame.kind === "reload-failing" ? [{ label: "Fix with an agent", icon: "sparkles" as const, onPress: onFix }] : []),
                ...(onRetry === undefined ? [] : [{ label: context.pendingVersion === null ? "Retry" : "Reload", onPress: onRetry }]),
              ],
        }
  return (
    <>
      <PageHeader title={context.title} sub={subtitle} nav={nav} phone={phone} inset={inset} {...(frameState === undefined ? {} : { state: frameState })}>
        {phone ? null : (
          <span
            ref={setHost}
            data-look="worded"
            data-title-actions-for={context.id}
            className="inline-flex items-center gap-[10px] empty:hidden"
          />
        )}
        {requestWords.length === 0 ? null : (
          <span ref={requestsRef} className="relative inline-flex">
            <button
              ref={requestCountRef}
              type="button"
              data-request-count
              aria-expanded={requestsOpen}
              aria-label={requestWords}
              className={cx("cursor-pointer whitespace-nowrap rounded-row border-0 bg-transparent px-2 py-1 text-meta text-muted hover:bg-hover hover:text-ink", FOCUS_RING)}
              onClick={() => setRequestsOpen((open) => !open)}
            >
              {/* The phone's bar keeps room for the title: the count alone. */}
              {phone ? requestCountWords(context.requests, "short") : requestWords}
            </button>
            {requestsOpen ? (
              <div
                role="region"
                aria-label="Requests"
                className={cx(
                  "z-[3] overscroll-contain overflow-y-auto rounded-menu border border-line bg-surface p-1 shadow-pop",
                  /* On the phone the list spans the screen inside its 16px
                     gutters; on the desk it hangs under the count. */
                  phone ? "fixed inset-x-4 top-14 max-h-[70vh]" : "absolute right-0 top-9 max-h-[70vh] w-[560px] max-w-[calc(100vw-32px)]",
                )}
              >
                <RequestList
                  rows={requests === null ? [] : requestRowsFor(requests, context.id, names, now())}
                  emptyReason={requests === null ? "Reading the requests…" : "No request stands here."}
                  onRefuse={refuseRequest}
                />
              </div>
            ) : null}
          </span>
        )}
        <IconButton name="dots" label="Context menu" size={phone ? 20 : 15} box={phone ? 44 : 28} active={menu !== "closed"} onClick={() => setMenu((held) => (held === "closed" ? "open" : "closed"))} />
        {menu === "closed" ? null : (
          <div ref={menuRef} className="absolute right-2 top-11 z-[3]">
            {{
              open: <Menu items={items} width={236} title={{ icon: "git", label: context.title, ...(pin === undefined ? {} : { fact: shortMachine(pin.pinned) }) }} />,
              history: <ContextHistoryMenu changes={history} />,
              model: (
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
              ),
            }[menu]}
          </div>
        )}
      </PageHeader>
      {/* The phone's bar has no room for the view's verbs (the + and a
          Filter): they take a row of their own under it (page 3 M3 draws
          the Filter there — ledger). */}
      {phone ? (
        <span
          ref={setHost}
          data-look="worded"
          data-title-actions-for={context.id}
          className="flex flex-none items-center gap-2 px-4 pt-[10px] empty:hidden"
        />
      ) : null}
      <div ref={scroll.box} onScroll={scroll.onScroll} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        {renderBody(host)}
      </div>
    </>
  )
}
