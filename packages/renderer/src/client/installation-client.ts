import { cloneGarden, cloneHomeGarden, gardenIsKnown, sameGardens, sameHomeGarden } from "../../../protocol/src/garden-tree"
import { decodeDeleteArchivedReceipt, unreachableReceipt } from "../../../protocol/src/archive-delete-wire"
import { collectInstallationArchiveClaims, createInstallationArchiveCache, createInstallationView, INSTALLATION_READS_WHILE_UPDATING, installationProcedureTarget, installationSessionOwner, mergeInstallationHostListings, mergeInstallationDeleteArchivedAnswers, type InstallationArchiveOwner, type InstallationOwner, type InstallationProcedureTarget } from "../../../protocol/src/installation-view"
import { isRecord } from "../../../protocol/src/wire-vocabulary"
import { duplicateSessionMessage, duplicateStationMessage, type WireMachineUpdate, type WireSnapshot } from "../../../protocol/src/board-snapshot"
import { machineUpdatingRefusal, TransientFailure, type ConnectionState } from "../../../protocol/src/connection-state"
import { STATION_VIEW_ROUTE_PATTERN } from "../../../protocol/src/station-view-surface"
import { standingOfUpdate, type MachineSettling, type RemoteSnapshotMachine, type RemoteSnapshotStream } from "../../../protocol/src/snapshot-merge"
import type { TendBoardSnapshot, TendClientPort, TendClientState, TendSettings } from "../../../protocol/src/client"
import { DEVICE_UNPAIRED_CODE, SESSION_PROOF_OUTDATED_CODE, type PageTendClient } from "./page-client"
import { wireVerbs, type ProcedureCall } from "./shared-verbs"
import type { RideOut } from "../../../protocol/src/ride-out"

export type InstallationMachineClient = {
  readonly machineId: string
  readonly label?: string
  readonly client: PageTendClient
}

export type InstallationTendClient = TendClientPort & {
  readonly replaceMachines: (machines: readonly InstallationMachineClient[]) => Promise<void>
  readonly heartbeat: () => Promise<void>
  readonly stop: () => Promise<void>
  readonly isStopped: () => boolean
}

type Source = InstallationMachineClient & {
  readonly machine: RemoteSnapshotMachine
  readonly unsubscribe: () => void
  snapshot?: TendBoardSnapshot
  generation?: number
  stream?: RemoteSnapshotStream
  readyGeneration?: number
  available?: boolean
  callbacks: AbortController
}

const OWN_MACHINE = "local"

/** One installation view, with independent authenticated transports. Each
 * source speaks only for the snapshot served by its own daemon gateway. */
type ArchiveRead = { readonly sessions: readonly unknown[]; readonly unreachable: readonly unknown[]; readonly revision?: string }

const archiveAskOf = (known: ArchiveRead | undefined): object =>
  known?.revision === undefined ? {} : { revision: known.revision }

const archiveReadOf = (answer: unknown, known: ArchiveRead | undefined): ArchiveRead => {
  if (isRecord(answer) && answer.unchanged === true && known?.revision !== undefined && answer.revision === known.revision) return known
  if (!isRecord(answer) || !Array.isArray(answer.sessions)) throw new Error("The daemon answered a malformed archived-sessions list.")
  return {
    sessions: answer.sessions,
    unreachable: Array.isArray(answer.unreachable) ? answer.unreachable : [],
    ...(typeof answer.revision === "string" ? { revision: answer.revision } : {}),
  }
}

const gardenNamedBy = (name: string, input: object): string | undefined => {
  const body: Record<string, unknown> = isRecord(input) ? input : {}
  if (name === "sessions.spawn" && typeof body.garden === "string") return body.garden
  if (name === "sessions.transplant" && typeof body.gardenId === "string") return body.gardenId
  return undefined
}

export const createInstallationTendClient = (options: {
  readonly machines: () => Promise<readonly InstallationMachineClient[]>
  readonly rideOut: RideOut
  readonly isolatedViews: Omit<NonNullable<TendClientPort["isolatedViews"]>, "fetchBundle" | "sharesMachine" | "runsIsolated"> | null
  readonly onReady?: (machineId: string, client: InstallationTendClient, signal: AbortSignal) => Promise<void>
  readonly onHeartbeat?: (machineId: string, client: InstallationTendClient, signal: AbortSignal) => Promise<void>
}): InstallationTendClient => {
  let local: WireSnapshot = { revision: 0, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [], stations: [] }
  const localListeners = new Set<(snapshot: WireSnapshot) => void>()
  const view = createInstallationView({ local: { current: () => local, subscribe: listener => { localListeners.add(listener); return () => localListeners.delete(listener) } } })
  const sources = new Map<string, Source>()
  const archives = createInstallationArchiveCache(() => {})
  const listeners = new Set<() => void>()
  const tasks = new Set<Promise<unknown>>()
  let stopped = false
  const lifetime = new AbortController()
  let archiveEpoch = 0
  let archiveChecked = -1
  let archiveRefresh: Promise<Awaited<ReturnType<typeof collectArchives>>> | undefined
  let archiveAnswer: Awaited<ReturnType<typeof collectArchives>> | undefined
  let prefetchQueued = false
  let homeUpdates: ReadonlyMap<string, WireMachineUpdate> = new Map()
  let homeOutOfReach: TendBoardSnapshot["machinesOutOfReach"]
  const standingOf = (source: Source): "ready" | "reconnecting" | ConnectionState | MachineSettling => {
    const update = homeUpdates.get(source.machineId)
    if (update !== undefined) return standingOfUpdate(update)
    return source.client.getState().status === "ready" && source.client.connected() ? "ready" : "reconnecting"
  }
  const stand = (source: Source): void => {
    const update = homeUpdates.get(source.machineId)
    if (update !== undefined) view.machine(source.machineId, update.label)
    source.machine.setState(standingOf(source))
  }
  const refuseWhileUpdating = (owner: InstallationOwner, name: string): void => {
    if (owner.kind !== "machine" || INSTALLATION_READS_WHILE_UPDATING.has(name)) return
    const update = homeUpdates.get(owner.machineId)
    if (update?.phase === "updating") throw new TransientFailure(machineUpdatingRefusal(update.label, update.to))
  }
  const prefetchArchives = (): void => {
    if (stopped || prefetchQueued) return
    prefetchQueued = true
    queueMicrotask(() => { prefetchQueued = false; if (!stopped) void ensureArchives().catch(() => {}) })
  }
  let starting: Promise<void> | undefined
  let settings: TendSettings = { appearance: "system", stationsDirectory: "~/.config/tend/stations" }
  let state: TendClientState = { status: "connecting", settings }
  const track = <Value,>(task: Promise<Value>): Promise<Value> => {
    tasks.add(task)
    void task.then(() => tasks.delete(task), () => tasks.delete(task))
    return task
  }
  const publish = (): void => {
    if (stopped) return
    const home = sources.get(OWN_MACHINE)?.client.getState()
    settings = home?.settings ?? settings
    if (home?.status === "unavailable" && [DEVICE_UNPAIRED_CODE, SESSION_PROOF_OUTDATED_CODE, "daemon-build-skew"].includes(home.issue.code)) {
      state = { ...home, settings }
      for (const listener of listeners) listener()
      void client.stop()
      return
    }
    const ready = [...sources.values()].some(source => source.client.getState().status === "ready" && source.client.connected())
    const merged = view.current()
    const snapshot = homeOutOfReach === undefined ? merged : { ...merged, machinesOutOfReach: homeOutOfReach }
    state = ready ? { status: "ready", snapshot, settings }
      : sources.size === 0 || [...sources.values()].some(source => source.client.getState().status === "connecting")
        ? { status: "connecting", settings, ...(snapshot.stations.length === 0 ? {} : { snapshot }) }
        : { status: "unavailable", settings, snapshot, issue: { code: "daemon-unavailable", message: "Tend could not be reached. Reconnecting…" } }
    for (const listener of listeners) listener()
  }
  const observe = (source: Source): void => {
    if (stopped || sources.get(source.machineId) !== source) return
    const next = source.client.getState()
    const available = next.status === "ready" && source.client.connected()
    const homeChanged = source.machineId === OWN_MACHINE && (source.available !== available || (next.snapshot !== undefined && next.snapshot !== source.snapshot))
    if (source.available !== available) {
      archiveEpoch += 1
      source.available = available
      if (!available) source.callbacks.abort()
      else if (source.callbacks.signal.aborted) source.callbacks = new AbortController()
    }
    if (next.snapshot !== undefined && next.snapshot !== source.snapshot) {
      archiveEpoch += 1
      const generation = source.client.streamGeneration()
      if (generation !== source.generation) {
        source.callbacks.abort()
        source.callbacks = new AbortController()
        source.generation = generation
        source.stream = source.machine.beginStream(source.machineId, String(generation))
      }
      source.snapshot = next.snapshot
      // Page stream decoding and the daemon share this plain wire shape.
      source.stream!.publish(next.snapshot as WireSnapshot)
      const gardens = (next.snapshot.gardens ?? []).map(cloneGarden)
      const homeGarden = cloneHomeGarden(next.snapshot.homeGarden ?? local.homeGarden)
      if (source.machineId === OWN_MACHINE && (next.snapshot.composer !== undefined || !sameGardens(gardens, local.gardens) || !sameHomeGarden(homeGarden, local.homeGarden))) {
        const recents = next.snapshot.composer?.recents ?? local.composer?.recents
        local = { revision: local.revision + 1, homeGarden, gardens, stations: [], ...(recents === undefined ? {} : { composer: { recents: recents.map(model => ({ ...model })) } }) }
        for (const listener of localListeners) listener(local)
      }
    }
    if (homeChanged) {
      const said = available ? source.snapshot?.machineUpdates ?? [] : []
      homeUpdates = new Map(said.filter(update => update.machineId !== OWN_MACHINE).map(update => [update.machineId, update]))
      homeOutOfReach = available ? source.snapshot?.machinesOutOfReach : undefined
      for (const peer of sources.values()) if (peer !== source) stand(peer)
    }
    stand(source)
    publish()
    prefetchArchives()
    if (next.status === "ready" && source.readyGeneration !== source.generation) {
      source.readyGeneration = source.generation
      if (options.onReady !== undefined) void track(options.onReady(source.machineId, client, source.callbacks.signal)).catch(() => {})
    }
  }
  const replaceMachines = async (machines: readonly InstallationMachineClient[]): Promise<void> => {
    if (new Set(machines.map(machine => machine.machineId)).size !== machines.length) throw new Error("The installation repeats a machine owner.")
    if (stopped) { await Promise.allSettled(machines.map(machine => machine.client.stop())); return }
    const next = new Map(machines.map(machine => [machine.machineId, machine]))
    const retired: Promise<void>[] = []
    for (const [id, source] of sources) {
      if (next.get(id)?.client === source.client) continue
      sources.delete(id)
      source.callbacks.abort()
      source.unsubscribe()
      view.forgetMachine(id)
      archivedOwners = archives.forgetMachine(id).owners
      retired.push(source.client.stop())
    }
    const added: Source[] = []
    for (const incoming of machines) {
      if (sources.has(incoming.machineId)) continue
      let source: Source
      source = { ...incoming, callbacks: new AbortController(), machine: view.machine(incoming.machineId, incoming.label ?? incoming.machineId, { ownsSnapshot: true }), unsubscribe: incoming.client.subscribe(() => observe(source)) }
      sources.set(incoming.machineId, source)
      added.push(source)
    }
    for (const source of added) observe(source)
    archiveEpoch += 1
    prefetchArchives()
    publish()
    await Promise.allSettled([...retired, ...added.map(source => source.client.start())])
  }
  const requireMachine = (machineId: string): Source => {
    if (stopped) throw new Error("This Tend connection is closed.")
    const source = sources.get(machineId)
    if (source === undefined || source.client.getState().status !== "ready" || !source.client.connected()) throw new TransientFailure(`The machine "${machineId}" is unavailable.`)
    return source
  }
  const resolveOwner = (owner: InstallationOwner, kind: "station" | "session", id: string): Source => {
    if (owner.kind === "ambiguous") throw new Error(kind === "station" ? duplicateStationMessage(id) : duplicateSessionMessage(id))
    if (owner.kind === "unknown") throw new Error(`The ${kind} "${id}" has no known owner.`)
    return requireMachine(owner.machineId)
  }
  const stationSource = (id: string): Source => resolveOwner(view.stationOwner(id), "station", id)
  const sessionSource = (id: string): Source => resolveOwner(installationSessionOwner(view.sessionOwner(id), archivedOwners.get(id)), "session", id)
  let archivedOwners: ReadonlyMap<string, readonly InstallationArchiveOwner[]> = new Map()
  const archiveReads = new Map<string, ArchiveRead>()
  const ownFirst = (source: Source): number => source.machineId === OWN_MACHINE ? 0 : 1
  const acrossMachines = async (name: string, input: object | ((machineId: string) => object), signal?: AbortSignal) =>
    Promise.all([...sources.values()].sort((left, right) => ownFirst(left) - ownFirst(right) || left.machineId.localeCompare(right.machineId)).map(async source => {
      try { return { machineId: source.machineId, answer: await requireMachine(source.machineId).client.rpc(name, typeof input === "function" ? input(source.machineId) : input, signal === undefined ? source.callbacks.signal : AbortSignal.any([signal, source.callbacks.signal])) } }
      catch (error) { signal?.throwIfAborted(); return { machineId: source.machineId, failure: error instanceof Error ? error.message : String(error) } }
    }))
  const collectArchives = async (signal?: AbortSignal) => {
    const epoch = archiveEpoch
    const request = archives.beginRefresh()
    const asked = await acrossMachines("sessions.archived", machineId => archiveAskOf(archiveReads.get(machineId)), signal)
    const answers = asked.map(answer => answer.failure !== undefined ? answer : { ...answer, answer: archiveReadOf(answer.answer, archiveReads.get(answer.machineId)) })
    for (const answer of answers) if (answer.failure === undefined) archiveReads.set(answer.machineId, answer.answer)
    const lists: { machineId: string; sessions?: readonly unknown[] }[] = answers.map(answer =>
      answer.failure !== undefined ? { machineId: answer.machineId } : { machineId: answer.machineId, sessions: answer.answer.sessions })
    const revisions = answers.flatMap(answer => answer.failure === undefined && answer.answer.revision !== undefined ? [`${answer.machineId}=${answer.answer.revision}`] : [])
    const claims = !stopped && epoch === archiveEpoch ? archives.refresh(lists, request)
      : collectInstallationArchiveClaims(lists.flatMap(source => source.sessions === undefined ? [] : [{ machineId: source.machineId, sessions: source.sessions }]))
    const unreachable = answers.flatMap(answer => answer.failure === undefined
      ? answer.answer.unreachable
      : [{ machineId: answer.machineId, detail: answer.failure }])
    return { ...claims, unreachable, epoch, ...(revisions.length < answers.length || unreachable.length > 0 ? {} : { revision: revisions.join(";") }) }
  }
  const ensureArchives = async (): Promise<Awaited<ReturnType<typeof collectArchives>>> => {
    if (archiveRefresh !== undefined) return archiveRefresh
    if (archiveChecked === archiveEpoch && archiveAnswer !== undefined) return archiveAnswer
    archiveRefresh = track((async () => {
      for (;;) {
        const epoch = archiveEpoch
        const answer = await collectArchives(lifetime.signal)
        if (stopped) return answer
        if (epoch !== archiveEpoch) continue
        archivedOwners = answer.owners
        archiveChecked = epoch
        archiveAnswer = answer
        return answer
      }
    })().finally(() => { archiveRefresh = undefined }))
    return archiveRefresh
  }
  const aggregate = async (kind: "archives" | "deleteArchived" | "hosts" | "tools", name: string, input: object, signal?: AbortSignal): Promise<unknown> => {
    if (kind === "archives") {
      const answer = await collectArchives(signal)
      if (stopped || answer.epoch !== archiveEpoch) throw new Error("The installation changed while its archive was being read.")
      archivedOwners = answer.owners
      if (answer.revision !== undefined && isRecord(input) && input.revision === answer.revision) return { unchanged: true, revision: answer.revision }
      return { sessions: answer.sessions, unreachable: answer.unreachable, ...(answer.revision === undefined ? {} : { revision: answer.revision }) }
    }
    const answers = await acrossMachines(name, input, signal)
    const unreachable = answers.flatMap(answer => answer.failure === undefined
      ? isRecord(answer.answer) && Array.isArray(answer.answer.unreachable) ? answer.answer.unreachable : []
      : [{ machineId: answer.machineId, detail: answer.failure }])
    if (kind === "deleteArchived") {
      return mergeInstallationDeleteArchivedAnswers(answers.map(source => source.failure === undefined
        ? decodeDeleteArchivedReceipt(source.answer)
        : unreachableReceipt([{ machineId: source.machineId, detail: source.failure }])))
    }
    if (kind === "hosts") return mergeInstallationHostListings([...answers.flatMap(source => {
      if (source.failure !== undefined) return []
      if (!isRecord(source.answer) || !Array.isArray(source.answer.hosts) || !source.answer.hosts.every((host: unknown) => isRecord(host) && typeof host.local === "boolean")) throw new Error("The daemon answered a malformed hosts list.")
      return [{ machineId: source.machineId, hosts: source.answer.hosts as { readonly local: boolean }[], unreachable: [] }]
    }), { machineId: OWN_MACHINE, hosts: [], unreachable }])
    return { tools: answers.flatMap(source => {
      if (source.failure !== undefined) return []
      if (!isRecord(source.answer) || !Array.isArray(source.answer.tools)) throw new Error("The daemon answered a malformed tools list.")
      return source.answer.tools
    }) }
  }
  const refuseUnknownGarden = (name: string, input: object): void => {
    const garden = gardenNamedBy(name, input)
    if (garden !== undefined && !gardenIsKnown(local.gardens, garden)) throw new Error(`There is no garden "${garden}".`)
  }
  const targetSource = (target: InstallationProcedureTarget, sessionOwner: InstallationOwner | undefined): Source => {
    if (target.kind === "station") return stationSource(target.id)
    if (target.kind === "session") return resolveOwner(sessionOwner!, "session", target.id)
    if (target.kind === "machine") return requireMachine(target.id)
    return requireMachine(OWN_MACHINE)
  }
  const call: ProcedureCall = async (name, input, signal) => {
    const target = installationProcedureTarget(name, input)
    if (target.kind === "invalid") throw new Error(`The procedure "${name}" has no ownership target.`)
    if (target.kind === "all") return aggregate(target.aggregate, name, input, signal)
    if (target.kind === "station") refuseWhileUpdating(view.stationOwner(target.id), name)
    if (target.kind === "machine") refuseWhileUpdating({ kind: "machine", machineId: target.id }, name)
    let sessionOwner: InstallationOwner | undefined
    if (target.kind === "session") {
      const live = view.sessionOwner(target.id)
      if (live.kind === "ambiguous") throw new Error(duplicateSessionMessage(target.id))
      await ensureArchives()
      signal?.throwIfAborted()
      if (live.kind === "unknown" || name === "sessions.restore" || name === "sessions.delete") {
        const archived = await collectArchives(signal)
        if (stopped || archived.epoch !== archiveEpoch) throw new Error("The installation changed while its archive was being read.")
        archivedOwners = archived.owners
        if (name === "sessions.delete" && archived.unreachable.length > 0) throw new Error(`Tend cannot delete "${target.id}" while a machine is out of reach; its archive could not be read.`)
      }
      sessionOwner = installationSessionOwner(view.sessionOwner(target.id), archivedOwners.get(target.id))
      refuseWhileUpdating(sessionOwner, name)
    }
    const source = targetSource(target, sessionOwner)
    if (name === "sessions.move" && "stationId" in input && typeof input.stationId === "string") {
      const destination = stationSource(input.stationId)
      if (source.machineId !== destination.machineId) throw new Error("A move is legal only between stations on the same machine and terminal.")
    }
    if (source.machineId !== OWN_MACHINE) refuseUnknownGarden(name, input)
    return source.client.rpc(name, input, signal)
  }
  const ports = wireVerbs(call, options.rideOut)
  const fetchBundle = async (href: string): Promise<string> => {
    const id = new RegExp(STATION_VIEW_ROUTE_PATTERN).exec(href)?.[1]
    if (id === undefined) throw new Error("The view bundle's address is not the daemon's.")
    const source = stationSource(id)
    if (options.isolatedViews !== null) return source.client.isolatedViews!.fetchBundle(href)
    if (source.machineId !== OWN_MACHINE) throw new Error("A view from another machine runs only in an isolated frame.")
    return source.client.fetchViewBundle(href)
  }
  const sharesMachine = (stationId: string, otherStationId: string): boolean => {
    const owner = view.stationOwner(stationId)
    const other = view.stationOwner(otherStationId)
    return owner.kind === "machine" && other.kind === "machine" && owner.machineId === other.machineId
  }
  const attachmentOwners = new Map<string, Source>()
  const client: InstallationTendClient = {
    ...ports,
    redialMachines: null,
    getState: () => state,
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener) },
    start: () => starting ??= track((async () => {
      try { await replaceMachines(await options.machines()) }
      catch (error) {
        if (stopped) return
        state = { status: "unavailable", settings, issue: { code: "protocol-unavailable", message: error instanceof Error ? error.message : String(error) } }
        for (const listener of listeners) listener()
      }
    })()),
    retry: async () => {
      if (!stopped) await Promise.allSettled([...sources.values()].map(source => { source.callbacks.abort(); return source.client.retry() }))
    },
    stop: async () => {
      if (!stopped) {
        stopped = true
        lifetime.abort()
        for (const source of sources.values()) { source.callbacks.abort(); source.unsubscribe() }
        view.stop()
        listeners.clear()
        for (const source of sources.values()) void track(source.client.stop())
      }
      await Promise.allSettled([...tasks])
    },
    replaceMachines,
    isStopped: () => stopped,
    heartbeat: async () => {
      if (stopped) return
      await track(Promise.allSettled([...sources.values()].filter(source => source.client.getState().status === "ready" && source.client.connected()).map(async source => {
        const callbacks = source.callbacks
        const generation = source.client.streamGeneration()
        await source.client.heartbeat()
        if (!stopped && !callbacks.signal.aborted && source.callbacks === callbacks && source.client.streamGeneration() === generation && sources.get(source.machineId) === source && options.onHeartbeat !== undefined) await options.onHeartbeat(source.machineId, client, callbacks.signal)
      })))
      archiveEpoch += 1
      if (!stopped) await ensureArchives()
    },
    updateSettings: async next => { settings = next; await Promise.allSettled([...sources.values()].map(source => source.client.updateSettings(next))); publish() },
    reloadStation: async (stationId, signal) => await call("host.reload", { stationId }, signal) as Awaited<ReturnType<TendClientPort["reloadStation"]>>,
    attachment: {
      attach: async input => { await ensureArchives(); const source = sessionSource(input.attachmentId); await source.client.attachment.attach(input); attachmentOwners.set(input.attachmentId, source) },
      write: async (id, bytes) => { const source = attachmentOwners.get(id); if (source === undefined || sessionSource(id) !== source) throw new Error("The terminal's owner changed."); await source.client.attachment.write(id, bytes) },
      resize: async (id, rows, cols) => { const source = attachmentOwners.get(id); if (source === undefined || sessionSource(id) !== source) throw new Error("The terminal's owner changed."); await source.client.attachment.resize(id, rows, cols) },
      detach: async id => { const source = attachmentOwners.get(id); attachmentOwners.delete(id); await source?.client.attachment.detach(id) },
    },
    chat: { ...ports.chatVerbs, subscribe: (id, handlers) => {
      try { return sessionSource(id).client.chat.subscribe(id, handlers) }
      catch (error) { let cancelled = false; queueMicrotask(() => { if (!stopped && !cancelled) { if (handlers.onProtocolFailure) handlers.onProtocolFailure(String(error)); else handlers.onClosed() } }); return () => { cancelled = true } }
    } },
    fetchViewBundle: href => options.isolatedViews === null ? fetchBundle(href) : Promise.reject(new Error("Machine views run only in an isolated frame.")),
    ...(options.isolatedViews === null ? {} : { isolatedViews: { ...options.isolatedViews, fetchBundle, sharesMachine, runsIsolated: () => true } }),
  }
  return client
}
