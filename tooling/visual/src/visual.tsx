import { DesignAdoptionFixture } from "./design-adoption-fixture"
import { browserRendererIO, createRendererRoot } from "../../../packages/renderer/src/platform/renderer-io"
import { ConversationPagesFixture } from "./ConversationPagesFixture"

import { TendApp } from "../../../packages/renderer/src/app/App"
import { DetachedBoardWindow } from "../../../packages/renderer/src/app/DetachedBoardWindow"
import { KitSheet } from "../../../packages/kit/src/KitSheet"
import { PairingScreen } from "../../../packages/renderer/src/shell/PairingScreen"
import { settingsTab } from "../../../packages/renderer/src/shell/tab-id"
import {
  closeBoardWorkspace,
  rememberDetachedWindow,
  setRailFolded,
  setSheetShare,
  setWorkspaceActiveStation,
  setWorkspaceTree,
} from "../../../packages/renderer/src/boards/board-preferences"
import { installDetachedWindowPort, type DetachedWindowPort } from "../../../packages/renderer/src/boards/own-window"
import type { ShellProps } from "../../../packages/renderer/src/shell/Shell"
import { DECIDED_AGES, DECIDED_RENDER, getVisualState, getVisualClientOptions, visualAgentHand, wireVisualWhiteboard } from "./visual-fixtures"
import { StationView } from "../../../packages/kit/src/station-view"
import { createVisualTendClient } from "./visual-client"
import type { WorkspaceTree } from "../../../packages/renderer/src/boards/workspace-layout"
import { installScreenMark } from "../../../packages/kit/src/screen"
import { ChatSendFixture } from "./chat-send-fixture"
import { ConfigurableChatFixture } from "./configurable-chat-fixture"
import { StationCodeFixture } from "./station-code-fixture"

installScreenMark()

document.documentElement.dataset.visualMounts = String(Number(document.documentElement.dataset.visualMounts ?? "0") + 1)

const params = new URLSearchParams(window.location.search)
const stateName = params.get("state") ?? "populated"
const rootElement = document.querySelector("#root")
if (rootElement === null) throw new Error("Tend visual root is missing")

if (stateName === "configurable-chat") {
  createRendererRoot(rootElement, browserRendererIO()).render(<ConfigurableChatFixture />)
} else if (stateName === "design-adoption") {
  createRendererRoot(rootElement, browserRendererIO()).render(<DesignAdoptionFixture />)
} else if (stateName === "chat-send") {
  createRendererRoot(rootElement, browserRendererIO()).render(<ChatSendFixture />)
} else if (stateName === "station-code" || stateName === "station-code-dark") {
  document.documentElement.dataset.appearance = stateName === "station-code" ? "light" : "dark"
  createRendererRoot(rootElement, browserRendererIO()).render(<StationCodeFixture />)
} else if (stateName === "conversation-pages") {
  createRendererRoot(rootElement, browserRendererIO()).render(<ConversationPagesFixture />)
} else if (stateName === "pairing" || stateName === "pairing-native") {
  createRendererRoot(rootElement, browserRendererIO()).render(<PairingScreen pending={false} refusal={null} onPair={() => {}} onScan={stateName === "pairing-native" ? async () => {} : undefined} />)
} else
if (stateName === "kit" || stateName === "kit-dark") {
  const appearance = stateName === "kit" ? "light" : "dark"
  document.documentElement.dataset.appearance = appearance
  document.documentElement.dataset.sheet = "kit"
  createRendererRoot(rootElement, browserRendererIO()).render(<KitSheet appearance={appearance} />)
} else if (params.get("layout") === "j1decided") {
  createRendererRoot(rootElement, browserRendererIO()).render(<DecidedStationStage />)
} else {
  renderApp()
}

function DecidedStationStage() {
  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line px-4 py-3">
        <h1 className="text-pane-title font-semibold">Pull requests · decided</h1>
      </header>
      <div role="status" className="border-b border-line bg-paper-deep px-4 py-[6px] text-ui text-ink">
        ZDR is not on. Every fact of these rows — titles, branches, check names, bodies, worker reports — leaves this machine for typesafe.ai when the model is jev. Run it only over repositories you accept that for.
      </div>
      <section className="mx-auto max-w-[760px] px-4 py-4">
        <StationView render={DECIDED_RENDER} ages={DECIDED_AGES} />
      </section>
    </main>
  )
}

function renderApp() {
const state = getVisualState(stateName)
const client = createVisualTendClient(state, getVisualClientOptions(stateName))
wireVisualWhiteboard(client)
;(window as unknown as { tendVisual?: unknown }).tendVisual = { agentHand: visualAgentHand }

const layoutParam = params.get("layout")
const stationIds = state.snapshot?.stations.map((station) => station.id) ?? []
const nestedTree = (ids: readonly string[]): WorkspaceTree | null => {
  if (ids.length === 0) return null
  if (ids.length === 1 || ids.length === 2) {
    return {
      kind: "tile",
      tabs: [...ids],
      active: ids[0]!,
    }
  }
  const first = ids[0]!
  const second = ids[1]!
  const third = ids[2]!
  return {
    kind: "split",
    direction: "row",
    children: [
      {
        node: {
          kind: "tile",
          tabs: [first, ...ids.slice(3)],
          active: first,
        },
        ratio: 1,
      },
      {
        node: {
          kind: "split",
          direction: "column",
          children: [second, third].map((id) => ({
            node: { kind: "tile", tabs: [id], active: id },
            ratio: 1,
          })),
        },
        ratio: 1,
      },
    ],
  }
}
const s2Tile = (tabs: readonly string[]) => ({ kind: "tile" as const, tabs: [...tabs], active: tabs[0]! })
if (layoutParam === "s2main" || layoutParam === "s2stations" || layoutParam === "s2subagents") closeBoardWorkspace("w-extract")
const boardLayout = layoutParam !== null && /^(s2(board|boardwide|boardstack|boarddetached|links|window)|m5sheet|t1session|t3portrait)$/.test(layoutParam)
if (boardLayout) document.documentElement.dataset.boardCamera = "0,0,1"
const sheetWindow = { subject: { kind: "boards" as const, id: "win", boards: [{ sessionId: "w-extract", boardId: "proof" }] }, frame: { x: 1500, y: 120, width: 1000, height: 680 } }
if (layoutParam === "s2boarddetached" || layoutParam === "s2window") {
  rememberDetachedWindow(sheetWindow)
  const inert: DetachedWindowPort = {
    open: async () => {},
    onClosed: async () => () => {},
    closeThis: async () => {},
    setTitle: async () => {},
    frames: async () => [],
    tellBoards: async () => {},
    onBoards: async () => () => {},
    carryOut: async () => {},
    onCarryOut: async () => () => {},
    openSession: async () => {},
    onOpenSession: async () => () => {},
    monitorName: async () => "Display 2",
    tellMonitor: async () => {},
    onMonitor: async (listener) => {
      window.setTimeout(() => listener({ label: "detached-boards-win", name: "Display 2" }), 0)
      return () => {}
    },
  }
  installDetachedWindowPort(inert)
}
if (layoutParam === "s2board" || layoutParam === "s2boardwide" || layoutParam === "s2boarddetached") {
  setWorkspaceTree(s2Tile(["s:w-extract", "workers"]))
  setWorkspaceActiveStation("s:w-extract")
  if (layoutParam === "s2boardwide") setSheetShare(1 - 300 / (1196 - 8))
} else if (layoutParam === "s2boardstack") {
  setWorkspaceTree({
    kind: "split",
    direction: "row",
    children: [
      { node: s2Tile(["s:w-extract", "workers"]), ratio: 1 },
      { node: s2Tile(["s:w-assess", "d:prs/3268"]), ratio: 1 },
    ],
  })
  setWorkspaceActiveStation("s:w-extract")
} else if (layoutParam === "s2links") {
  setWorkspaceTree({
    kind: "split",
    direction: "row",
    children: [
      { node: s2Tile(["s:w-extract", "workers"]), ratio: 1.3 },
      { node: s2Tile(["s:c-rank"]), ratio: 1 },
    ],
  })
  setWorkspaceActiveStation("s:c-rank")
} else if (layoutParam === "s2term") {
  setWorkspaceTree(s2Tile(["s:sh-zsh", "shells"]))
  setWorkspaceActiveStation("s:sh-zsh")
} else if (layoutParam === "requests") {
  setWorkspaceTree({ ...s2Tile(["workers"]), history: { entries: ["workers"], at: 0 } })
  setWorkspaceActiveStation("workers")
} else if (layoutParam === "m2home") {
  setWorkspaceTree(null)
  setWorkspaceActiveStation(null)
} else if (layoutParam === "m3prs" || layoutParam === "g5menu") {
  setWorkspaceTree({ ...s2Tile(["prs"]), history: { entries: ["prs"], at: 0 } })
  setWorkspaceActiveStation("prs")
} else if (layoutParam === "m4session" || layoutParam === "m5sheet" || layoutParam === "t1session" || layoutParam === "t3portrait") {
  setWorkspaceTree({ ...s2Tile(["s:w-extract", "workers"]), history: { entries: ["workers", "s:w-extract"], at: 1 } })
  setWorkspaceActiveStation("s:w-extract")
  if (layoutParam === "m4session") closeBoardWorkspace("w-extract")
} else if (layoutParam === "g19home") {
  setWorkspaceTree({ ...s2Tile(["p:home"]), history: { entries: ["p:home"], at: 0 } })
  setWorkspaceActiveStation("p:home")
} else if (layoutParam === "g2archive") {
  setWorkspaceTree({ ...s2Tile(["p:archive"]), history: { entries: ["p:archive"], at: 0 } })
  setWorkspaceActiveStation("p:archive")
} else if (layoutParam === "g3stations") {
  setWorkspaceTree({ ...s2Tile([settingsTab("stations")]), history: { entries: [settingsTab("stations")], at: 0 } })
  setWorkspaceActiveStation(settingsTab("stations"))
} else if (layoutParam === "g3configure") {
  setWorkspaceTree({ ...s2Tile([settingsTab("stations")]), history: { entries: [settingsTab("stations")], at: 0 } })
  setWorkspaceActiveStation(settingsTab("stations"))
} else if (layoutParam === "g3agents") {
  setWorkspaceTree({ ...s2Tile([settingsTab("agents")]), history: { entries: [settingsTab("agents")], at: 0 } })
  setWorkspaceActiveStation(settingsTab("agents"))
} else if (layoutParam === "g3settings") {
  setWorkspaceTree({ ...s2Tile(["p:settings"]), history: { entries: ["p:settings"], at: 0 } })
  setWorkspaceActiveStation("p:settings")
} else if (layoutParam === "g4desk") {
  setWorkspaceTree({ ...s2Tile(["d:prs/3075"]), history: { entries: ["prs", "d:prs/3075"], at: 1 } })
  setWorkspaceActiveStation("d:prs/3075")
} else if (layoutParam === "g4desk5172") {
  setWorkspaceTree({ ...s2Tile(["d:prs/5172"]), history: { entries: ["prs", "d:prs/5172"], at: 1 } })
  setWorkspaceActiveStation("d:prs/5172")
} else if (layoutParam === "g4desk5188") {
  setWorkspaceTree({ ...s2Tile(["d:prs/5188"]), history: { entries: ["prs", "d:prs/5188"], at: 1 } })
  setWorkspaceActiveStation("d:prs/5188")
} else if (layoutParam === "g4desk5185") {
  setWorkspaceTree({ ...s2Tile(["d:prs/5185"]), history: { entries: ["prs", "d:prs/5185"], at: 1 } })
  setWorkspaceActiveStation("d:prs/5185")
} else if (layoutParam === "g4desk5212") {
  setWorkspaceTree({ ...s2Tile(["d:prs/5212"]), history: { entries: ["prs", "d:prs/5212"], at: 1 } })
  setWorkspaceActiveStation("d:prs/5212")
} else if (layoutParam === "g4desk3473") {
  setWorkspaceTree({ ...s2Tile(["d:prs/3473"]), history: { entries: ["prs", "d:prs/3473"], at: 1 } })
  setWorkspaceActiveStation("d:prs/3473")
} else if (layoutParam === "x1workers") {
  setWorkspaceTree({ ...s2Tile(["d:workers/w-extract"]), history: { entries: ["workers", "d:workers/w-extract"], at: 1 } })
  setWorkspaceActiveStation("d:workers/w-extract")
} else if (layoutParam === "x2workersplit") {
  setWorkspaceTree({
    kind: "split",
    direction: "row",
    children: [
      { node: s2Tile(["d:workers/w-extract"]), ratio: 1 },
      { node: s2Tile(["workers"]), ratio: 1 },
    ],
  })
  setWorkspaceActiveStation("d:workers/w-extract")
} else if (layoutParam === "w1workflow") {
  setWorkspaceTree({ ...s2Tile(["d:workers/w-extract"]), history: { entries: ["workers", "d:workers/w-extract"], at: 1 } })
  setWorkspaceActiveStation("d:workers/w-extract")
} else if (layoutParam === "b1backlog") {
  setWorkspaceTree({ ...s2Tile(["backlog"]), history: { entries: ["backlog"], at: 0 } })
  setWorkspaceActiveStation("backlog")
} else if (layoutParam === "r1retro") {
  setWorkspaceTree({ ...s2Tile(["retrospective"]), history: { entries: ["retrospective"], at: 0 } })
  setWorkspaceActiveStation("retrospective")
} else if (layoutParam === "d1day") {
  setWorkspaceTree({ ...s2Tile(["day"]), history: { entries: ["day"], at: 0 } })
  setWorkspaceActiveStation("day")
} else if (layoutParam === "b2ticket") {
  setWorkspaceTree({ ...s2Tile(["d:backlog/THE-4335"]), history: { entries: ["backlog", "d:backlog/THE-4335"], at: 1 } })
  setWorkspaceActiveStation("d:backlog/THE-4335")
} else if (layoutParam === "b3refinement") {
  setWorkspaceTree({ ...s2Tile(["d:backlog/refinement"]), history: { entries: ["backlog", "d:backlog/refinement"], at: 1 } })
  setWorkspaceActiveStation("d:backlog/refinement")
} else if (layoutParam === "g6intake") {
  setWorkspaceTree({ ...s2Tile(["workers"]), history: { entries: ["workers"], at: 0 } })
  setWorkspaceActiveStation("workers")
} else if (layoutParam === "s2subagents") {
  setWorkspaceTree(s2Tile(["s:w-extract", "workers"]))
  setWorkspaceActiveStation("s:w-extract")
} else if (layoutParam === "s2main") {
  setWorkspaceTree({
    kind: "split",
    direction: "row",
    children: [
      { node: s2Tile(["s:w-extract", "workers"]), ratio: 1 },
      { node: s2Tile(["s:w-assess", "d:prs/3268"]), ratio: 1 },
    ],
  })
  setWorkspaceActiveStation("s:w-extract")
} else if (layoutParam === "s2stations") {
  setWorkspaceTree({
    kind: "split",
    direction: "row",
    children: [
      { node: s2Tile(["workers", "s:w-extract"]), ratio: 1.15 },
      { node: s2Tile(["prs", "d:prs/3075"]), ratio: 1 },
    ],
  })
  setWorkspaceActiveStation("workers")
} else if (layoutParam === "home") {
  setWorkspaceTree(null)
  setWorkspaceActiveStation(null)
} else if (layoutParam === "single") {
  setWorkspaceTree(
    stationIds.length === 0
      ? null
      : { kind: "tile", tabs: [...stationIds], active: stationIds[0]! },
  )
  setWorkspaceActiveStation(stationIds[0] ?? null)
} else if (layoutParam === "nested") {
  setWorkspaceTree(nestedTree(stationIds))
  setWorkspaceActiveStation(stationIds[0] ?? null)
}

const visualDirectories = [
  "/Users/brian/.config/tend/stations",
  "/Users/brian/Documents",
  "/Users/brian/dev",
  "/Users/brian/dev/project",
  "/Users/brian/dev/tend-work",
]

const ui = params.get("ui") ?? ""
if (ui === "rail") setRailFolded(true)
if (ui === "dock-tip") {
  const hover = (attempt: number) => {
    const icon = document.querySelector<HTMLElement>("[data-dock] button")
    if (icon !== null) {
      icon.parentElement?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }))
      icon.parentElement?.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }))
    }
    else if (attempt < 40) window.setTimeout(() => hover(attempt + 1), 50)
  }
  window.setTimeout(() => hover(0), 200)
}
const typed = params.get("typed") ?? ""
const typeIntoFocus = () => {
  const field = document.activeElement
  if (typed === "" || !(field instanceof HTMLInputElement)) return
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, typed)
  field.dispatchEvent(new Event("input", { bubbles: true }))
}
const PRESSED_BY_UI: Readonly<Record<string, string | RegExp>> = {
  "context-menu": "Context menu",
  cut: "Cut a block",
  north: "Add a north",
  "new-station": /^New station…$/,
  intake: /^(New worker|Open shell|Send a Toolwright|New plan)$/,
  "connect-calendar": /^Connect a calendar$/,
}
if (ui in PRESSED_BY_UI || ui.startsWith("press:")) {
  const verb = ui.startsWith("press:") ? ui.slice("press:".length) : null
  const label = verb ?? PRESSED_BY_UI[ui]
  const press = (attempt: number) => {
    const buttons = [...document.querySelectorAll<HTMLButtonElement>("button")]
    const button = buttons.find((each) =>
      verb !== null
        ? each.closest("[data-header-state]") !== null && each.textContent?.trim() === verb
        : typeof label === "string"
          ? each.getAttribute("aria-label") === label
          : label.test(each.textContent?.trim() ?? ""),
    )
    if (button !== undefined) {
      if (verb !== null) button.focus()
      button.click()
      window.setTimeout(typeIntoFocus, 50)
    } else if (attempt < 40) window.setTimeout(() => press(attempt + 1), 50)
  }
  window.setTimeout(() => press(0), 100)
}
const CARRIED_BY_UI: Readonly<Record<string, { readonly handle: string; readonly isDropped: boolean }>> = {
  carry: { handle: "", isDropped: false },
  stretch: { handle: " [data-edge='end']", isDropped: false },
  drop: { handle: "", isDropped: true },
}
const [carryVerb = "", carriedBlock = "", carriedPx = "0"] = ui.split(":")
if (carryVerb in CARRIED_BY_UI) {
  const { handle, isDropped } = CARRIED_BY_UI[carryVerb]!
  const pointer = (type: string, clientY: number) => new PointerEvent(type, { bubbles: true, button: 0, clientY, pointerId: 1 })
  const pick = (attempt: number) => {
    const target = document.querySelector<HTMLElement>(`[data-block="${carriedBlock}"]${handle}, [data-member="${carriedBlock}"]${handle || " [data-hand]"}`)
    if (target === null) {
      if (attempt < 60) window.setTimeout(() => pick(attempt + 1), 50)
      return
    }
    const box = target.getBoundingClientRect()
    const from = box.top + box.height / 2
    target.dispatchEvent(pointer("pointerdown", from))
    window.setTimeout(() => window.dispatchEvent(pointer("pointermove", from + Number(carriedPx))), 50)
    if (isDropped) window.setTimeout(() => window.dispatchEvent(pointer("pointerup", from + Number(carriedPx))), 150)
  }
  window.setTimeout(() => pick(0), 200)
}
const DAY_MORES: Readonly<Record<string, string>> = { header: 'button[aria-label="Context menu"]', "wrap-up": '[data-wrap-up] button[aria-label="More"]', doubled: '[data-doubled] button[aria-label="More"]' }
const isDaySettings = ui === "day-settings"
if (ui === "workers-settings") {
  const open = (attempt: number) => {
    const configure = [...document.querySelectorAll<HTMLButtonElement>("button")]
      .find((button) => button.textContent?.trim() === "Configure")
    if (configure !== undefined) configure.click()
    else if (attempt < 60) window.setTimeout(() => open(attempt + 1), 50)
  }
  window.setTimeout(() => open(0), 200)
}
const isProposalEdit = ui.startsWith("edit-proposal:")
if (ui.startsWith("more:") || isDaySettings || isProposalEdit) {
  const row = isDaySettings ? "header" : ui.slice(ui.indexOf(":") + 1)
  const open = (attempt: number) => {
    const more = document.querySelector<HTMLButtonElement>(DAY_MORES[row] ?? `[data-later-row="${row}"] button[aria-label="More"], [data-block="${row}"] button[aria-label="More"], [data-worker="${row}"] button[aria-label="More"], [data-proposal="${row}"] button[aria-label="More"]`)
    if (more === null) {
      if (attempt < 60) window.setTimeout(() => open(attempt + 1), 50)
      return
    }
    const box = more.getBoundingClientRect()
    more.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: box.left + box.width / 2, clientY: box.bottom }))
    if (isDaySettings) window.setTimeout(() => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === "Settings")?.click(), 100)
    if (isProposalEdit) window.setTimeout(() => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === "Edit")?.click(), 100)
  }
  window.setTimeout(() => open(0), 200)
}
const [logVerb = "", logArgument = ""] = ui.split(/:(.*)/s)
if (logVerb === "log" || logVerb === "log-more" || logVerb === "log-filter") {
  const then = (): void => {
    const more = document.querySelector<HTMLButtonElement>(`[data-log-line="${logArgument}"] button[aria-label="More"]`)
    if (logVerb === "log-more" && more !== null) {
      const box = more.getBoundingClientRect()
      more.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: box.left + box.width / 2, clientY: box.bottom }))
    }
    if (logVerb === "log-filter") [...document.querySelectorAll<HTMLElement>("[data-log] [role='radio']")].find((radio) => radio.textContent?.startsWith(logArgument))?.click()
  }
  const openLog = (attempt: number) => {
    const chevron = document.querySelector<HTMLButtonElement>("[data-log] button[aria-expanded]")
    if (chevron === null) {
      if (attempt < 60) window.setTimeout(() => openLog(attempt + 1), 50)
      return
    }
    if (chevron.getAttribute("aria-expanded") === "false") chevron.click()
    window.setTimeout(then, 100)
  }
  window.setTimeout(() => openLog(0), 200)
}
if (ui === "requests" || ui === "requests-full" || ui === "requests-refuse" || ui === "requests-refused") {
  const press = (attempt: number) => {
    const count = document.querySelector<HTMLButtonElement>("[data-request-count]")
    if (count !== null) { if (count.getAttribute("aria-expanded") !== "true") count.click() }
    else if (attempt < 60) window.setTimeout(() => press(attempt + 1), 50)
  }
  window.setTimeout(() => press(0), 150)
}
if (ui === "requests-full") {
  const expand = (attempt: number) => {
    const summary = document.querySelector<HTMLElement>('[data-request-full="input"] summary')
    if (summary !== null) summary.click()
    else if (attempt < 60) window.setTimeout(() => expand(attempt + 1), 50)
  }
  window.setTimeout(() => expand(0), 350)
}
if (ui === "requests-refuse" || ui === "requests-refused") {
  const refuse = (attempt: number) => {
    const row = document.querySelector<HTMLElement>('[data-request-list] [data-request-state="pending"]')
    const button = row === null ? null : [...row.querySelectorAll("button")].find((candidate) => candidate.textContent === "Refuse") ?? null
    if (button === null) {
      if (attempt < 60) window.setTimeout(() => refuse(attempt + 1), 50)
      return
    }
    button.click()
    window.setTimeout(() => {
      typeIntoFocus()
      if (ui === "requests-refused") {
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
      }
    }, 50)
  }
  window.setTimeout(() => refuse(0), 400)
}
if (ui.startsWith("menu:")) {
  const item = ui.slice("menu:".length)
  const pressItem = (attempt: number) => {
    const found = [...document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')].find((each) =>
      each.textContent?.trim().startsWith(item),
    )
    if (found !== undefined) found.click()
    else if (attempt < 40) window.setTimeout(() => pressItem(attempt + 1), 50)
  }
  const open = (attempt: number) => {
    const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => each.getAttribute("aria-label") === "Context menu",
    )
    if (button !== undefined) {
      button.click()
      pressItem(0)
    } else if (attempt < 40) window.setTimeout(() => open(attempt + 1), 50)
  }
  window.setTimeout(() => open(0), 100)
}
if (ui.startsWith("plan-open:")) {
  const title = ui.slice("plan-open:".length)
  const open = (attempt: number) => {
    const glyph = document.querySelector<HTMLButtonElement>(`[data-plan-node] button[aria-label="Open the ${title} brief"]`)
    if (glyph !== null) glyph.click()
    else if (attempt < 60) window.setTimeout(() => open(attempt + 1), 50)
  }
  window.setTimeout(() => open(0), 200)
}
if (layoutParam === "g3configure") {
  const press = (attempt: number) => {
    const button = document.querySelector<HTMLButtonElement>("[data-shipped-stations] button[aria-label='Configure Workers']")
    if (button !== null && !button.disabled) button.click()
    else if (attempt < 60) window.setTimeout(() => press(attempt + 1), 50)
  }
  window.setTimeout(() => press(0), 200)
}
if (layoutParam === "x1workers" || layoutParam === "x2workersplit") {
  const pressOne = (selector: string, then: () => void, attempt = 0) => {
    const button = document.querySelector<HTMLButtonElement>(selector)
    if (button !== null && !button.disabled) {
      button.click()
      window.setTimeout(then, 120)
    } else if (attempt < 60) window.setTimeout(() => pressOne(selector, then, attempt + 1), 60)
  }
  window.setTimeout(
    () =>
      pressOne('[data-desk-cue] button:not([aria-label]), [data-worker-desk] button[aria-label^="Reveal the agent\'s lines"]', () => {
        if (ui === "board") pressOne("[data-desk-board-door] button", () => {})
        else if (ui !== "cue") pressOne("[data-file-editor-bubble] button", () => {})
      }),
    300,
  )
}
const pastHome = layoutParam !== null && /^(m3prs|requests|m4session|m5sheet|g2archive|g3settings|g3agents|g3stations|g3configure|g4desk|g4desk3473|g5menu|g6intake|g19home|x1workers|x2workersplit|w1workflow|b1backlog|b2ticket|b3refinement|d1day|r1retro)$/.test(layoutParam)
const shellInitial: ShellProps["initial"] | undefined = ui.startsWith("palette")
  ? { palette: ui.slice("palette".length + 1), ...(pastHome ? { home: false } : {}) }
  : pastHome
    ? { home: false }
  : ui === "drag"
    ? {
        drop: {
          ghost: { label: "Assess Deadline Notifications Scope", x: 1110, y: 430 },
          target: { kind: "edge", path: [1], edge: "right", rect: { left: 845, top: 0, width: 595, height: 900 } },
        },
      }
    : undefined

if (layoutParam === "s2window") {
  createRendererRoot(rootElement!, browserRendererIO()).render(<DetachedBoardWindow client={client} windowId="win" />)
} else createRendererRoot(rootElement!, browserRendererIO()).render(
  <TendApp
    client={client}
    directorySuggestions={{
      suggest: async (prefix) =>
        visualDirectories.filter((directory) => directory.startsWith(prefix)),
    }}
    {...(shellInitial === undefined ? {} : { shellInitial })}
  />,
)
}
