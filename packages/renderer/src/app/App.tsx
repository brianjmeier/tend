import { usePresentedStations } from "../stations/station-presentation"
import { outstandingStationConfiguration } from "./station-configuration"
import { ConnectionSignIn } from "./ConnectionSignIn"
import type { GoogleCloudAuthenticationPort } from "../platform/google-cloud-authentication"

import { cx, Toast } from "../../../kit/src/index"
import { TOAST_MS } from "../../../kit/src/overlays"
import { useTimers } from "../../../kit/src/clock"
import { AppWindow, Leaf } from "lucide-react"
import {
  useCallback,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react"

import { reducedMotionIsRequested } from "../../../kit/src/screen"
import { useResolvedAppearance, type NativeAppearancePort } from "../platform/appearance"
import {
  applyCardOrder,
  rememberedCardOrder,
  reorderedKeys,
} from "../shell/card-order"
import {
  pruneBoardPreferences,
  readBoardPreferences,
  rememberAppearance,
  setStationCardOrder,
  setStationCollapsed,
  setWorkspaceActiveStation,
  setWorkspaceTree,
  subscribeBoardPreferences,
} from "../boards/board-preferences"
import { useBoardZoom } from "../boards/use-board-zoom"
import {
  closeTab,
  firstTilePath,
  placeTab,
  treeTabs,
  type WorkspaceTree,
} from "../boards/workspace-layout"
import { Shell, type ShellHandle, type ShellProps } from "../shell/Shell"
import { pageTab, sessionDeskTab } from "../shell/tab-id"
import {
  columnWidthOf,
  isUnreachable,
  type ColumnWidth,
} from "../boards/board-sizing"
import type {
  TendBoardStation,
  TendBoardMachinePin,
  TendBoardSession,
  TendClientPort,
  TendReloadReceipt,
} from "../../../protocol/src/client"
import type { DirectorySuggestionsPort } from "../platform/directory-suggestions"
import { openExternalHref } from "../platform/external-links"
import { fileLinkHostOf } from "../platform/machine-file-links"
import type { MainWindowVisibilityPort } from "../platform/main-window-visibility"
import {
  detachedWindowPort,
  TAB_DRAG_SLOP_PX,
  type BoardRef,
  type DetachedSubject,
} from "../boards/own-window"
import { selectionBlockOf, sheetSelectionOf } from "../sheet/selection-block"
import { useOwnWindows } from "../shell/use-own-windows"
import { BoardWindows, type BoardWindowsPort } from "../boards/own-window-context"
import { detachedHeadStyle, shellKindOf } from "../shell/window-chrome"
import { DefaultStationView } from "../shell/DefaultStationView"
import { useNow } from "../shell/clock"
import { DeskStage } from "../boards/DeskStage"
import { RegionView, useRegionStart } from "../stations/RegionView"
import { SessionSurface } from "../sessions/SessionSurface"
import { useLeaving } from "../sessions/leaving"
import { Stage } from "../boards/Stage"
import {
  TendViewProvider,
  titleOf,
  type RegionStage,
  type SessionAffordances,
  type TendViewRuntime,
} from "../../../kit/src/index"
import "../../../kit/src/design-system.css"

export interface TendAppProps {
  readonly client: TendClientPort
  readonly mainWindowVisibility?: MainWindowVisibilityPort
  readonly nativeAppearance?: NativeAppearancePort
  readonly directorySuggestions?: DirectorySuggestionsPort
  readonly googleCloudAuthentication?: GoogleCloudAuthenticationPort
  readonly detached?: Extract<DetachedSubject, { readonly kind: "station" }>
  readonly shellInitial?: ShellProps["initial"]
}

const orderBoardStations = (
  stations: readonly TendBoardStation[],
  frozenIds: readonly string[] | null,
): readonly TendBoardStation[] =>
  applyCardOrder(
    stations,
    (station) => station.id,
    frozenIds === null ? undefined : frozenIds,
  )

const DRAG_THRESHOLD_PX = TAB_DRAG_SLOP_PX

const FLIGHT_EASING = "cubic-bezier(0.2, 0.7, 0.3, 1)"

const movedPastThreshold = (
  event: PointerEvent,
  origin: { readonly startX: number; readonly startY: number },
): boolean =>
  Math.hypot(event.clientX - origin.startX, event.clientY - origin.startY) >=
  DRAG_THRESHOLD_PX

const listenForDrag = (handlers: {
  readonly move: (event: PointerEvent) => void
  readonly finish: (event: PointerEvent) => void
  readonly cancel: (event: PointerEvent) => void
  readonly blur: () => void
}): (() => void) => {
  window.addEventListener("pointermove", handlers.move, { passive: false })
  window.addEventListener("pointerup", handlers.finish)
  window.addEventListener("pointercancel", handlers.cancel)
  window.addEventListener("blur", handlers.blur)
  return () => {
    window.removeEventListener("pointermove", handlers.move)
    window.removeEventListener("pointerup", handlers.finish)
    window.removeEventListener("pointercancel", handlers.cancel)
    window.removeEventListener("blur", handlers.blur)
  }
}

type ClickSuppression = { readonly state: "dragging" | "released" }

type DragCandidate = {
  readonly pointerId: number
  readonly sessionId: string
  readonly title: string
  readonly sourceStationId: string
  readonly startX: number
  readonly startY: number
  readonly width: number
  dragging: boolean
  measured: boolean
}

type DragVisual = {
  readonly sessionId: string
  readonly title: string
  readonly sourceStationId: string
  readonly x: number
  readonly y: number
  readonly width: number
}

const SESSION_GROUP_SELECTOR = ".session-grid, .card-stack__items"

const reloadTargetIsNoLongerPending = (
  station: TendBoardStation | undefined,
  target: TendReloadReceipt,
): boolean =>
  station === undefined ||
  station.pendingVersion?.fingerprint !== target.fingerprint

function StationRegion({
  station,
  addsSessions,
  wholeStation,
  revision,
  index,
  client,
  affordances,
  cardOrder,
  reloading,
  reloadTarget,
  onReloadPresented,
  stage,
  titleActionsHost,
  reloadStations,
  applyStationConfiguration,
}: {
  readonly station: TendBoardStation
  readonly addsSessions: boolean
  readonly wholeStation: TendBoardStation
  readonly revision: number
  readonly index: number
  readonly client: TendClientPort
  readonly affordances?: SessionAffordances
  readonly cardOrder?: readonly string[]
  readonly reloading: boolean
  readonly reloadTarget?: TendReloadReceipt
  readonly onReloadPresented: (stationId: string, fingerprint: string) => void
  readonly stage: RegionStage
  readonly titleActionsHost?: HTMLElement | null
  readonly reloadStations?: (stationIds: readonly string[]) => Promise<void>
  readonly applyStationConfiguration?: (targets: readonly { readonly stationId: string; readonly key: string }[]) => Promise<void>
}) {
  const now = useNow()
  const { dispatch, start } = useRegionStart(station, client)
  const runtime: TendViewRuntime = {
    station,
    titleId: `station-title-${index}`,
    titleActions: titleActionsHost ?? null,
    addsSessions,
    ...(affordances === undefined ? {} : { affordances }),
    ...(cardOrder === undefined ? {} : { cardOrder }),
    openExternal: openExternalHref,
    dispatch,
    ...(start === undefined ? {} : { start }),
    ...(stage.intakeRequest === undefined ? {} : { intakeRequest: stage.intakeRequest }),
    ...(stage.consumeIntake === undefined ? {} : { consumeIntake: stage.consumeIntake }),
    ...(reloadStations === undefined ? {} : { reloadStations }),
    ...(applyStationConfiguration === undefined ? {} : { applyStationConfiguration }),
    stage,
    now,
  }
  const failing = station.frame?.kind === "loop-failing"
  const lastSettled = useRef<string | undefined>(undefined)
  const missedPresentation = useRef({ count: 0, revision: -1 })
  const presentationSettled = useCallback(
    (fingerprint: string) => {
      lastSettled.current = fingerprint
      if (reloadTarget !== undefined && fingerprint === reloadTarget.fingerprint) {
        onReloadPresented(station.id, fingerprint)
      }
    },
    [station.id, onReloadPresented, reloadTarget],
  )
  useEffect(() => {
    if (reloadTarget === undefined) {
      lastSettled.current = undefined
      missedPresentation.current = { count: 0, revision: -1 }
      return
    }
    const settled = lastSettled.current
    const missed = missedPresentation.current
    if (settled === undefined || settled === reloadTarget.fingerprint || revision === missed.revision) return
    missedPresentation.current = { count: missed.count + 1, revision }
    if (missedPresentation.current.count >= 2) onReloadPresented(station.id, reloadTarget.fingerprint)
  }, [station.id, onReloadPresented, reloadTarget, revision])
  useEffect(() => {
    if (reloadTarget !== undefined && reloadTargetIsNoLongerPending(station, reloadTarget) && station.view === null) {
      onReloadPresented(station.id, reloadTarget.fingerprint)
    }
  }, [station.id, station.pendingVersion, station.view, onReloadPresented, reloadTarget])
  return (
    <section
      className="relative flex min-w-0 flex-1 flex-col"
      aria-labelledby={runtime.titleId}
      data-station-id={station.id}
    >
      <TendViewProvider runtime={runtime}>
        {
}
        <h2 id={runtime.titleId} className="sr-only">
          {station.title}
        </h2>
        <div
          className={cx("flex min-h-0 flex-1 flex-col", failing && "opacity-[0.55] grayscale")}
          data-region-interior=""
          data-failing={failing || undefined}
          inert={reloading}
          aria-busy={reloading || undefined}
          onClickCapture={(event) => {
            if (!reloading) return
            event.preventDefault()
            event.stopPropagation()
          }}
          onPointerDownCapture={(event) => {
            if (!reloading) return
            event.preventDefault()
            event.stopPropagation()
          }}
        >
          {
}
          {station.view === null ? (
            <DefaultStationView />
          ) : (
            <RegionView
              station={wholeStation}
              client={client}
              revision={revision}
              titleId={runtime.titleId}
              affordances={affordances}
              cardOrder={cardOrder}
              titleActions={runtime.titleActions ?? null}
              addsSessions={runtime.addsSessions ?? true}
              onPresentationSettled={reloadTarget === undefined ? undefined : presentationSettled}
              stage={stage}
              reloadStations={reloadStations}
              applyStationConfiguration={applyStationConfiguration}
            />
          )}
        </div>
      </TendViewProvider>
    </section>
  )
}

type ReloadBatch = {
  readonly targets: readonly {
    readonly stationId: string
    readonly expectedFingerprint: string
  }[]
  readonly settled?: (error?: unknown) => void
  readonly requestKey?: string
}

export function TendApp({
  client,
  mainWindowVisibility,
  nativeAppearance,
  directorySuggestions,
  googleCloudAuthentication,
  detached,
  shellInitial,
}: TendAppProps) {
  const timers = useTimers()
  const now = useNow()
  const state = useSyncExternalStore(
    client.subscribe,
    client.getState,
    client.getState,
  )
  const preferences = useSyncExternalStore(
    subscribeBoardPreferences,
    readBoardPreferences,
    readBoardPreferences,
  )
  const presentedStations = usePresentedStations(state.snapshot?.stations, client.fetchViewBundle)
  const { stations: shownStations, archiving } = useLeaving(presentedStations)
  const snapshot = useMemo(() => state.snapshot === undefined ? undefined : { ...state.snapshot, stations: shownStations }, [state.snapshot, shownStations])
  const presentedStationsRef = useRef(presentedStations)
  const presentationSubscribers = useRef(new Set<() => void>())
  presentedStationsRef.current = presentedStations
  useEffect(() => {
    for (const notify of presentationSubscribers.current) notify()
  }, [presentedStations])
  const availableSettings = state.settings
  const appearancePreference =
    availableSettings?.appearance ?? preferences.appearance ?? "dark"
  const appearance = useResolvedAppearance(appearancePreference)
  const liveStationIds = snapshot?.stations.map((station) => station.id)
  const liveSessionIds = snapshot?.stations.flatMap((station) =>
    station.sessions.map((session) => session.id),
  )
  const livePreferenceKey =
    liveStationIds === undefined
      ? undefined
      : `${liveStationIds.join("\u0000")}\u0001${liveSessionIds?.join("\u0000") ?? ""}`
  useEffect(() => {
    if (liveStationIds !== undefined) {
      pruneBoardPreferences(liveStationIds, liveSessionIds)
    }
  }, [livePreferenceKey])

  const [appVisible, setAppVisible] = useState(true)
  const [frozenStationOrder, setFrozenStationOrder] = useState<
    readonly string[] | null
  >(null)
  const [frozenCardOrder, setFrozenCardOrder] = useState<{
    readonly stationId: string
    readonly ids: readonly string[]
  } | null>(null)
  const [sessionFailures, setSessionFailures] = useState<
    Readonly<Record<string, string>>
  >({})
  const [releasingStationIds, setReleasingStationIds] = useState<
    ReadonlySet<string>
  >(new Set())
  const [releaseRefusals, setReleaseRefusals] = useState<
    Readonly<Record<string, string>>
  >({})
  const [openedStubIds, setOpenedStubIds] = useState<ReadonlySet<string>>(
    new Set(),
  )
  const changeStationCollapsed = (stationId: string, collapsed: boolean) => {
    setStationCollapsed(stationId, collapsed)
    setOpenedStubIds((current) => {
      if (current.has(stationId) === !collapsed) return current
      const next = new Set(current)
      if (collapsed) next.delete(stationId)
      else next.add(stationId)
      return next
    })
  }
  const boardElement = useRef<HTMLDivElement | null>(null)
  const shell = useRef<ShellHandle | null>(null)
  const dragCandidate = useRef<DragCandidate | null>(null)
  const sessionDragRegion = useRef<HTMLElement | null>(null)
  const sessionDragGroup = useRef<HTMLElement | null>(null)
  const sessionOrders = useRef<ReadonlyMap<string, readonly string[]>>(
    new Map(),
  )
  const suppressedSessionOpen = useRef(new Map<string, ClickSuppression>())
  const draggedSessionMoves = useRef(new Set<string>())
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null)
  const [dragTargetId, setDragTargetId] = useState<string | null>(null)
  useBoardZoom()
  const [reloadBatch, setReloadBatch] = useState<ReloadBatch | null>(null)
  const [reloadTargets, setReloadTargets] = useState<
    ReadonlyMap<string, TendReloadReceipt>
  >(() => new Map())
  const [reloadFailure, setReloadFailure] = useState<string | null>(null)
  useEffect(() => {
    if (reloadFailure === null) return
    const timer = timers.setTimeout(() => setReloadFailure(null), TOAST_MS)
    return () => timers.clearTimeout(timer)
  }, [reloadFailure, timers])
  const reloadRequesting = useRef(false)
  const configurationRequesting = useRef(false)
  const reloadCancels = useRef(new Set<() => void>())
  const reloadRetries = useRef(new Map<string, ReloadBatch["targets"]>())
  const reloadWaiters = useRef(
    new Map<
      string,
      { readonly receipt: TendReloadReceipt; readonly resolve: () => void }
    >(),
  )

  useEffect(() => {
    void client.start()
  }, [client])

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance
    rememberAppearance(appearance)
  }, [appearance])

  useEffect(() => {
    nativeAppearance?.apply(appearancePreference)
  }, [appearancePreference, nativeAppearance])

  useEffect(() => {
    if (mainWindowVisibility === undefined) return
    const subscription = mainWindowVisibility.subscribe(setAppVisible)
    void mainWindowVisibility.getVisible().then(setAppVisible)
    return () => {
      void subscription.then((unsubscribe) => unsubscribe())
    }
  }, [mainWindowVisibility])

  const rememberedOrders = new Map(
    (snapshot?.stations ?? []).map((station) => [
      station.id,
      rememberedCardOrder(
        station.sessions,
        preferences.cardOrders.get(station.id),
      ),
    ]),
  )
  const cardOrders =
    frozenCardOrder === null
      ? rememberedOrders
      : new Map(rememberedOrders).set(
          frozenCardOrder.stationId,
          frozenCardOrder.ids,
        )
  const rememberedOrdersKey = [...rememberedOrders]
    .map(([stationId, ids]) => `${stationId}\u0000${ids.join("\u0001")}`)
    .join("\u0002")
  useEffect(() => {
    for (const [stationId, ids] of rememberedOrders) {
      setStationCardOrder(stationId, ids)
    }
  }, [rememberedOrdersKey])
  const stationsInCardOrder = new Map(
    (snapshot?.stations ?? []).map((station) => {
      const sessions = applyCardOrder(
        station.sessions,
        (session) => session.id,
        cardOrders.get(station.id),
      )
      return [
        station.id,
        sessions === station.sessions ? station : { ...station, sessions },
      ]
    }),
  )
  sessionOrders.current = cardOrders
  const sessionsById = useMemo(
    () => new Map((snapshot?.stations ?? []).flatMap((station) => station.sessions.map((session) => [session.id, session] as const))),
    [snapshot],
  )
  const orderedStations =
    snapshot === undefined
      ? []
      : orderBoardStations(
          [...stationsInCardOrder.values()],
          frozenStationOrder,
        )

  const allStationIds = orderedStations.map((station) => station.id)
  const stationsById = new Map(
    orderedStations.map((station) => [station.id, station]),
  )
  const workspaceTabs =
    preferences.workspace?.tree === undefined ? [] : treeTabs(preferences.workspace.tree)
  const detachedWindows = detached === undefined ? preferences.detached ?? [] : []
  const detachedSessionIds = new Set(
    detachedWindows.flatMap((memory) =>
      memory.subject.kind === "boards" ? memory.subject.boards.flatMap((ref) => ("session" in ref.holder ? [ref.holder.session] : [])) : [],
    ),
  )
  const detachedTile = useMemo<WorkspaceTree | null>(
    () =>
      detached === undefined
        ? null
        : { kind: "tile", tabs: [pageTab(detached.stationId)], active: pageTab(detached.stationId) },
    [detached],
  )
  const machinePins = new Map(
    (snapshot?.machinePins ?? []).map((pin) => [pin.stationId, pin]),
  )
  const sshHostOf = (stationId: string): { readonly sshHost?: string } => {
    const host = fileLinkHostOf(machinePins.get(stationId))
    return host === undefined ? {} : { sshHost: host }
  }
  const reloadingStationIds = new Set(
    reloadBatch?.targets.map((target) => target.stationId) ?? [],
  )

  const completeReloadPresentation = useCallback(
    (stationId: string, fingerprint: string) => {
      const waiter = reloadWaiters.current.get(stationId)
      if (
        waiter === undefined ||
        waiter.receipt.fingerprint !== fingerprint
      ) {
        return
      }
      reloadWaiters.current.delete(stationId)
      setReloadTargets((current) => {
        if (!current.has(stationId)) return current
        const next = new Map(current)
        next.delete(stationId)
        return next
      })
      waiter.resolve()
    },
    [],
  )

  const waitForReloadPresentation = useCallback(
    (stationId: string, receipt: TendReloadReceipt) =>
      new Promise<void>((resolve) => {
        reloadWaiters.current.set(stationId, { receipt, resolve })
        setReloadTargets((current) => {
          const next = new Map(current)
          next.set(stationId, receipt)
          return next
        })
      }),
    [],
  )

  useEffect(
    () => () => {
      for (const waiter of reloadWaiters.current.values()) waiter.resolve()
      reloadWaiters.current.clear()
    },
    [],
  )

  useEffect(() => {
    if (snapshot === undefined) return
    const placedStationIds = new Set(workspaceTabs)
    for (const [stationId, target] of reloadTargets) {
      const station = snapshot.stations.find(
        (candidate) => candidate.id === stationId,
      )
      if (!reloadTargetIsNoLongerPending(station, target)) continue
      if (station === undefined) {
        completeReloadPresentation(stationId, target.fingerprint)
        continue
      }
      if (placedStationIds.has(stationId)) continue
      completeReloadPresentation(stationId, target.fingerprint)
    }
  }, [completeReloadPresentation, reloadTargets, snapshot, workspaceTabs])

  useEffect(() => {
    if (reloadBatch === null) return
    let current = true
    const publication = new AbortController()
    void Promise.all(
      reloadBatch.targets.map(async ({ stationId, expectedFingerprint }) => {
        try {
          const receipt = await client.reloadStation(
            stationId,
            expectedFingerprint,
            publication.signal,
          )
          if (current) {
            await waitForReloadPresentation(stationId, receipt)
          }
          return { stationId, expectedFingerprint, error: null as unknown }
        } catch (error) {
          return { stationId, expectedFingerprint, error }
        }
      }),
    ).then((results) => {
      if (!current) return
      const failures = results.filter((result) => result.error !== null)
      if (reloadBatch.requestKey !== undefined) {
        if (failures.length === 0) reloadRetries.current.delete(reloadBatch.requestKey)
        else reloadRetries.current.set(reloadBatch.requestKey, failures.map(({ stationId, expectedFingerprint }) => ({ stationId, expectedFingerprint })))
      }
      const error = failures[0]?.error ?? null
      setReloadFailure(
        error instanceof Error && error.message.length > 0
          ? error.message
          : typeof error === "string" && error.length > 0
            ? error
            : null,
      )
      reloadBatch.settled?.(error === null ? undefined : error)
      reloadRequesting.current = false
      setReloadBatch(null)
    })
    return () => {
      current = false
      publication.abort()
      reloadBatch.settled?.(new Error("The app closed before the station reload completed."))
    }
  }, [client, reloadBatch, waitForReloadPresentation])

  const requestReload = useCallback((stationIds: readonly string[]): Promise<void> => {
    if (stationIds.length === 0) return Promise.resolve()
    if (reloadRequesting.current) return Promise.reject(new Error("A station reload is already in progress."))
    reloadRequesting.current = true
    const requestKey = [...new Set(stationIds)].sort().join("\u0000")
    return new Promise<void>((resolve, reject) => {
      let done = false
      let unsubscribe: (() => void) | undefined
      let timeout: unknown
      const finish = (error?: unknown) => {
        if (done) return
        done = true
        unsubscribe?.()
        timers.clearTimeout(timeout)
        reloadCancels.current.delete(cancel)
        reloadRequesting.current = false
        if (error === undefined) resolve(); else reject(error)
      }
      const cancel = () => finish(new Error("The app closed before the station reload completed."))
      reloadCancels.current.add(cancel)
      const retry = reloadRetries.current.get(requestKey)
      if (retry !== undefined) {
        const current = client.getState()
        if (current.status !== "ready" || current.snapshot === undefined) return finish(new Error("Tend is disconnected."))
        const targets = retry.map((target) => {
          const station = current.snapshot?.stations.find((candidate) => candidate.id === target.stationId)
          return station?.pendingVersion === null || station === undefined ? target : { stationId: target.stationId, expectedFingerprint: station.pendingVersion.fingerprint }
        })
        setReloadBatch({ targets, settled: finish, requestKey })
        return
      }
      const collect = () => {
        const next = client.getState()
        if (next.status !== "ready" || next.snapshot === undefined) return finish(new Error("Tend is disconnected."))
        const targets = [...new Set(stationIds)].map((stationId) => {
          const station = next.snapshot?.stations.find((candidate) => candidate.id === stationId)
          if (station === undefined) return null
          if (station.frame?.kind === "reload-failing") return null
          return station.pendingVersion === null ? undefined : { stationId, expectedFingerprint: station.pendingVersion.fingerprint }
        })
        if (targets.some((target) => target === null)) return finish(new Error("A requested station is missing or failed to reload."))
        if (targets.some((target) => target === undefined)) return
        unsubscribe?.()
        timers.clearTimeout(timeout)
        setReloadFailure(null)
        const accepted = targets as ReloadBatch["targets"]
        reloadRetries.current.set(requestKey, accepted)
        setReloadBatch({ targets: accepted, settled: finish, requestKey })
      }
      timeout = timers.setTimeout(() => finish(new Error("Timed out waiting for stations to be ready to reload.")), 30_000)
      unsubscribe = client.subscribe(collect)
      collect()
    })
  }, [client, timers])

  const reloadStations = useCallback((stationIds: readonly string[]): Promise<void> => {
    if (configurationRequesting.current) {
      return Promise.reject(new Error("A station configuration is already being applied."))
    }
    return requestReload(stationIds)
  }, [requestReload])

  const applyStationConfiguration = useCallback((requested: readonly { readonly stationId: string; readonly key: string }[]): Promise<void> => {
    const targets = new Map<string, string>()
    for (const target of requested) {
      if (typeof target.stationId !== "string" || target.stationId.length === 0 || typeof target.key !== "string" || target.key.length === 0) {
        return Promise.reject(new Error("Each station configuration target needs a station id and a nonempty key."))
      }
      const previous = targets.get(target.stationId)
      if (previous !== undefined && previous !== target.key) {
        return Promise.reject(new Error(`Station ${target.stationId} was requested with conflicting configuration keys.`))
      }
      targets.set(target.stationId, target.key)
    }
    if (targets.size === 0) return Promise.resolve()
    if (configurationRequesting.current || reloadRequesting.current) {
      return Promise.reject(new Error("A station reload is already in progress."))
    }
    configurationRequesting.current = true
    return new Promise<void>((resolve, reject) => {
      let done = false
      let reloading = false
      let unsubscribeClient: (() => void) | undefined
      let timeout: unknown
      const finish = (error?: unknown) => {
        if (done) return
        done = true
        unsubscribeClient?.()
        presentationSubscribers.current.delete(advance)
        timers.clearTimeout(timeout)
        reloadCancels.current.delete(cancel)
        configurationRequesting.current = false
        if (error === undefined) resolve()
        else reject(error)
      }
      const cancel = () => finish(new Error("The app closed before the station configuration completed."))
      const advance = () => {
        if (done || reloading) return
        const current = client.getState()
        if (current.status !== "ready" || current.snapshot === undefined) {
          return finish(new Error("Tend is disconnected while applying station configuration."))
        }
        const outstanding = outstandingStationConfiguration(targets, presentedStationsRef.current)
        const outstandingIds = new Set(outstanding.map(({ stationId }) => stationId))
        for (const stationId of targets.keys()) {
          const station = current.snapshot.stations.find((candidate) => candidate.id === stationId)
          const isOutstanding = outstandingIds.has(stationId)
          if (station === undefined) {
            if (!isOutstanding) return finish(new Error(`Station ${stationId} is unavailable while applying configuration.`))
            continue
          }
          if (["duplicate-id", "reload-failing"].includes(station.frame?.kind ?? "")) {
            return finish(new Error(`Station ${stationId} failed to load its pending configuration.`))
          }
          if (["station-unavailable", "provisioning", "reconnecting"].includes(station.frame?.kind ?? "")) {
            if (!isOutstanding) return finish(new Error(`Station ${stationId} is unavailable while applying configuration.`))
          }
        }
        if (outstanding.length === 0) return finish()
        const pending: string[] = []
        for (const { stationId } of outstanding) {
          const station = current.snapshot.stations.find((candidate) => candidate.id === stationId)
          if (station === undefined || ["station-unavailable", "provisioning", "reconnecting"].includes(station.frame?.kind ?? "")) continue
          if (station.frame?.kind === "reload-failing" || station.frame?.kind === "duplicate-id") return finish(new Error(`Station ${stationId} failed to load its pending configuration.`))
          if (station.pendingVersion !== null) pending.push(stationId)
        }
        if (pending.length === 0) return
        reloading = true
        void requestReload(pending).then(
          () => {
            reloading = false
            advance()
          },
          (error) => finish(error),
        )
      }
      reloadCancels.current.add(cancel)
      timeout = timers.setTimeout(() => finish(new Error("Timed out waiting for the requested station configuration to become active.")), 30_000)
      presentationSubscribers.current.add(advance)
      unsubscribeClient = client.subscribe(advance)
      advance()
    })
  }, [client, requestReload, timers])

  useEffect(() => () => {
    for (const cancel of reloadCancels.current) cancel()
    reloadCancels.current.clear()
  }, [])

  const releaseStation = (stationId: string) => {
    setReleaseRefusals((current) => {
      if (!Object.hasOwn(current, stationId)) return current
      const { [stationId]: _, ...rest } = current
      return rest
    })
    setReleasingStationIds((current) => new Set(current).add(stationId))
    const settle = () =>
      setReleasingStationIds((current) => {
        const next = new Set(current)
        next.delete(stationId)
        return next
      })
    return client.releaseStation(stationId).then(settle, (error: unknown) => {
      settle()
      setReleaseRefusals((current) => ({
        ...current,
        [stationId]:
          error instanceof Error
            ? error.message
            : "The pin could not be released.",
      }))
      throw error
    })
  }

  const noteFailure = (sessionId: string, error: unknown) => {
    setSessionFailures((current) => ({
      ...current,
      [sessionId]:
        error instanceof Error ? error.message : "The verb could not complete.",
    }))
  }
  const clearFailure = (sessionId: string) => {
    setSessionFailures((current) => {
      if (!Object.hasOwn(current, sessionId)) return current
      const { [sessionId]: _, ...rest } = current
      return rest
    })
  }

  useEffect(() => () => {
    dragCandidate.current = null
    suppressedSessionOpen.current.clear()
  }, [])

  useEffect(() => {
    const clickReleases = new Set<unknown>()
    const releaseClick = (sessionId: string, suppression: ClickSuppression) => {
      const timer = timers.setTimeout(() => {
        clickReleases.delete(timer)
        if (suppressedSessionOpen.current.get(sessionId) === suppression) suppressedSessionOpen.current.delete(sessionId)
      }, 0)
      clickReleases.add(timer)
    }
    for (const [sessionId, suppression] of suppressedSessionOpen.current) {
      if (suppression.state === "released") releaseClick(sessionId, suppression)
    }
    const clearDrag = (removeClickSuppression = false) => {
      const candidate = dragCandidate.current
      dragCandidate.current = null
      if (candidate?.dragging === true) captureCardGlide()
      sessionDragRegion.current = null
      sessionDragGroup.current = null
      setFrozenCardOrder(null)
      setFrozenStationOrder(null)
      setDragTargetId(null)
      setDragVisual(null)
      if (removeClickSuppression && candidate?.dragging) {
        suppressedSessionOpen.current.delete(candidate.sessionId)
      }
    }
    const crossedCard = (event: PointerEvent, candidate: DragCandidate) => {
      const ids = sessionOrders.current.get(candidate.sourceStationId) ?? []
      const cards = groupCards()
      const draggedRect = cards
        .find((element) => element.dataset.sessionId === candidate.sessionId)
        ?.getBoundingClientRect()
      for (const element of cards) {
        const id = element.dataset.sessionId
        if (id === undefined || id === candidate.sessionId) continue
        const rect = element.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) continue
        candidate.measured = true
        if (event.clientY < rect.top || event.clientY >= rect.bottom) continue
        if (event.clientX < rect.left || event.clientX >= rect.right) continue
        const flight = standingGlides.current.get(element)
        if (flight !== undefined && flight.playState === "running") {
          return undefined
        }
        const draggedIndex = ids.indexOf(candidate.sessionId)
        const targetIndex = ids.indexOf(id)
        if (draggedIndex < 0 || targetIndex < 0) return undefined
        const sameRow =
          draggedRect !== undefined &&
          draggedRect.width > 0 &&
          Math.abs(draggedRect.top - rect.top) < rect.height / 2
        const position = sameRow ? event.clientX : event.clientY
        const midpoint = sameRow
          ? rect.left + rect.width / 2
          : rect.top + rect.height / 2
        const passed =
          targetIndex < draggedIndex ? position < midpoint : position > midpoint
        return passed ? id : undefined
      }
      return undefined
    }
    const rehearseCardDrag = (event: PointerEvent, candidate: DragCandidate) => {
      const region = sessionDragRegion.current
      if (region === null) return
      const bounds = region.getBoundingClientRect()
      const away =
        (bounds.width > 0 || bounds.height > 0) &&
        (event.clientX < bounds.left ||
          event.clientX >= bounds.right ||
          event.clientY < bounds.top ||
          event.clientY >= bounds.bottom)
      if (away) return
      const over = crossedCard(event, candidate)
      if (over === undefined) return
      const rehearsed = reorderedKeys(
        sessionOrders.current.get(candidate.sourceStationId) ?? [],
        candidate.sessionId,
        over,
      )
      if (rehearsed === null) return
      captureCardGlide()
      setFrozenCardOrder({
        stationId: candidate.sourceStationId,
        ids: rehearsed,
      })
    }
    const moveDrag = (event: PointerEvent) => {
      const candidate = dragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      if (!candidate.dragging) {
        if (!movedPastThreshold(event, candidate)) return
        candidate.dragging = true
        suppressedSessionOpen.current.set(candidate.sessionId, { state: "dragging" })
      }
      event.preventDefault()
      setDragVisual({
        sessionId: candidate.sessionId,
        title: candidate.title,
        sourceStationId: candidate.sourceStationId,
        x: event.clientX,
        y: event.clientY,
        width: candidate.width,
      })
      rehearseCardDrag(event, candidate)
    }
    const finishDrag = (event: PointerEvent) => {
      const candidate = dragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      const releaseElement =
        document.elementFromPoint?.(event.clientX, event.clientY) ??
        (event.target instanceof HTMLElement ? event.target : null)
      const destinationStationId = releaseElement
        ?.closest<HTMLElement>("[data-station-id]")
        ?.dataset.stationId
      const releaseSnapshot = client.getState().snapshot
      const sourceStation = releaseSnapshot?.stations.find(
        (station) => station.id === candidate.sourceStationId,
      )
      const sourceSession = sourceStation?.sessions.find(
        (session) => session.id === candidate.sessionId,
      )
      if (
        candidate.dragging &&
        sourceSession !== undefined &&
        destinationStationId === candidate.sourceStationId
      ) {
        const standing =
          sessionOrders.current.get(candidate.sourceStationId) ?? []
        const targetSessionId = releaseElement
          ?.closest<HTMLElement>("[data-session-id]")
          ?.dataset.sessionId
        const landed = candidate.measured
          ? standing
          : targetSessionId === undefined
            ? null
            : reorderedKeys(standing, candidate.sessionId, targetSessionId)
        if (landed !== null) {
          setStationCardOrder(candidate.sourceStationId, landed)
        }
      }
      const destination =
        candidate.dragging && sourceSession !== undefined
          ? releaseSnapshot?.stations.find(
              (station) =>
                station.id === destinationStationId &&
                station.id !== candidate.sourceStationId,
            ) ?? null
          : null
      clearDrag()
      if (candidate.dragging) {
        const suppression: ClickSuppression = { state: "released" }
        suppressedSessionOpen.current.set(candidate.sessionId, suppression)
        releaseClick(candidate.sessionId, suppression)
      }
      if (destination === null) return
      clearFailure(candidate.sessionId)
      draggedSessionMoves.current.add(candidate.sessionId)
      void client.sessions
        .move(candidate.sessionId, destination.id)
        .catch((error) => {
          draggedSessionMoves.current.delete(candidate.sessionId)
          noteFailure(candidate.sessionId, error)
        })
    }
    const cancelDrag = (event: PointerEvent) => {
      const candidate = dragCandidate.current
      if (candidate === null || event.pointerId !== candidate.pointerId) return
      clearDrag(true)
    }
    const stopDragging = listenForDrag({
      move: moveDrag,
      finish: finishDrag,
      cancel: cancelDrag,
      blur: () => clearDrag(true),
    })
    return () => {
      stopDragging()
      for (const timer of clickReleases) timers.clearTimeout(timer)
      clickReleases.clear()
    }
  }, [client, timers])

  const beginSessionDrag = (
    event: ReactPointerEvent<HTMLElement>,
    session: TendBoardSession,
    stationId: string,
  ) => {
    if (event.button !== 0 || dragCandidate.current !== null) return
    event.preventDefault()
    const bounds = event.currentTarget.getBoundingClientRect()
    dragCandidate.current = {
      pointerId: event.pointerId,
      sessionId: session.id,
      title: titleOf(session),
      sourceStationId: stationId,
      startX: event.clientX,
      startY: event.clientY,
      width: Math.min(560, Math.max(240, bounds.width)),
      dragging: false,
      measured: false,
    }
    sessionDragRegion.current = event.currentTarget.closest<HTMLElement>(
      "[data-station-id]",
    )
    sessionDragGroup.current =
      event.currentTarget.closest<HTMLElement>(SESSION_GROUP_SELECTOR) ??
      sessionDragRegion.current
    setFrozenCardOrder({
      stationId,
      ids: cardOrders.get(stationId) ?? [],
    })
    setFrozenStationOrder(orderedStations.map((station) => station.id))
  }

  const changeDragTarget = (pointerId: number, stationId: string | null) => {
    if (dragCandidate.current?.pointerId === pointerId) {
      setDragTargetId(stationId)
    }
  }

  const standingGlides = useRef(new WeakMap<HTMLElement, Animation>())
  const cardGlideCapture = useRef<Map<HTMLElement, DOMRect> | null>(null)
  const groupCards = (): HTMLElement[] => {
    const group = sessionDragGroup.current
    return group === null
      ? []
      : [...group.querySelectorAll<HTMLElement>("[data-session-id]")]
  }
  const captureCardGlide = () => {
    if (reducedMotionIsRequested()) return
    const rects = new Map<HTMLElement, DOMRect>()
    for (const element of groupCards()) {
      rects.set(element, element.getBoundingClientRect())
    }
    cardGlideCapture.current = rects
  }
  const glideInto = (element: HTMLElement, before: DOMRect) => {
    const rect = element.getBoundingClientRect()
    const dx = before.left - rect.left
    const dy = before.top - rect.top
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    standingGlides.current.get(element)?.cancel()
    standingGlides.current.set(
      element,
      element.animate(
        [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
        { duration: 220, easing: FLIGHT_EASING },
      ),
    )
  }

  useLayoutEffect(() => {
    const capturedCards = cardGlideCapture.current
    if (capturedCards === null) return
    cardGlideCapture.current = null
    for (const [element, before] of capturedCards) {
      if (typeof element.animate === "function") glideInto(element, before)
    }
  })

  const closeWorkspaceTab = (stationId: string) => {
    const tree = readBoardPreferences().workspace?.tree
    if (tree === undefined) return
    const next = closeTab(tree, pageTab(stationId))
    setWorkspaceTree(next)
    if (readBoardPreferences().workspace?.active === pageTab(stationId)) {
      setWorkspaceActiveStation(next === null ? null : treeTabs(next)[0] ?? null)
    }
  }
  const { detachStation, carryBoard, bringBack, monitorOf, inWindow } = useOwnWindows({
    active: detached === undefined,
    snapshot,
    allStationIds,
    openSession: (sessionId, how) => {
      const owner = snapshot?.stations.find((station) => station.sessions.some((session) => session.id === sessionId))
      if (owner !== undefined) shell.current?.openTab(sessionDeskTab(owner.id, sessionId), how)
    },
    tabsOf: () => {
      const tree = readBoardPreferences().workspace?.tree
      return tree === undefined ? null : treeTabs(tree)
    },
    closeTab: closeWorkspaceTab,
    returnTab: (stationId, held) => {
      const tree = readBoardPreferences().workspace?.tree
      const tab = pageTab(stationId)
      if (tree === undefined) {
        setWorkspaceTree({ kind: "tile", tabs: [tab], active: tab })
      } else if (!held) {
        const next = placeTab(tree, tab, firstTilePath(tree))
        if (next !== null) setWorkspaceTree(next)
      }
      setWorkspaceActiveStation(tab)
    },
  })
  const detachBoard = (ref: BoardRef, screen: { readonly x: number; readonly y: number }) => {
    void carryBoard(ref, screen)
  }
  const boardWindows: BoardWindowsPort | null =
    detachedWindowPort() === null ? null : { carryOut: detachBoard, windowOf: inWindow, bringBack }
  const affordancesFor = (station: TendBoardStation): SessionAffordances => ({
    takeOver: (session) => {
      if (suppressedSessionOpen.current.delete(session.id)) return
      clearFailure(session.id)
      shell.current?.openTab(sessionDeskTab(station.id, session.id))
    },
    revive: (session) => {
      clearFailure(session.id)
      void client.sessions
        .revive(session.id)
        .catch((error) => noteFailure(session.id, error))
    },
    move: (session, stationId) => {
      clearFailure(session.id)
      void client.sessions
        .move(session.id, stationId)
        .catch((error) => noteFailure(session.id, error))
    },
    archive: (session) => {
      clearFailure(session.id)
      const answer = client.sessions.archive(session.id)
      archiving([session.id], answer)
      void answer.catch((error) => noteFailure(session.id, error))
    },
    archiving,
    rename: (session, displayName) =>
      client.sessions.rename(session.id, { displayName }),
    messages: (session, afterRevision) =>
      client.sessions.messages(session.id, afterRevision),
    send: (session, body, delivery) => client.sessions.send(session.id, body, delivery),
    onPointerDown: (event, session) =>
      beginSessionDrag(event, session, station.id),
    isDragging: (session) =>
      dragVisual?.sessionId === session.id &&
      dragVisual.sourceStationId === station.id,
    failureFor: (session) => sessionFailures[session.id],
  })

  const renderWorkspaceStation = (
    stationId: string,
    titleActionsHost: HTMLElement | null,
    stage: RegionStage,
  ): ReactNode => {
    const wholeStation = stationsInCardOrder.get(stationId)
    if (wholeStation === undefined) return null
    const station = stationsById.get(stationId) ?? wholeStation
    const earned = columnWidthOf(wholeStation)
    const width =
      earned === "stub" && openedStubIds.has(station.id)
        ? "standard"
        : earned
    return (
      <StationRegion
        key={station.id}
        station={station}
        addsSessions
        wholeStation={wholeStation}
        revision={snapshot?.revision ?? 0}
        index={Math.max(
          0,
          orderedStations.findIndex((candidate) => candidate.id === station.id),
        )}
        client={client}
        affordances={affordancesFor(station)}
        cardOrder={cardOrders.get(station.id)}
        reloading={reloadingStationIds.has(station.id)}
        reloadTarget={reloadTargets.get(station.id)}
        onReloadPresented={completeReloadPresentation}
        stage={stage}
        titleActionsHost={titleActionsHost}
        reloadStations={reloadStations}
        applyStationConfiguration={applyStationConfiguration}
      />
    )
  }

  const runtimeFor = (station: TendBoardStation): TendViewRuntime => ({
    station,
    titleId: "stage-title",
    affordances: affordancesFor(station),
    openExternal: openExternalHref,
    dispatch: (action, input) => client.dispatchAction(station.id, action, input),
    reloadStations,
    applyStationConfiguration,
    now,
  })

  return (
    <div className="flex h-[var(--phone-layout-height,100vh)] min-h-[var(--phone-layout-min-height,0px)] overflow-hidden" data-app="">
      {detached === undefined ? null : (
        <div
          className="flex flex-none items-center gap-2 border-b border-line bg-paper-deep pr-1"
          style={detachedHeadStyle(shellKindOf(), preferences.zoom ?? 1, 10)}
          data-tauri-drag-region
        >
          <Leaf className="size-[27px] flex-none stroke-[1.7]" aria-hidden="true" />
          <span className="text-ui font-semibold text-ink" data-tauri-drag-region>
            {stationsById.get(detached.stationId)?.title ?? detached.stationId}
          </span>
          <span className="flex-1" />
          <button
            className="inline-flex cursor-pointer items-center gap-[6px] rounded-press border border-line bg-transparent px-3 py-1 font-mono text-fact text-accent"
            type="button"
            aria-label="Return to the board"
            title="Return to the board"
            onClick={() => void detachedWindowPort()?.closeThis()}
          >
            <AppWindow size={14} aria-hidden="true" />
            <span>Return</span>
          </button>
        </div>
      )}
      <div className="flex min-h-0 min-w-0 flex-1">
        <BoardWindows.Provider value={boardWindows}>
        <Shell
          ref={shell}
          rootRef={boardElement}
          client={client}
          state={state}
          stations={orderedStations}
          machinePins={machinePins}
          {...(directorySuggestions === undefined ? {} : { directorySuggestions })}
          reloading={reloadingStationIds}
          onReload={(stationIds) => {
            if (reloadRequesting.current || configurationRequesting.current || state.status !== "ready") return
            reloadRequesting.current = true
            setReloadFailure(null)
            setReloadBatch({
              targets: stationIds.flatMap((stationId) => {
                const station = snapshot?.stations.find((candidate) => candidate.id === stationId)
                return station?.pendingVersion == null
                  ? []
                  : [{ stationId, expectedFingerprint: station.pendingVersion.fingerprint }]
              }),
            })
          }}
          releasing={releasingStationIds}
          onRelease={releaseStation}
          archiving={archiving}
          renderPage={renderWorkspaceStation}
          renderDesk={(stationId, key, stage, active, furniture) => {
            const station = stationsInCardOrder.get(stationId)
            return station === undefined ? null : (
              <TendViewProvider runtime={runtimeFor(station)}>
                <DeskStage
                  key={`${stationId}:${key}`}
                  client={client}
                  station={station}
                  stations={snapshot?.stations ?? []}
                  machinePins={machinePins}
                  staged={key}
                  stage={stage}
                  active={active}
                  {...furniture}
                  {...(snapshot?.composer === undefined ? {} : { recents: snapshot.composer.recents })}
                />
              </TendViewProvider>
            )
          }}
          renderSession={(session, station, facts) => (
            <TendViewProvider runtime={runtimeFor(station)}>
              <Stage
                client={client}
                appearance={appearance}
                session={session}
                station={station}
                boards={facts.boards}
                sheet={facts.sheet}
                resolveSession={(id) =>
                  snapshot?.stations
                    .flatMap((candidate) => candidate.sessions)
                    .find((candidate) => candidate.id === id)
                }
                stations={snapshot?.stations ?? []}
                onOpenSession={facts.onOpenSession}
                onTerminalState={facts.onTerminalState}
                {...(detachedWindowPort() === null ? {} : { onCarryOutBoard: detachBoard })}
                visible={appVisible}
                renderChat={(chatClassName, drawer) => (
                  <SessionSurface
                    key={session.id}
                    client={client}
                    session={session}
                    station={station}
                    active={facts.active}
                    {...sshHostOf(station.id)}
                    sessions={sessionsById}
                    onOpenSession={facts.onOpenSession}
                    onDragSession={facts.onDragSession}
                    {...(facts.sheet.openSessionIds === undefined ? {} : { openSessionIds: facts.sheet.openSessionIds })}
                    {...(drawer === undefined ? {} : { drawer })}
                    attach={() => selectionBlockOf(sheetSelectionOf(session.conversation?.boards))}
                    {...(snapshot?.composer === undefined ? {} : { recents: snapshot.composer.recents })}
                    {...(chatClassName === undefined ? {} : { className: chatClassName })}
                  />
                )}
              />
            </TendViewProvider>
          )}
          {...(detached === undefined && detachedWindowPort() !== null ? { onDetachStation: detachStation } : {})}
          {...(detachedWindowPort() === null ? {} : { onCarryOutBoard: detachBoard })}
          detachedSessionIds={detachedSessionIds}
          onBringBack={(sessionId) => bringBack({ session: sessionId })}
          monitorOf={(sessionId) => monitorOf({ session: sessionId })}
          {...(detachedTile === null ? {} : { fixed: { tree: detachedTile } })}
          {...(shellInitial === undefined ? {} : { initial: shellInitial })}
        />
        </BoardWindows.Provider>
      </div>
      {reloadFailure === null ? null : <Toast key={reloadFailure} standsMs={TOAST_MS}>{reloadFailure}</Toast>}
      {state.status === "ready" && googleCloudAuthentication !== undefined && snapshot?.stations.some(station => station.frame?.kind === "reconnecting" && station.frame.reason === "auth-required") ? <ConnectionSignIn authentication={googleCloudAuthentication} /> : null}
      {dragVisual === null ? null : (
        <div
          className="pointer-events-none fixed z-[var(--z-drag)] flex min-h-16 max-w-[min(560px,calc(100vw-32px))] -rotate-[0.35deg] select-none items-center rounded-card border border-accent bg-surface px-[18px] py-3 font-mono text-touch text-ink shadow-pop"
          role="status"
          aria-label={`Moving ${dragVisual.title}`}
          style={{
            left: dragVisual.x + 14,
            top: dragVisual.y + 14,
            width: dragVisual.width,
          }}
        >
          {dragVisual.title}
        </div>
      )}
    </div>
  )
}
