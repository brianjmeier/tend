/**
 * The composer's foot: the model and thinking controls are Tend's own menu,
 * hung above the composer; the print line under the card carries pi's
 * state word and the facts; a resting session's controls are facts.
 */

import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, within } from "@testing-library/react"

import type { ChatModel } from "./chat-session"
import { ChatComposer, type ModelChoice } from "./ChatComposer"

afterEach(cleanup)

const MODELS: ModelChoice[] = [
  { id: "openai/us/gpt-5.6-sol", name: "GPT-5.6 Sol (litellm)", provider: "litellm" },
  { id: "openai/us/gpt-5.6-luna", name: "GPT-5.6 Luna (litellm)", provider: "litellm" },
  { id: "gemini-3-pro", name: "Gemini 3 Pro", provider: "google-vertex" },
]

const LEVELS = ["off", "low", "medium", "high", "xhigh"]

const model = (overrides: Partial<ChatModel> = {}): ChatModel => ({
  connection: "live",
  status: "idle",
  epoch: 1,
  modelName: "GPT-5.6 Sol (litellm)",
  thinkingLevel: "high",
  stats: {
    contextTokens: 38_200,
    contextWindow: 1_050_000,
    contextPercent: 4,
    cost: 0.12,
    cacheHitPercent: null,
  },
  entries: [],
  live: null,
  queue: { steering: [], followUp: [] },
  pendingRequests: [],
  answered: [],
  statusLines: [],
  exit: null,
  notices: [],
  ...overrides,
})

const mount = ({
  alive = true,
  resting = false,
  chat = model(),
}: { alive?: boolean; resting?: boolean; chat?: ChatModel } = {}) => {
  const chosen: { models: ModelChoice[]; levels: string[]; cycled: string[] } = {
    models: [],
    levels: [],
    cycled: [],
  }
  const view = render(
    <ChatComposer
      model={chat}
      sessionId="sess-1"
      commands={[]}
      resting={resting}
      waking={false}
      alive={alive}
      models={MODELS}
      levels={LEVELS}
      onPrompt={async () => {}}
      onFollowUp={async () => {}}
      onAbort={() => {}}
      onCycleModel={() => chosen.cycled.push("model")}
      onCycleThinking={() => chosen.cycled.push("thinking")}
      onChooseModel={(choice) => chosen.models.push(choice)}
      onChooseThinking={(level) => chosen.levels.push(level)}
      onNotice={() => {}}
    />,
  )
  return { ...view, chosen }
}

describe("the model control", () => {
  test("is Tend's own menu, grouped by provider, with the current model marked", () => {
    const it = mount()
    expect(document.querySelector("select")).toBeNull()

    const control = it.getByRole("button", { name: "Model" })
    expect(control.textContent).toContain("GPT-5.6 Sol (litellm)")
    fireEvent.click(control)

    const menu = within(document.body).getByRole("menu", { name: "Model" })
    expect(menu.classList.contains("workspace-tab-picker")).toBe(true)
    expect(
      [...menu.querySelectorAll(".chat-menu__heading")].map((h) => h.textContent),
    ).toEqual(["litellm", "google-vertex"])
    const rows = within(menu).getAllByRole("menuitemradio")
    expect(rows.map((row) => row.getAttribute("aria-checked"))).toEqual(["true", "false", "false"])

    fireEvent.click(rows[2]!)
    expect(it.chosen.models).toEqual([MODELS[2]])
    expect(within(document.body).queryByRole("menu")).toBeNull()
  })

  test("Esc closes the menu without reaching the panel", () => {
    const it = mount()
    fireEvent.click(it.getByRole("button", { name: "Model" }))
    const menu = within(document.body).getByRole("menu", { name: "Model" })
    const escape = fireEvent.keyDown(within(menu).getAllByRole("menuitemradio")[0]!, {
      key: "Escape",
    })
    /* fireEvent answers false when a handler preventDefault'ed */
    expect(escape).toBe(false)
    expect(within(document.body).queryByRole("menu")).toBeNull()
    expect(it.chosen.models).toEqual([])
    /* and the hand is back on the control it came from */
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Model")
  })

  test("opens with focus on the chosen row, and the arrows walk the rows", () => {
    const it = mount()
    fireEvent.click(it.getByRole("button", { name: "Model" }))
    const menu = within(document.body).getByRole("menu", { name: "Model" })
    const rows = within(menu).getAllByRole("menuitemradio")
    const focused = () => document.activeElement?.textContent
    expect(focused()).toBe("GPT-5.6 Sol (litellm)✓")
    fireEvent.keyDown(rows[0]!, { key: "ArrowDown" })
    expect(focused()).toBe("GPT-5.6 Luna (litellm)")
    fireEvent.keyDown(rows[1]!, { key: "ArrowUp" })
    expect(focused()).toBe("GPT-5.6 Sol (litellm)✓")
    fireEvent.keyDown(rows[0]!, { key: "ArrowUp" })
    expect(focused()).toBe("Gemini 3 Pro")
  })
})

describe("the thinking control", () => {
  test("is a chip; clicking it opens a slider with one stop per level, where the menu would hang", () => {
    const it = mount()
    const chip = it.getByRole("button", { name: "Thinking level" })
    expect(chip.textContent).toBe("high")
    expect(within(document.body).queryByRole("slider")).toBeNull()

    fireEvent.click(chip)
    const pop = within(document.body).getByRole("menu", { name: "Thinking level" })
    expect(pop.classList.contains("workspace-tab-picker")).toBe(true)
    const slider = within(pop).getByRole("slider", { name: "Thinking level" }) as HTMLInputElement
    expect(slider.min).toBe("0")
    expect(slider.max).toBe("4")
    expect(slider.value).toBe("3")
    expect(slider.getAttribute("aria-valuetext")).toBe("high")
    expect(document.activeElement).toBe(slider)
    expect(
      [...pop.querySelectorAll(".chat-effort__levels span")].map((s) => s.textContent),
    ).toEqual(["off", "low", "medium", "high", "xhigh"])

    fireEvent.input(slider, { target: { value: "4" } })
    expect(it.chosen.levels).toEqual(["xhigh"])
  })

  test("Esc closes the slider without reaching the panel, focus back on the chip", () => {
    const it = mount()
    fireEvent.click(it.getByRole("button", { name: "Thinking level" }))
    const slider = within(document.body).getByRole("slider", { name: "Thinking level" })
    expect(fireEvent.keyDown(slider, { key: "Escape" })).toBe(false)
    expect(within(document.body).queryByRole("menu")).toBeNull()
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Thinking level")
  })

  test("a resting session's level is a fact, not a control", () => {
    const it = mount({ alive: false, resting: true, chat: model({ status: "exited" }) })
    expect(it.queryByRole("button", { name: "Thinking level" })).toBeNull()
  })
})

describe("the foot's facts", () => {
  test("print context, cost, and the status word on the line under the card", () => {
    const it = mount()
    expect(it.container.querySelector(".chat-composer__facts")?.textContent).toBe(
      "ctx 38k · 4% · $0.12",
    )
    const status = it.container.querySelector(".chat-composer__status")
    expect(status?.textContent).toBe("settled")
    expect(status?.getAttribute("data-status")).toBe("idle")
  })

  test("a resting session's model and level are facts, and its status says so", () => {
    const it = mount({ alive: false, resting: true, chat: model({ status: "exited" }) })
    expect(it.queryByRole("button", { name: "Model" })).toBeNull()
    expect(it.queryByRole("button", { name: "Thinking level" })).toBeNull()
    expect(
      [...it.container.querySelectorAll(".chat-composer__fact")].map((f) => f.textContent),
    ).toEqual(["GPT-5.6 Sol (litellm)", "high"])
    expect(it.container.querySelector(".chat-composer__status")?.textContent).toBe("resting")
    expect(it.getByRole("button", { name: "Wake & send" })).toBeDefined()
  })

  test("an extension's status line is a print fact; the status word stays pi's own", () => {
    const it = mount({
      chat: model({ statusLines: ["LSP Inactive", "🔌 MCP: 3 servers enabled"] }),
    })
    expect(
      [...it.container.querySelectorAll(".chat-composer__fact--extension")].map((f) => f.textContent),
    ).toEqual(["LSP Inactive", "🔌 MCP: 3 servers enabled"])
    expect(it.container.querySelector(".chat-composer__status")?.textContent).toBe("settled")
  })
})
