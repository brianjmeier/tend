import "../../../packages/kit/src/design-system.css"

import { installScreenMark } from "../../../packages/kit/src/screen"
import { createFakeTendClient } from "../../../packages/protocol/src/client"
import { GardenApp } from "../../../packages/renderer/src/app/GardenApp"
import { browserRendererIO, createRendererRoot } from "../../../packages/renderer/src/platform/renderer-io"
import { FIXTURE_ARCHIVED, FIXTURE_NOW, fixtureChat, isGardenScreen, SCREENS } from "./gardens-fixtures"

installScreenMark()

const params = new URLSearchParams(window.location.search)
const named = params.get("screen")
const screen = SCREENS[isGardenScreen(named) ? named : "home"]
document.documentElement.dataset.appearance = params.get("appearance") === "dark" ? "dark" : "light"
document.body.dataset.gardenShell = ""

const rootElement = document.querySelector("#root")
if (rootElement === null) throw new Error("The gardens harness root is missing")

const state = { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: screen.snapshot } as const
const client = createFakeTendClient(state, {
  chat: fixtureChat(),
  sessions: { ...createFakeTendClient(state).sessions, archived: async () => FIXTURE_ARCHIVED, openAsks: async () => screen.asks },
})

createRendererRoot(rootElement, { ...browserRendererIO(), clock: { now: () => FIXTURE_NOW, subscribe: () => () => {} } }).render(
  <GardenApp client={client} opening={screen.opening} />,
)
