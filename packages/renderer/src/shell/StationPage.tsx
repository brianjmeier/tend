import { usePresentationMenu } from "./presentation-menu"

import { useCallback, useId, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react"

import { cx, FOCUS_RING, HeaderState, IconButton, Menu, PageHeader, Press, RequestList, type HeaderStateAction, type HeaderStateProps, type IconName, type PaneNav } from "../../../kit/src/index"
import { frameTraitOf, type FrameRecoveryVerb } from "../../../protocol/src/wire-vocabulary"
import type { TendBoardStation, TendBoardMachinePin, TendBoardSession, TendClientPort, TendStationRequest, TendStationChange } from "../../../protocol/src/client"
import { requestRowsFor, stuckRequests, stuckRequestWords, type RequestNames } from "./request-rows"
import { useTimers } from "../../../kit/src/clock"
import { StationHistoryMenu } from "./station-history-menu"
import { modelValueOf } from "../../../tend/src/agent-model"
import { stationDefaultChange } from "../sessions/model-menu"
import { lastKnownModels, ModelPicker } from "../sessions/model-picker"
import { shortMachine } from "../sessions/names"
import { childrenIndexOf } from "../sessions/subagents"
import { listedSessions } from "../../../protocol/src/listed-sessions"
import { modelsFromInfo, paletteOf, type ModelChoice } from "../sessions/use-chat"
import { closingVerbs, contextMenuItems, type ContextMenuVerbs } from "./menus"
import { stationIcon, sessionState } from "./sidebar-model"
import { focusIsDropped, useDismiss } from "./use-dismiss"
import { useMachineRecovery, type MachineRecovery } from "./machine-recovery"
import { checksOffSentence, offSinceWords, turnOffLabel, turnOnLabel, useChecksSwitch } from "./checks-off"

export const subtitleOf = (station: TendBoardStation, machine: string | undefined): string => {
  if (station.presentation?.subtitle !== undefined) return station.presentation.subtitle
  const sessions = listedSessions(station.sessions)
  const related = childrenIndexOf(station.presentation, sessions)
  const known = new Set(sessions.map((session) => session.id))
  const children = sessions.filter((session) => {
    const child = related.get(session.id)
    return child !== undefined && child.parent !== session.id && known.has(child.parent)
  })
  const inside = children.filter((session) => related.get(session.id)?.live === true).length
  const childIds = new Set(children.map((session) => session.id))
  const top = sessions.filter((session) => !childIds.has(session.id))
  const live = top.filter((session) => sessionState(session) !== "resting").length
  return [machine, `${top.length} sessions`, inside === 0 ? undefined : `${inside} inside`, `${live} live`]
    .filter((part): part is string => part !== undefined)
    .join(" · ")
}

export const restingSessionsOf = (station: TendBoardStation): readonly TendBoardSession[] => {
  const sessions = listedSessions(station.sessions)
  const related = childrenIndexOf(station.presentation, sessions)
  const known = new Set(sessions.map((session) => session.id))
  return sessions.filter((session) => {
    const child = related.get(session.id)
    const isChild = child !== undefined && child.parent !== session.id && known.has(child.parent)
    return !session.alive && !isChild
  })
}

export const frameWordOf = (kind: string): string => frameTraitOf(kind)?.word ?? kind

const UNNAMED: RequestNames = { station: () => undefined, session: () => undefined }

export type FrameRecovery = {
  readonly label: string
  readonly word: string
  readonly icon: IconName
  readonly verb: FrameRecoveryVerb
}

const RECOVERY_PRESS: Readonly<Record<FrameRecoveryVerb, FrameRecovery>> = {
  reload: { label: "Reload station", word: "Retry", icon: "refresh", verb: "reload" },
  restart: { label: "Restart", word: "Retry", icon: "refresh", verb: "restart" },
  retry: { label: "Retry connection", word: "Retry", icon: "refresh", verb: "retry" },
  redial: { label: "Retry connection", word: "Retry", icon: "refresh", verb: "redial" },
  "sign-in": { label: "Sign in", word: "Sign in", icon: "key", verb: "sign-in" },
  configure: { label: "Configure", word: "Configure", icon: "settings", verb: "configure" },
  "send-home": { label: "Send them home", word: "Send home", icon: "home", verb: "send-home" },
}

const machineCanAnswer = (verb: FrameRecoveryVerb, machine: MachineRecovery): FrameRecoveryVerb | null => {
  if (verb === "sign-in" && machine.signIn === null) return machineCanAnswer("redial", machine)
  if (verb === "redial" && machine.retry === null) return null
  return verb
}

/** The press that answers a frame, as its trait names it; a kind this build
 *  does not know retries the connection. A machine that cannot sign in or
 *  redial here offers what it can, or nothing. */
export const frameRecovery = (kind: string, machine: MachineRecovery): FrameRecovery | null => {
  const named = frameTraitOf(kind)
  const verb = named === null ? "retry" : named.recovery
  const answered = verb === null ? null : machineCanAnswer(verb, machine)
  return answered === null ? null : RECOVERY_PRESS[answered]
}

export const frameBusy = (kind: string): boolean => frameTraitOf(kind)?.busy === true

const scrollLeftAt = new Map<string, number>()

const canHold = (box: HTMLElement, top: number): boolean => box.scrollHeight - box.clientHeight >= top

const usePageScrollMemory = (stationId: string) => {
  const box = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    const left = scrollLeftAt.get(stationId)
    if (element === null || left === undefined || element.scrollTop === left || !canHold(element, left)) return
    element.scrollTop = left
  })
  const onScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      const element = event.currentTarget
      const isClamp = element.scrollHeight <= element.clientHeight
      if (!isClamp) scrollLeftAt.set(stationId, element.scrollTop)
    },
    [stationId],
  )
  return { box, onScroll }
}

const OPENS_NOTHING = (_key: string): void => {}

export function StationPage({
  station,
  pin,
  client,
  verbs,
  onRefuse,
  onRetry,
  renderBody,
  nav,
  phone,
  inset,
  now,
  names = UNNAMED,
  offers,
  onOpen = OPENS_NOTHING,
}: {
  readonly station: TendBoardStation
  readonly pin: TendBoardMachinePin | undefined
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
  readonly client: Pick<TendClientPort, "chat" | "configureStationDefaults" | "dispatchAction" | "stationHistory" | "listRequests" | "refuseRequest" | "switchChecks">
  readonly verbs: Omit<ContextMenuVerbs, "defaultModel" | "history">
  readonly onRefuse: (error: unknown) => void
  readonly onRetry?: () => void
  readonly offers: readonly HeaderStateAction[]
  readonly renderBody: (host: HTMLElement | null) => ReactNode
  readonly now: number
  readonly names?: RequestNames
  readonly onOpen?: (key: string) => void
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  const scroll = usePageScrollMemory(station.id)
  const [menu, setMenu] = useState<"closed" | "open" | "model" | "history">("closed")
  const timers = useTimers()
  const menuRef = useRef<HTMLDivElement | null>(null)
  const inside = useCallback(
    (target: EventTarget | null) => target instanceof Node && (menuRef.current?.contains(target) ?? false),
    [],
  )
  const close = useCallback(() => setMenu("closed"), [])
  useDismiss(menu !== "closed", inside, close)

  const [models, setModels] = useState<readonly ModelChoice[]>([])
  const [modelsRefreshing, setModelsRefreshing] = useState(false)
  const liveSessionId = station.sessions.find((session) => session.alive && session.conversation !== undefined)?.id
  useEffect(() => {
    if (menu !== "model" || liveSessionId === undefined) {
      setModels([])
      setModelsRefreshing(false)
      return
    }
    const known = lastKnownModels(client.chat)
    setModels(known.get(station.id) ?? [])
    let cancelled = false
    let pending = false
    let notified = false
    const refresh = () => {
      if (pending) return
      pending = true
      setModelsRefreshing(true)
      const read = client.chat.agentInfo === undefined
        ? client.chat.transcript(liveSessionId).then(answer => {
          const program = (answer as { program?: unknown } | null)?.program
          return typeof program === "object" && program !== null ? paletteOf(program as Parameters<typeof paletteOf>[0]).models : []
        })
        : client.chat.agentInfo(liveSessionId).then(modelsFromInfo)
      void read.then(
        (rows) => {
          if (rows.length > 0) known.set(station.id, rows)
          if (!cancelled) { setModels(rows); notified = false }
        },
        (error: unknown) => {
          if (!cancelled && !notified) { notified = true; onRefuse(error) }
        },
      ).finally(() => {
        pending = false
        if (!cancelled) setModelsRefreshing(false)
      })
    }
    refresh()
    let timer: unknown
    const again = () => {
      timer = timers.setTimeout(() => { refresh(); again() }, 30_000)
    }
    if (client.chat.agentInfo !== undefined) again()
    return () => {
      cancelled = true
      timers.clearTimeout(timer)
    }
  }, [menu, liveSessionId, station.id, client, onRefuse, timers])

  const [requestsOpen, setRequestsOpen] = useState(false)
  const [requests, setRequests] = useState<readonly TendStationRequest[] | null>(null)
  const requestsRef = useRef<HTMLDivElement | null>(null)
  const insideRequests = useCallback(
    (target: EventTarget | null) => target instanceof Node && (requestsRef.current?.contains(target) ?? false),
    [],
  )
  const closeRequests = useCallback(() => setRequestsOpen(false), [])
  useDismiss(requestsOpen, insideRequests, closeRequests)
  const requestCountRef = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (!requestsOpen) return
    return () => {
      if (focusIsDropped()) requestCountRef.current?.focus()
    }
  }, [requestsOpen])
  useEffect(() => {
    setRequests(null)
  }, [station.id])
  const requestsStanding = (station.requests?.waiting ?? 0) + (station.requests?.asked ?? 0) > 0
  const requestsMoved = `${station.updatedRevision}:${station.requests?.waiting ?? 0}:${station.requests?.asked ?? 0}`
  useEffect(() => {
    if (!requestsStanding) {
      setRequests(null)
      return
    }
    let cancelled = false
    void client.listRequests(station.id).then(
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
  }, [requestsStanding, station.id, requestsMoved, client, onRefuse])
  const stuck = requests === null ? [] : stuckRequests(requests, now)
  const requestWords = stuckRequestWords(stuck, station.id, names)
  useEffect(() => {
    if (requestWords.length === 0) setRequestsOpen(false)
  }, [requestWords])
  const refuseRequest = useCallback(
    async (id: string, refusal: string) => {
      await client.refuseRequest(station.id, id, refusal)
      try {
        setRequests(await client.listRequests(station.id))
      } catch (error) {
        onRefuse(error)
      }
    },
    [client, station.id, onRefuse],
  )

  const [history, setHistory] = useState<readonly TendStationChange[] | null>(null)
  useEffect(() => {
    setHistory(null)
    if (menu !== "history") return
    let cancelled = false
    void client.stationHistory(station.id).then(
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
  }, [menu, station.id, client, onRefuse])

  const subtitle = useMemo(() => subtitleOf(station, pin?.pinned), [station, pin?.pinned])
  const adrift = pin !== undefined && pin.declared !== null && pin.declared !== pin.pinned
  const resting = restingSessionsOf(station).length
  const authoredMenu = usePresentationMenu(station, client.dispatchAction, close, onRefuse, onOpen)
  const items = contextMenuItems(
    {
      from: "page",
      ...(station.defaults?.model === undefined ? {} : { defaultModel: station.defaults.model.modelId }),
      ...(pin === undefined ? {} : { machine: pin.pinned }),
      ...(adrift
        ? { adrift: { declared: pin.declared!, liveSessions: station.sessions.filter((session) => session.alive).length } }
        : {}),
      reloadFailing: station.frame?.kind === "reload-failing",
      resting,
      authored: authoredMenu,
    },
    {
      ...closingVerbs(verbs, close),
      defaultModel: () => setMenu("model"),
      history: () => setMenu("history"),

    },
  )
  const defaultKey = station.defaults?.model === undefined ? null : modelValueOf(station.defaults.model)
  const setDefault = (choice: ModelChoice | null) => {
    close()
    void client.configureStationDefaults(station.id, stationDefaultChange(station.agent, choice)).catch(onRefuse)
  }
  const phoneTitleId = useId()
  const frame = station.frame
  const machineRecovery = useMachineRecovery()
  const recovery = frame === null ? null : frameRecovery(frame.kind, machineRecovery)
  const frameState: HeaderStateProps | undefined =
    frame === null
      ? undefined
      : {
          state: frameBusy(frame.kind) ? "needs" : "broken",
          word: [frameWordOf(frame.kind), pin === undefined ? undefined : shortMachine(pin.pinned)]
            .filter((part): part is string => part !== undefined && part.length > 0)
            .join(" · "),
          sentence: frame.detail,
          busy: frameBusy(frame.kind),
          actions: frameBusy(frame.kind)
            ? []
            : [
                ...(frameTraitOf(frame.kind)?.failure === "code" ? offers : []),
                ...(onRetry === undefined || recovery === null ? [] : [{ label: recovery.label, icon: recovery.icon, onPress: onRetry }]),
              ],
        }
  const checks = useChecksSwitch(client, onRefuse)
  const offSince = station.checker?.offSince ?? null
  const checksOffState: HeaderStateProps | undefined = offSince === null ? undefined : {
    state: "broken",
    word: offSinceWords(offSince),
    sentence: checksOffSentence({ stationId: station.id, title: station.title, machine: pin?.pinned, offSince }),
    actions: [{ label: turnOnLabel(station.title), icon: "check", busy: checks.busy.has(station.id), onPress: () => checks.flip(station.id, "on") }],
  }
  const headerState = frameState ?? checksOffState
  const checksOffPress = station.checker === undefined || offSince !== null ? null : (
    <Press kind="quiet" size={phone ? "touch" : "sm"} busy={checks.busy.has(station.id)} onClick={() => checks.flip(station.id, "off")}>
      {turnOffLabel(station.title)}
    </Press>
  )
  const requestControl = requestWords.length === 0 ? null : (
    <span ref={requestsRef} className={phone ? "contents" : "relative inline-flex"}>
      <button
        ref={requestCountRef}
        type="button"
        data-request-count
        aria-expanded={requestsOpen}
        aria-label={requestWords}
        className={cx("cursor-pointer whitespace-nowrap rounded-row border-0 bg-transparent px-2 py-1 text-meta text-muted hover:bg-hover hover:text-ink", FOCUS_RING)}
        onClick={() => setRequestsOpen((open) => !open)}
      >
        {requestWords}
      </button>
      {requestsOpen ? (
        <div
          role="region"
          aria-label="Requests"
          className={cx(
            "z-[3] overscroll-contain overflow-y-auto rounded-menu border border-line bg-surface p-1 shadow-pop",
            phone ? "absolute inset-x-4 top-full mt-2 max-h-[70vh]" : "absolute right-0 top-9 max-h-[70vh] w-[560px] max-w-[calc(100vw-32px)]",
          )}
        >
          <RequestList
            rows={requestRowsFor(stuck, station.id, names, now)}
            emptyReason="No request is stuck here."
            onRefuse={refuseRequest}
          />
        </div>
      ) : null}
    </span>
  )
  return (
    <>
      <PageHeader title={station.title} sub={subtitle} nav={nav} phone={phone} inset={inset} {...(phone ? { titleSlot: <span id={phoneTitleId} tabIndex={-1}>{station.title}</span> } : {})} {...(phone || headerState === undefined ? {} : { state: headerState })}>
        {phone ? null : (
          <span
            ref={setHost}
            data-look="worded"
            data-title-actions-for={station.id}
            className="inline-flex items-center gap-[10px] empty:hidden"
          />
        )}
        {phone ? null : requestControl}
        {checksOffPress}
        <IconButton name="dots" label="Context menu" size={phone ? 20 : 15} box={phone ? 44 : 28} active={menu !== "closed"} onClick={() => setMenu((held) => (held === "closed" ? "open" : "closed"))} />
        {menu === "closed" ? null : (
          <div ref={menuRef} className="absolute right-2 top-11 z-[3]">
            {{
              open: <Menu items={items} width={236} title={{ icon: stationIcon(station), label: station.title, ...(pin === undefined ? {} : { fact: shortMachine(pin.pinned) }) }} />,
              history: <StationHistoryMenu changes={history} />,
              model: (
                <ModelPicker
                  rows={models}
                  refreshing={modelsRefreshing}
                  label="Default model"
                  current={defaultKey}
                  defaultKey={defaultKey}
                  onChoose={setDefault}
                  onDefault={setDefault}
                />
              ),
            }[menu]}
          </div>
        )}
      </PageHeader>
      {phone && (headerState !== undefined || requestControl !== null) ? (
        <div role="group" aria-label="Station status and requests" className="relative flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2">
          {headerState === undefined ? null : <HeaderState {...headerState} phone homeId={phoneTitleId} className="max-w-full flex-wrap" />}
          {requestControl}
        </div>
      ) : null}
      {

}
      {phone ? (
        <span
          ref={setHost}
          data-look="worded"
          data-title-actions-for={station.id}
          className="flex flex-none items-center gap-2 px-4 pt-[10px] empty:hidden"
        />
      ) : null}
      <div ref={scroll.box} onScroll={scroll.onScroll} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        {renderBody(host)}
      </div>
    </>
  )
}
