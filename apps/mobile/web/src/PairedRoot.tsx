
import { useEffect } from "react"

import { TendApp } from "../../../../packages/renderer/src/app/App"
import { createPageTendClient, OUTDATED_SENTENCE, type PageTendClientOptions } from "../../../../packages/renderer/src/client/page-client"
import { createInstallationTendClient, type InstallationMachineClient, type InstallationTendClient } from "../../../../packages/renderer/src/client/installation-client"
import { postIsolatedViewPort } from "../../../../packages/renderer/src/stations/isolated-view-bridge"
import { randomLeaseId } from "../../../../packages/renderer/src/client/page-attachments"
import { installPhoneConnection } from "../../../../packages/renderer/src/client/phone-connection"
import { usePhoneCredential, type SkewReloadStore } from "../../../../packages/renderer/src/client/use-phone-credential"
import { createSessionPort, type DeviceCredentialPort, type StoredDevice } from "../../../../packages/renderer/src/shell/device-credential"
import { Opening } from "../../../../packages/renderer/src/shell/Opening"
import { Icon } from "../../../../packages/kit/src/index"
import type { FetchLike } from "../../../../packages/renderer/src/shell/pairing"
import { MobilePairingScreen } from "./MobilePairingScreen"
import { rememberHomeMachineLines, readHomeMachineCatalog, fetchFromMountedDestination, decodeMountedMachineCatalog, forgetHomeMachineCatalog, type MountedMachineCatalog } from "./machine-destinations"
import { createDestinationStore, type SealedDestination } from "../../bootstrap/connection-model.js"
import type { TendClientPort } from "../../../../packages/protocol/src/client"
import { realTimers, type Timers } from "../../../../packages/protocol/src/timers"
import { sameVersion } from "../../../../packages/protocol/src/build-version"
import { createRideOut } from "../../../../packages/protocol/src/ride-out"

export interface PairedRootPorts {
  readonly isolatedViews: PageTendClientOptions["isolatedViews"]
  readonly credential: DeviceCredentialPort
  readonly page: Document
  readonly browser: Window
  readonly fetch: FetchLike
  /** The key origin's destination catalog. The native shell has a separate catalog. */
  readonly storage?: Storage
  readonly syncNativeDestinations?: (home: SealedDestination, machines: readonly SealedDestination[]) => Promise<void>
  readonly mountNativeDestinations?: () => Promise<MountedMachineCatalog | null>
  readonly forgetNativeTrust: () => Promise<void>
  /** The page's hash at boot, and how to strip it once read. */
  readonly hash: string
  readonly replaceHash: () => void
  readonly takePairingInvitation?: () => Promise<{ readonly code: string; readonly fingerprint: string } | null>
  readonly userAgent: string
  readonly maxTouchPoints?: number
  readonly reload?: () => void
  readonly skewStore?: SkewReloadStore
  readonly timers: Timers
  readonly now: () => number
  readonly leaseId: () => string
}

export const pagePorts = (page: Window): Omit<PairedRootPorts, "credential"> => ({
  page: page.document,
  browser: page,
  isolatedViews: page.document.querySelector('meta[name="tend-isolated-machine-views"][content="required"]') === null
    ? null
    : { frameUrl: "/isolated-view.html", postFrame: postIsolatedViewPort },
  takePairingInvitation: typeof (page as Window & { __TAURI__?: { core?: { invoke?: unknown } } }).__TAURI__?.core?.invoke === "function"
    ? async () => {
        try {
          const value: unknown = await (page as Window & { __TAURI__: { core: { invoke: (command: string) => Promise<unknown> } } }).__TAURI__.core.invoke("plugin:pairing|take_pairing_invitation")
          if (typeof value !== "object" || value === null || !('code' in value) || !('fingerprint' in value) ||
              typeof value.code !== "string" || typeof value.fingerprint !== "string") return null
          return { code: value.code, fingerprint: value.fingerprint }
        } catch { return null }
      }
    : undefined,
  fetch: (input, init) => page.fetch(input, init),
  storage: page.localStorage,
  syncNativeDestinations: typeof (page as Window & { __TAURI__?: { core?: { invoke?: unknown } } }).__TAURI__?.core?.invoke === "function"
    ? async (home, machines) => { await (page as Window & { __TAURI__: { core: { invoke: (command: string, args: object) => Promise<unknown> } } }).__TAURI__.core.invoke("plugin:pairing|sync_destinations", {
      home: { lines: home.lines, fingerprint: home.fingerprint },
      machines: machines.map(machine => ({ lines: machine.lines, fingerprint: machine.fingerprint })),
    }) }
    : undefined,
  mountNativeDestinations: typeof (page as Window & { __TAURI__?: { core?: { invoke?: unknown } } }).__TAURI__?.core?.invoke === "function"
    ? async () => await (page as Window & { __TAURI__: { core: { invoke: (command: string) => Promise<unknown> } } }).__TAURI__.core.invoke("plugin:pairing|mount_destinations") as MountedMachineCatalog | null
    : undefined,
  forgetNativeTrust: typeof (page as Window & { __TAURI__?: { core?: { invoke?: unknown } } }).__TAURI__?.core?.invoke === "function"
    ? async () => { await (page as Window & { __TAURI__: { core: { invoke: (command: string) => Promise<unknown> } } }).__TAURI__.core.invoke("plugin:pairing|forget_trust") }
    : async () => {},
  reload: () => page.location.reload(),
  skewStore: page.sessionStorage,
  hash: page.location.hash,
  replaceHash: () =>
    page.history.replaceState(null, "", `${page.location.pathname}${page.location.search}`),
  userAgent: page.navigator.userAgent,
  maxTouchPoints: page.navigator.maxTouchPoints,
  timers: realTimers,
  now: Date.now,
  leaseId: randomLeaseId,
})

export const createPairedInstallationClient = (ports: PairedRootPorts, device: StoredDevice): InstallationTendClient => {
  const held = new Map<string, InstallationMachineClient>()
  let homeFetch = ports.fetch
  const source = (machineId: string, fetch: FetchLike, identity: string): InstallationMachineClient => {
    const existing = held.get(identity)
    if (existing !== undefined && !existing.client.isStopped()) return existing
    const machine = { machineId, client: createPageTendClient({ buildRule: sameVersion, fetch, isolatedViews: ports.isolatedViews,
      timers: ports.timers, now: ports.now, leaseId: ports.leaseId,
      session: createSessionPort({ fetch, credential: ports.credential, device }),
    }) }
    for (const [key, previous] of held) if (previous.machineId === machineId) held.delete(key)
    held.set(identity, machine)
    return machine
  }
  const machines = async (): Promise<readonly InstallationMachineClient[]> => {
    const mounted = decodeMountedMachineCatalog(await ports.mountNativeDestinations?.() ?? null, ports.browser.location.origin)
    if (mounted === null) return [source("local", ports.fetch, "home")]
    if (device.home !== undefined && mounted.home.fingerprint !== device.home.fingerprint) throw new Error("The mounted home is not this device's paired home.")
    homeFetch = fetchFromMountedDestination(ports.fetch, mounted.home.baseUrl, ports.browser.location.origin)
    const catalog = ports.storage === undefined ? null : readHomeMachineCatalog(ports.storage, mounted.home.fingerprint)
    const owners = mounted.machines.flatMap(destination => {
      const owner = catalog?.machines.find(machine => machine.fingerprint === destination.fingerprint && destination.lines.length === 1 && destination.lines[0] === machine.line)
      return owner === undefined ? [] : [source(owner.machineId,
        fetchFromMountedDestination(ports.fetch, destination.baseUrl, ports.browser.location.origin),
        JSON.stringify([owner.machineId, destination.fingerprint, destination.lines, destination.baseUrl]))]
    })
    return [source("local", homeFetch, JSON.stringify(["local", mounted.home.fingerprint, mounted.home.lines, mounted.home.baseUrl])), ...owners]
  }
  let refreshing: Promise<void> | undefined
  const refresh = async (machineId: string, client: InstallationTendClient, signal: AbortSignal): Promise<void> => {
      if (machineId !== "local" || ports.storage === undefined || client.isStopped() || signal.aborted) return
      if (refreshing !== undefined) return refreshing
      refreshing = (async () => {
        const remembered = await rememberHomeMachineLines({ storage: ports.storage!, fetch: homeFetch,
          syncNative: ports.syncNativeDestinations, expectedFingerprint: device.home?.fingerprint, signal,
          admits: () => !client.isStopped() && !signal.aborted,
        })
        if (remembered && !client.isStopped() && !signal.aborted) {
          const mounted = await machines()
          if (!client.isStopped() && !signal.aborted) await client.replaceMachines(mounted)
          else await Promise.allSettled(mounted.filter(machine => machine.client.getState().status === "connecting").map(machine => machine.client.stop()))
        }
      })().finally(() => { refreshing = undefined })
      return refreshing
  }
  return createInstallationTendClient({ machines, isolatedViews: ports.isolatedViews,
    rideOut: createRideOut({ clock: { ...ports.timers, now: ports.now }, mintInvocationId: ports.leaseId }),
    onReady: refresh, onHeartbeat: refresh,
  })
}

export function PairedRoot(ports: PairedRootPorts) {
  const forgetTrust = async (): Promise<void> => {
    await ports.credential.forget()
    if (ports.storage !== undefined) {
      createDestinationStore(ports.storage, ports.browser.location.origin).forget()
      forgetHomeMachineCatalog(ports.storage)
    }
    await ports.forgetNativeTrust()
  }
  const pairing = usePhoneCredential({
    credential: ports.credential,
    forgetTrust,
    fetch: ports.fetch,
    openClient: (device) => createPairedInstallationClient(ports, device),
    ...(ports.reload === undefined ? {} : { reload: ports.reload }),
    ...(ports.skewStore === undefined ? {} : { skewStore: ports.skewStore }),
    hash: ports.hash,
    replaceHash: ports.replaceHash,
    ...(ports.takePairingInvitation === undefined ? {} : { takePairingInvitation: ports.takePairingInvitation }),
    userAgent: ports.userAgent,
    ...(ports.maxTouchPoints === undefined ? {} : { maxTouchPoints: ports.maxTouchPoints }),
  })
  switch (pairing.state.phase) {
    case "checking":
      return (
        <div className="flex min-h-screen flex-col">
          <Opening />
        </div>
      )
    case "unpaired":
      return (
        <MobilePairingScreen
          pending={pairing.state.pending}
          refusal={pairing.state.refusal}
        />
      )
    case "paired":
      return <PairedPhoneApp client={pairing.state.client as InstallationTendClient} refusal={pairing.state.refusal} page={ports.page} browser={ports.browser} timers={ports.timers} />
    case "outdated":
      return <AppOutdated />
  }
}

function AppOutdated() {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-7 bg-paper px-7 py-6 text-ink" data-app-outdated="">
      <div className="flex items-center gap-2 text-ink" aria-label="Tend">
        <Icon name="leaf" size={26} stroke={1.6} />
        <span className="font-hand text-[34px] font-semibold leading-none">Tend</span>
      </div>
      <p className="m-0 max-w-[420px] text-center text-row-title" role="alert">{OUTDATED_SENTENCE}</p>
    </main>
  )
}

function PairedPhoneApp({ client, refusal, page, browser, timers }: { readonly client: InstallationTendClient; readonly refusal: string | null; readonly page: Document; readonly browser: Window; readonly timers: Timers }) {
  useEffect(
    () =>
      installPhoneConnection({
        client, page, browser, timers,
        heartbeat: client.heartbeat,
      }),
    [client, page, browser, timers],
  )
  return (
    <>
      {refusal === null ? null : (
        <p className="m-0 px-4 py-2 text-meta text-muted" role="alert" data-pairing-refusal="">
          {`This phone stays paired. The scanned QR did not pair: ${refusal}`}
        </p>
      )}
      <TendApp client={client} />
    </>
  )
}
