import { browserRendererIO, createRendererRoot } from "../platform/renderer-io"

import { TendApp } from "../app/App"
import { applyRememberedAppearance } from "../boards/board-preferences"
import {
  detachedSubjectFromSearch,
  installDetachedWindowPort,
} from "../boards/own-window"
import { browserWindowDependencies, createBrowserDetachedWindowPort } from "../boards/own-window-browser"
import { DetachedBoardWindow } from "../app/DetachedBoardWindow"
import { createPageTendClient } from "../client/page-client"
import { realTimers } from "../../../protocol/src/timers"
import { randomLeaseId } from "../client/page-attachments"
import { installScreenMark } from "../../../kit/src/screen"

installScreenMark()

// The live harness: the real daemon through the dev server's unix-socket
// proxy. No shell — terminals refuse, settings are the browser's guess.
// Windows of their own are browser popups on this same page, told what to
// be by their URL, exactly as the shell's windows are.
applyRememberedAppearance()
installDetachedWindowPort(createBrowserDetachedWindowPort(browserWindowDependencies()))

const rootElement = document.querySelector("#root")
if (rootElement === null) throw new Error("Tend live root is missing")

const client = createPageTendClient({
  fetch: (input, init) => fetch(input, init),
  timers: realTimers,
  now: Date.now,
  leaseId: randomLeaseId,
})

const detachedSubject = detachedSubjectFromSearch(window.location.search)

createRendererRoot(rootElement, browserRendererIO()).render(
  detachedSubject?.kind === "boards" ? (
    <DetachedBoardWindow
      client={client}
      windowId={detachedSubject.id}
    />
  ) : (
    <TendApp
      client={client}
      {...(detachedSubject === undefined ? {} : { detached: detachedSubject })}
    />
  ),
)
