/**
 * The phone entry (mobile §2): the daemon served this page over its network
 * arm, so the app is always the daemon's own build. No shell — the five
 * native ports fall back to the browser's guesses, terminals stream daemon-held PTYs — and
 * one thing the desktop never needs: the phone's credential
 * (use-phone-credential.ts), which this root only composes.
 */

import { useEffect } from "react"
import { createRoot } from "react-dom/client"

import { TendApp } from "../../../../packages/renderer/src/app/App"
import { applyRememberedAppearance } from "../../../../packages/renderer/src/boards/board-preferences"
import {
  type DeviceCredentialPort,
  createDeviceCredentialPort,
  createIndexedDbKeyVault,
  createSessionPort,
  createStorageDeviceStore,
} from "../../../../packages/renderer/src/shell/device-credential"
import { createPageTendClient } from "../../../../packages/renderer/src/client/page-client"
import { MobilePairingScreen } from "./MobilePairingScreen"
import { nativePairingScanner } from "./native-pairing-scanner"
import { installPairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"
import { installPhonePageViewport } from "../../../../packages/renderer/src/client/phone-page-viewport"
import { installPhoneConnection } from "../../../../packages/renderer/src/client/phone-connection"
import { usePhoneCredential } from "../../../../packages/renderer/src/client/use-phone-credential"
import { installScreenMark } from "../../../../packages/kit/src/screen"
import { wirePath } from "../../../../packages/renderer/src/shell/wire-path"

function MobileRoot() {
  /* The dev harness only (vite's `dev:mobile`, never a built page): the
     socket proxy has no pairing to answer, so `?unpaired` renders the app
     on the token-less client the live harness already trusts. */
  if (
    import.meta.env.DEV &&
    new URLSearchParams(window.location.search).has("unpaired")
  ) {
    return <TendApp client={createPageTendClient()} />
  }
  return <PairedRoot />
}

/** The page's credential port: a keypair where the context is secure (the
 *  tunnel's https), a secret where it is not (plain http on the LAN has no
 *  `crypto.subtle`). */
const deviceCredential: DeviceCredentialPort = createDeviceCredentialPort({
  subtle: window.isSecureContext ? window.crypto.subtle : undefined,
  vault: createIndexedDbKeyVault(window.indexedDB),
  store: createStorageDeviceStore(window.localStorage),
})

function PairedRoot() {
  const pairing = usePhoneCredential({
    credential: deviceCredential,
    fetch: (input, init) => fetch(input, init),
    openClient: (device) =>
      createPageTendClient({
        session: createSessionPort({
          fetch: (input, init) => fetch(input, init),
          credential: deviceCredential,
          device,
        }),
      }),
    reload: () => window.location.reload(),
    skewStore: window.sessionStorage,
    hash: window.location.hash,
    replaceHash: () =>
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}`,
      ),
    userAgent: window.navigator.userAgent,
    maxTouchPoints: window.navigator.maxTouchPoints,
  })
  switch (pairing.state.phase) {
    case "checking":
      return null
    case "unpaired":
      return (
        <MobilePairingScreen
          pending={pairing.state.pending}
          refusal={pairing.state.refusal}
          onPair={pairing.pair}
        />
      )
    case "paired":
      return <PairedPhoneApp client={pairing.state.client} />
  }
}

function PairedPhoneApp({ client }: { readonly client: ReturnType<typeof createPageTendClient> }) {
  useEffect(
    () =>
      installPhoneConnection({
        client,
        heartbeat: async () => {
          const response = await fetch(wirePath("/v1/session/heartbeat"), {
            method: "POST",
            credentials: "include",
          })
          if (!response.ok) throw new Error(`the heartbeat answered ${response.status}`)
        },
      }),
    [client],
  )
  return <TendApp client={client} />
}

// The phone marks its shell so the stylesheet can key on it — no overlay
// title bar, no traffic lights, the browser's own chrome.
document.documentElement.dataset.shell = "mobile"
installScreenMark()

installPairingScanner(nativePairingScanner())
applyRememberedAppearance()

const rootElement = document.querySelector("#root")
if (!(rootElement instanceof HTMLElement)) throw new Error("Tend mobile root is missing")
installPhonePageViewport(rootElement)

createRoot(rootElement).render(<MobileRoot />)
