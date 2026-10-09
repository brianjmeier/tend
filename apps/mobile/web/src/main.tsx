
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
import { sameVersion } from "../../../../packages/protocol/src/build-version"

const deviceCredential: DeviceCredentialPort = createDeviceCredentialPort({
  subtle: window.isSecureContext ? window.crypto.subtle : undefined,
  vault: createIndexedDbKeyVault(window.indexedDB),
  store: createStorageDeviceStore(window.localStorage),
  now: Date.now,
})

function MobileRoot() {
  if (
    import.meta.env.DEV &&
    new URLSearchParams(window.location.search).has("unpaired")
  ) {
    return <TendApp client={createPageTendClient({ buildRule: sameVersion, isolatedViews: null, fetch: (input, init) => fetch(input, init), timers: realTimers, now: Date.now, leaseId: randomLeaseId })} />
  }
  return <PairedRoot credential={deviceCredential} {...pagePorts(window)} />
}

document.documentElement.dataset.shell = "mobile"
installScreenMark()

installPairingScanner(nativePairingScanner())
installNativeEditMenu()
applyRememberedAppearance()

const rootElement = document.querySelector("#root")
if (!(rootElement instanceof HTMLElement)) throw new Error("Tend mobile root is missing")
installPhonePageViewport(rootElement, document, window.visualViewport ?? undefined, androidSystemBars(window))

createRendererRoot(rootElement, browserRendererIO()).render(<MobileRoot />)
