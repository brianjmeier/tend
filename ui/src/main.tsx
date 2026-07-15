import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { createTauriMainWindowVisibilityPort } from "./main-window-visibility"
import { createTauriTendClient } from "./tauri-client"

const rootElement = document.querySelector("#root")

if (rootElement === null) {
  throw new Error("Tend UI root is missing")
}

createRoot(rootElement).render(
  <TendApp
    client={createTauriTendClient()}
    mainWindowVisibility={createTauriMainWindowVisibilityPort()}
  />,
)
