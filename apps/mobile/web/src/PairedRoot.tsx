/**
 * The phone's paired root (mobile §2): the credential (use-phone-credential.ts)
 * decides which screen stands — the opening wait, the pairing screen, the
 * app on the client that credential opens, or the ask to update an app too
 * old for the daemon's session proof (LD-10a) — and the app
 * keeps its heartbeat and resume hooks while paired. This is the real
 * production composition; `main.tsx` hands it the page's own ports (its
 * credential store, `fetch`, location, storage), and a test hands it fakes,
 * so the composition is proven without the entry's boot side effects.
 */

import { useEffect } from "react"

import { TendApp } from "../../../../packages/renderer/src/app/App"
import { createPageTendClient, OUTDATED_SENTENCE } from "../../../../packages/renderer/src/client/page-client"
import { randomLeaseId } from "../../../../packages/renderer/src/client/page-attachments"
import { installPhoneConnection } from "../../../../packages/renderer/src/client/phone-connection"
import { usePhoneCredential, type SkewReloadStore } from "../../../../packages/renderer/src/client/use-phone-credential"
import { createSessionPort, type DeviceCredentialPort } from "../../../../packages/renderer/src/shell/device-credential"
import { Opening } from "../../../../packages/renderer/src/shell/Opening"
import { Icon } from "../../../../packages/kit/src/index"
import type { FetchLike } from "../../../../packages/renderer/src/shell/pairing"
import { wirePath } from "../../../../packages/renderer/src/shell/wire-path"
import { MobilePairingScreen } from "./MobilePairingScreen"
import type { TendClientPort } from "../../../../packages/protocol/src/client"
import { realTimers, type Timers } from "../../../../packages/protocol/src/timers"

export interface PairedRootPorts {
  /** Set only by the native door's trusted machine shell. */
  readonly isolateMachineViews?: boolean
  /** The device's credential: a keypair on https, a secret on plain http. */
  readonly credential: DeviceCredentialPort
  /** The page's transport — every route (pairing, session, stream, heartbeat) rides it. */
  readonly fetch: FetchLike
  /** The page's hash at boot, and how to strip it once read. */
  readonly hash: string
  readonly replaceHash: () => void
  readonly userAgent: string
  readonly maxTouchPoints?: number
  /** The page reloading itself, once, on a build skew. */
  readonly reload?: () => void
  readonly skewStore?: SkewReloadStore
  /** The stream's clock: its reopen ladder and renewal wait on `timers`
   *  and measure against `now`. */
  readonly timers: Timers
  readonly now: () => number
  /** Each terminal attachment's lease id. */
  readonly leaseId: () => string
}

/** The page's own ports — what `main.tsx` composes with. */
export const pagePorts = (page: Window): Omit<PairedRootPorts, "credential"> => ({
  isolateMachineViews: page.document.querySelector('meta[name="tend-isolated-machine-views"][content="required"]') !== null,
  fetch: (input, init) => page.fetch(input, init),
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

export function PairedRoot(ports: PairedRootPorts) {
  const pairing = usePhoneCredential({
    credential: ports.credential,
    fetch: ports.fetch,
    openClient: (device) =>
      createPageTendClient({
        fetch: ports.fetch,
        ...(ports.isolateMachineViews ? { isolateMachineViews: true } : {}),
        timers: ports.timers,
        now: ports.now,
        leaseId: ports.leaseId,
        session: createSessionPort({ fetch: ports.fetch, credential: ports.credential, device }),
      }),
    ...(ports.reload === undefined ? {} : { reload: ports.reload }),
    ...(ports.skewStore === undefined ? {} : { skewStore: ports.skewStore }),
    hash: ports.hash,
    replaceHash: ports.replaceHash,
    userAgent: ports.userAgent,
    ...(ports.maxTouchPoints === undefined ? {} : { maxTouchPoints: ports.maxTouchPoints }),
  })
  switch (pairing.state.phase) {
    case "checking":
      /* The phone's first breath is the same full-page wait as the desktop's
         (UX-10, TDA-27): the leaf and 'Opening Tend…', never a blank page. */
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
          onPair={pairing.pair}
        />
      )
    case "paired":
      return <PairedPhoneApp client={pairing.state.client} fetch={ports.fetch} />
    case "outdated":
      return <AppOutdated />
  }
}

/** The app is older than the daemon's session proof: its key and its
 *  pairing stand, and updating the app is the whole remedy — never a code. */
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

function PairedPhoneApp({ client, fetch: doFetch }: { readonly client: TendClientPort; readonly fetch: FetchLike }) {
  useEffect(
    () =>
      installPhoneConnection({
        client,
        heartbeat: async () => {
          const response = await doFetch(wirePath("/v1/session/heartbeat"), {
            method: "POST",
            credentials: "include",
          })
          if (!response.ok) throw new Error(`the heartbeat answered ${response.status}`)
        },
      }),
    [client, doFetch],
  )
  return <TendApp client={client} />
}
