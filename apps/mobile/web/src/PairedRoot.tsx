
import { useEffect } from "react"

import { TendApp } from "../../../../packages/renderer/src/app/App"
import { createPageTendClient, OUTDATED_SENTENCE, type PageTendClientOptions } from "../../../../packages/renderer/src/client/page-client"
import { postIsolatedViewPort } from "../../../../packages/renderer/src/stations/isolated-view-bridge"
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
  readonly isolatedViews: PageTendClientOptions["isolatedViews"]
  readonly credential: DeviceCredentialPort
  readonly page: Document
  readonly browser: Window
  readonly fetch: FetchLike
  readonly hash: string
  readonly replaceHash: () => void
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
        isolatedViews: ports.isolatedViews,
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
      return <PairedPhoneApp client={pairing.state.client} fetch={ports.fetch} page={ports.page} browser={ports.browser} timers={ports.timers} />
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

function PairedPhoneApp({ client, fetch: doFetch, page, browser, timers }: { readonly client: TendClientPort; readonly fetch: FetchLike; readonly page: Document; readonly browser: Window; readonly timers: Timers }) {
  useEffect(
    () =>
      installPhoneConnection({
        client, page, browser, timers,
        heartbeat: async () => {
          const response = await doFetch(wirePath("/v1/session/heartbeat"), {
            method: "POST",
            credentials: "include",
          })
          if (!response.ok) throw new Error(`the heartbeat answered ${response.status}`)
        },
      }),
    [client, doFetch, page, browser, timers],
  )
  return <TendApp client={client} />
}
