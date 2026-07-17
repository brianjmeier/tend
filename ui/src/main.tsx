import { createRoot } from "react-dom/client"

import { TendApp } from "./App"
import { createTauriNativeAppearancePort } from "./appearance"
import { createTauriDirectorySuggestionsPort } from "./directory-suggestions"
import {
  createTauriClientVisibility,
  createTauriMainWindowVisibilityPort,
} from "./main-window-visibility"
import { createTauriTendClient } from "./tauri-client"

const rootElement = document.querySelector("#root")

if (rootElement === null) {
  throw new Error("Tend UI root is missing")
}

// The overlay title bar insets macOS traffic lights into the app bar. Only
// this Tauri entry marks the shell; the browser harness keeps native chrome.
document.documentElement.dataset.shell = "tauri"

// One visibility port feeds both consumers: the App (attachment windows) and
// the client's steady-state remote-home re-ensure loop.
const mainWindowVisibility = createTauriMainWindowVisibilityPort()

createRoot(rootElement).render(
  <TendApp
    client={createTauriTendClient(undefined, {
      visibility: createTauriClientVisibility(mainWindowVisibility),
    })}
    nativeAppearance={createTauriNativeAppearancePort()}
    mainWindowVisibility={mainWindowVisibility}
    directorySuggestions={createTauriDirectorySuggestionsPort()}
  />,
)
