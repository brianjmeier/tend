import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { applyRememberedAppearance } from "./board-preferences"
import { createLiveTendClient } from "./live-client"

// The live harness: the real daemon through the dev server's unix-socket
// proxy. No shell — terminals refuse, settings are the browser's guess.
applyRememberedAppearance()

const rootElement = document.querySelector("#root")
if (rootElement === null) throw new Error("Tend live root is missing")

createRoot(rootElement).render(<TendApp client={createLiveTendClient()} />)
