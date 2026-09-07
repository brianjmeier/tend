/**
 * The phone's paired root (mobile §2): the credential (use-phone-credential.ts)
 * decides which of three screens stands — the opening wait, the pairing
 * screen, or the app on the client that credential opens — and the app
 * keeps its heartbeat and resume hooks while paired. This is the real
 * production composition; `main.tsx` hands it the page's own ports (its
 * credential store, `fetch`, location, storage), and a test hands it fakes,
 * so the composition is proven without the entry's boot side effects.
 */

import { useEffect } from "react"

import { TendApp } from "../../../../packages/renderer/src/app/App"
import { createPageTendClient, type StreamTimers } from "../../../../packages/renderer/src/client/page-client"
import { installPhoneConnection } from "../../../../packages/renderer/src/client/phone-connection"
import { usePhoneCredential, type SkewReloadStore } from "../../../../packages/renderer/src/client/use-phone-credential"
import { createSessionPort, type DeviceCredentialPort } from "../../../../packages/renderer/src/shell/device-credential"
import { Opening } from "../../../../packages/renderer/src/shell/Opening"
import type { FetchLike } from "../../../../packages/renderer/src/shell/pairing"
import { wirePath } from "../../../../packages/renderer/src/shell/wire-path"
import { MobilePairingScreen } from "./MobilePairingScreen"
import type { TendClientPort } from "../../../../packages/protocol/src/client"

export interface PairedRootPorts {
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
  /** The stream's clock (its reopen ladder and renewal); the page's own by default. */
  readonly timers?: StreamTimers
}

/** The page's own ports — what `main.tsx` composes with. */
export const pagePorts = (page: Window): Omit<PairedRootPorts, "credential"> => ({
  fetch: (input, init) => page.fetch(input, init),
  reload: () => page.location.reload(),
  skewStore: page.sessionStorage,
  hash: page.location.hash,
  replaceHash: () =>
    page.history.replaceState(null, "", `${page.location.pathname}${page.location.search}`),
  userAgent: page.navigator.userAgent,
  maxTouchPoints: page.navigator.maxTouchPoints,
})

export function PairedRoot(ports: PairedRootPorts) {
  const pairing = usePhoneCredential({
    credential: ports.credential,
    fetch: ports.fetch,
    openClient: (device) =>
      createPageTendClient({
        fetch: ports.fetch,
        ...(ports.timers === undefined ? {} : { timers: ports.timers }),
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
  }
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
