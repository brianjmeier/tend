import "../../../packages/kit/src/design-system.css"

import { GardenShell } from "tend/gardens"

import { installScreenMark } from "../../../packages/kit/src/screen"
import { browserRendererIO, createRendererRoot } from "../../../packages/renderer/src/platform/renderer-io"
import { gardenBoards, SCREENS, type GardenScreen, type HomeLayout } from "./gardens-fixtures"

installScreenMark()

const params = new URLSearchParams(window.location.search)
const screenOf = (name: string | null): GardenScreen => (name === "garden" || name === "tendy" ? name : "home")
const layoutOf = (name: string | null): HomeLayout => (name === "home-with-sidebar" ? name : "home")
const screen = SCREENS[screenOf(params.get("screen"))]
document.documentElement.dataset.appearance = params.get("appearance") === "dark" ? "dark" : "light"

const rootElement = document.querySelector("#root")
if (rootElement === null) throw new Error("The gardens harness root is missing")

createRendererRoot(rootElement, browserRendererIO()).render(
  <div className="h-screen">
    <GardenShell initialTabs={screen.opening} initialActive={screen.active} boardOf={gardenBoards(layoutOf(params.get("template")))} onAct={(act) => console.info("gardens act", act)} />
  </div>,
)
