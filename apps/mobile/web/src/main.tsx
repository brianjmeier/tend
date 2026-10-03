/**
 * The phone entry (mobile §2): the daemon served this page over its network
 * arm, so the app is always the daemon's own build. No shell — the five
 * native ports fall back to the browser's guesses, terminals stream daemon-held PTYs — and
 * one thing the desktop never needs: the phone's credential
 * (use-phone-credential.ts), which PairedRoot composes with the page's ports.
 */

import { browserRendererIO, createRendererRoot } from "../../../../packages/renderer/src/platform/renderer-io"

import { TendApp } from "../../../../packages/renderer/src/app/App"
import { applyRememberedAppearance } from "../../../../packages/renderer/src/boards/board-preferences"
import {
  type DeviceCredentialPort,
  createDeviceCredentialPort,
  createIndexedDbKeyVault,
  createStorageDeviceStore,
} from "../../../../packages/renderer/src/shell/device-credential"
import { createPageTendClient } from "../../../../packages/renderer/src/client/page-client"
import { realTimers } from "../../../../packages/protocol/src/timers"
import { randomLeaseId } from "../../../../packages/renderer/src/client/page-attachments"
import { installNativeEditMenu } from "./native-edit-menu"
import { nativePairingScanner } from "./native-pairing"
import { installPairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"
import { androidSystemBars, installPhonePageViewport } from "../../../../packages/renderer/src/client/phone-page-viewport"
import { installScreenMark } from "../../../../packages/kit/src/screen"
import { PairedRoot, pagePorts } from "./PairedRoot"

/** The page's credential port: a keypair where the station is secure (the
 *  tunnel's https), a secret where it is not (plain http on the LAN has no
 *  `crypto.subtle`). */
const deviceCredential: DeviceCredentialPort = createDeviceCredentialPort({
  subtle: window.isSecureContext ? window.crypto.subtle : undefined,
  vault: createIndexedDbKeyVault(window.indexedDB),
  store: createStorageDeviceStore(window.localStorage),
  now: Date.now,
})

function MobileRoot() {
  /* The dev harness only (vite's `dev:mobile`, never a built page): the
     socket proxy has no pairing to answer, so `?unpaired` renders the app
     on the token-less client the live harness already trusts. */
  if (
    import.meta.env.DEV &&
    new URLSearchParams(window.location.search).has("unpaired")
  ) {
    return <TendApp client={createPageTendClient({ fetch: (input, init) => fetch(input, init), timers: realTimers, now: Date.now, leaseId: randomLeaseId })} />
  }
  return <PairedRoot credential={deviceCredential} {...pagePorts(window)} />
}

// The phone marks its shell so the stylesheet can key on it — no overlay
// title bar, no traffic lights, the browser's own chrome.
document.documentElement.dataset.shell = "mobile"
installScreenMark()

installPairingScanner(nativePairingScanner())
/* On iPad the desk's selection verbs are items in the system edit menu, not
   a bubble of ours (DK-06). Nothing happens where there is no native menu
   to join — a browser and the desktop keep the bubble. */
installNativeEditMenu()
applyRememberedAppearance()

const rootElement = document.querySelector("#root")
if (!(rootElement instanceof HTMLElement)) throw new Error("Tend mobile root is missing")
installPhonePageViewport(rootElement, document, window.visualViewport ?? undefined, androidSystemBars(window))

createRendererRoot(rootElement, browserRendererIO()).render(<MobileRoot />)
