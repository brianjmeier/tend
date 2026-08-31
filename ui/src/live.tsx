import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { applyRememberedAppearance } from "./board-preferences"
import {
  detachedSubjectFromSearch,
  installDetachedWindowPort,
} from "./own-window"
import { createBrowserDetachedWindowPort } from "./own-window-browser"
import { DetachedBoardWindow } from "./DetachedBoardWindow"
import { createPageTendClient } from "./page-client"
import { installScreenMark } from "./screen"

installScreenMark()

// The live harness: the real daemon through the dev server's unix-socket
// proxy. No shell — terminals refuse, settings are the browser's guess.
// Windows of their own are browser popups on this same page, told what to
// be by their URL, exactly as the shell's windows are.
applyRememberedAppearance()
installDetachedWindowPort(createBrowserDetachedWindowPort())

const rootElement = document.querySelector("#root")
if (rootElement === null) throw new Error("Tend live root is missing")

const detachedSubject = detachedSubjectFromSearch(window.location.search)

createRoot(rootElement).render(
  detachedSubject?.kind === "boards" ? (
    <DetachedBoardWindow
      client={createPageTendClient()}
      windowId={detachedSubject.id}
    />
  ) : (
    <TendApp
      client={createPageTendClient()}
      {...(detachedSubject === undefined ? {} : { detached: detachedSubject })}
    />
  ),
)
