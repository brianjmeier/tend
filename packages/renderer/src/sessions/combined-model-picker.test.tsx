import { setScreenWidth } from "../../test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react"
import { useState } from "react"
import type { ConversationProgramsAnswer } from "../../../tend/src/index"
import { CombinedModelPicker } from "./combined-model-picker"
import type { ModelChoice } from "./use-chat"

afterEach(() => { cleanup(); setScreenWidth(1440) })

const programs: ConversationProgramsAnswer = {
  currentProgram: "pi",
  programs: [
    { id: "pi", label: "Pi", state: "ready", available: true },
    { id: "claude-code", label: "Claude Code", state: "ready", available: true },
  ],
}
const rows: ModelChoice[] = [
  { value: "litellm/fireworks/global/deepseek-v4-1-flash", provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.22, output: 0.66 } },
  { value: "litellm/venice/us/deepseek-v4-1-flash", provider: "litellm", id: "venice/us/deepseek-v4-1-flash", name: "DeepSeek V4.1 Flash", cost: { input: 0.375, output: 1.5 } },
]

function mount(overrides: Partial<Parameters<typeof CombinedModelPicker>[0]> = {}) {
  const calls: unknown[] = []
  const props: Parameters<typeof CombinedModelPicker>[0] = {
    sessionId: "s1", face: { program: "pi", label: "Pi" }, active: true, busy: false,
    open: true, onOpenChange: () => {}, modelName: null, currentModel: null,
    rows, defaultKey: null, onModel: choice => { calls.push(["model", choice.value]) },
    onDefault: choice => { calls.push(["default", choice?.value ?? null]) }, loadPrograms: async () => programs,
    loadCatalog: async program => ({ status: "unavailable", sourceProgram: program, models: { models: [] } }),
    onProgramModel: async (program, choice) => { calls.push(["program-model", program, choice.value]); return true },
    onProgramDefault: async program => { calls.push(["program-default", program]); return true },
    ...overrides,
  }
  return { ...render(<CombinedModelPicker {...props} />), calls, props }
}

test("one trigger opens the catalog even when the resting worker has no model name", async () => {
  const openings: boolean[] = []
  const view = mount({ open: false, rows: [], onOpenChange: open => { openings.push(open) } })
  const trigger = view.getByRole("button", { name: /Provider and model: Pi, choose model/i })
  expect(trigger.getAttribute("aria-haspopup")).toBe("dialog")
  fireEvent.click(trigger)
  expect(openings).toEqual([true])
  expect(view.calls).toEqual([])
})

test("tabs and search browse without configuring the running program", async () => {
  const view = mount()
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  const claude = await within(dialog).findByRole("tab", { name: "Claude Code" })
  const pi = within(dialog).getByRole("tab", { name: "Pi" })
  expect(claude.tabIndex).toBe(-1)
  pi.focus()
  fireEvent.keyDown(pi, { key: "ArrowDown" })
  expect(claude.getAttribute("aria-selected")).toBe("true")
  expect(document.activeElement).toBe(claude)
  expect(within(dialog).queryByRole("menuitemradio", { name: /DeepSeek/ })).toBeNull()
  expect(view.calls).toEqual([])
  fireEvent.click(pi)
  fireEvent.change(within(dialog).getByRole("searchbox", { name: "Search models" }), { target: { value: "venice" } })
  expect(within(dialog).getAllByRole("menuitemradio", { name: /DeepSeek/ })).toHaveLength(1)
  expect(within(dialog).getByRole("menuitemradio", { name: /DeepSeek/ }).textContent).toContain("$0.375 in · $1.5 out / 1M")
  expect(view.calls).toEqual([])
})

test("duplicate names keep route and input/output cost, and choose one exact route", async () => {
  const view = mount()
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  await within(dialog).findByRole("tab", { name: "Pi" })
  const choices = within(dialog).getAllByRole("menuitemradio", { name: /DeepSeek/ })
  expect(choices.map(choice => choice.textContent)).toEqual([
    "DeepSeek V4.1 Flashlitellm/fireworks/global$0.22 in · $0.66 out / 1M",
    "DeepSeek V4.1 Flashlitellm/venice/us$0.375 in · $1.5 out / 1M",
  ])
  fireEvent.click(choices[1]!)
  expect(view.calls).toEqual([["model", rows[1]!.value]])
})

test("an active turn permits one exact current-program model choice but no program switch", async () => {
  const view = mount({ busy: true, open: false, onOpenChange: () => {} })
  const trigger = view.getByRole("button", { name: /Provider and model: Pi/ }) as HTMLButtonElement
  expect(trigger.disabled).toBe(false)
  fireEvent.click(trigger)
  view.rerender(<CombinedModelPicker {...view.props} busy open onOpenChange={() => {}} />)
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  expect(within(dialog).getByRole("menu", { name: "Model" }).textContent).toContain("next turn")
  const choice = within(dialog).getAllByRole("menuitemradio", { name: /DeepSeek/ })[1]!
  fireEvent.click(choice)
  fireEvent.click(choice)
  expect(view.calls).toEqual([["model", rows[1]!.value]])
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  const fallback = await within(dialog).findByRole("button", { name: "Use Claude Code default model" }) as HTMLButtonElement
  expect(fallback.disabled).toBe(true)
  fireEvent.click(fallback)
  expect(view.calls).toEqual([["model", rows[1]!.value]])
})

test("a target catalog stays inspectable but cannot switch programs during an active turn", async () => {
  const view = mount({ busy: true, loadCatalog: async () => ({ status: "ok", sourceProgram: "claude-code", models: { models: [{ value: "sonnet", label: "Sonnet 5" }] } }) })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  const choice = await within(dialog).findByRole("menuitemradio", { name: /Sonnet 5/ })
  expect(choice.getAttribute("aria-disabled")).toBe("true")
  expect(dialog.textContent).toContain("Change programs after the current turn finishes")
  fireEvent.click(choice)
  expect(view.calls).toEqual([])
  view.rerender(<CombinedModelPicker {...view.props} busy={false} />)
  fireEvent.click(choice)
  await waitFor(() => expect(view.calls).toEqual([["program-model", "claude-code", "sonnet"]]))
})

test("a pending answer keeps the picker closed", () => {
  const view = mount({ busy: true, blocked: true, open: true })
  expect(view.queryByRole("dialog", { name: "Provider and model" })).toBeNull()
  expect((view.getByRole("button", { name: /Provider and model: Pi/ }) as HTMLButtonElement).disabled).toBe(true)
})

test("a stale nonselectable catalog remains visible and cannot configure", async () => {
  const view = mount({ disabled: true, note: "Catalog too old to select" })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  await within(dialog).findByRole("tab", { name: "Pi" })
  expect(within(dialog).getByRole("status").textContent).toContain("too old")
  const choice = within(dialog).getAllByRole("menuitemradio", { name: /DeepSeek/ })[0]!
  expect(choice.getAttribute("aria-disabled")).toBe("true")
  fireEvent.click(choice)
  expect(view.calls).toEqual([])
})

test("a target model choice makes one atomic program/model call after browse", async () => {
  const view = mount({ loadCatalog: async () => ({ status: "ok", sourceProgram: "claude-code", models: { models: [
    { value: "sonnet", label: "Sonnet 5", cost: { input: 3, output: 15 } },
    { value: "litellm/fireworks/global/deepseek-v4-1-flash", label: "DeepSeek V4.1 Flash", provider: "litellm", id: "fireworks/global/deepseek-v4-1-flash", cost: { input: 0.22, output: 0.66 } },
  ] } }) })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  expect(view.calls).toEqual([])
  const current = within(dialog).getByRole("tab", { name: "Pi" })
  expect(current.getAttribute("aria-description")).toBe("Current program")
  expect(within(current).getByTitle("Current program")).toBeDefined()
  const choice = await within(dialog).findByRole("menuitemradio", { name: /Sonnet 5/ })
  expect(choice.textContent).toContain("sonnet")
  expect(choice.textContent).toContain("$3 in · $15 out / 1M")
  const routed = within(dialog).getByRole("menuitemradio", { name: /DeepSeek V4.1 Flash/ })
  expect(routed.textContent).toContain("litellm/fireworks/global")
  expect(routed.textContent).toContain("$0.22 in · $0.66 out / 1M")
  fireEvent.click(choice)
  await waitFor(() => expect(view.calls).toEqual([["program-model", "claude-code", "sonnet"]]))
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Sonnet 5" })).toBeDefined()
})

test("a refused atomic choice keeps the current program and model", async () => {
  const attempts: unknown[] = []
  const view = mount({ modelName: "Kimi K3", loadCatalog: async () => ({ status: "ok", sourceProgram: "claude-code", models: { models: [{ provider: "anthropic", id: "claude-sonnet-5", name: "Sonnet 5" }] } }), onProgramModel: async (program, choice) => { attempts.push([program, choice.value]); return false }, failureReason: () => "Revive this conversation before choosing a model on another program." })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  fireEvent.click(await within(dialog).findByRole("menuitemradio", { name: /Sonnet 5/ }))
  await waitFor(() => expect(within(dialog).getByRole("status").textContent).toContain("Revive this conversation"))
  expect(attempts).toEqual([["claude-code", "anthropic/claude-sonnet-5"]])
  expect(view.getByRole("button", { name: /Provider and model: Pi, Kimi K3/i })).toBeDefined()
  expect(view.calls).toEqual([])
})

test("a late target catalog cannot paint after browsing back", async () => {
  let release: (value: unknown) => void = () => {}
  const view = mount({ loadCatalog: async () => new Promise(resolve => { release = resolve }) })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  const claude = await within(dialog).findByRole("tab", { name: "Claude Code" })
  fireEvent.click(claude)
  await waitFor(() => expect(dialog.textContent).toContain("Loading models"))
  fireEvent.click(within(dialog).getByRole("tab", { name: "Pi" }))
  await act(async () => { release({ status: "ok", sourceProgram: "claude-code", models: { models: [{ provider: "anthropic", id: "claude-sonnet-5", name: "Sonnet 5" }] } }) })
  expect(within(dialog).queryByRole("menuitemradio", { name: /Sonnet 5/ })).toBeNull()
  expect(view.calls).toEqual([])
})

test("a target catalog marked too old stays visible but cannot switch", async () => {
  const view = mount({ loadCatalog: async () => ({ status: "ok", sourceProgram: "claude-code", models: { models: [{ provider: "anthropic", id: "claude-sonnet-5", name: "Sonnet 5" }], catalog: { updatedAt: "2026-09-25T18:00:00.000Z", stale: true, selectable: false } } }) })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  const row = await within(dialog).findByRole("menuitemradio", { name: /Sonnet 5/ })
  expect(row.getAttribute("aria-disabled")).toBe("true")
  expect(dialog.textContent).toContain("too old to select")
  fireEvent.click(row)
  expect(view.calls).toEqual([])
})

test("only the current program tab can change the context default", async () => {
  const view = mount({ loadCatalog: async () => ({ status: "ok", sourceProgram: "claude-code", models: { models: [{ provider: "anthropic", id: "claude-sonnet-5", name: "Sonnet 5" }] } }) })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(within(dialog).getByRole("button", { name: /Make DeepSeek V4.1 Flash \(litellm\/venice\/us\) the context's default/ }))
  expect(view.calls).toEqual([["default", rows[1]!.value]])
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  await within(dialog).findByRole("menuitemradio", { name: /Sonnet 5/ })
  expect(within(dialog).queryByRole("button", { name: /context's default/ })).toBeNull()
  expect(view.calls).toEqual([["default", rows[1]!.value]])
})

test.each([
  ["unavailable", { status: "unavailable", sourceProgram: "claude-code", models: { models: [] } }],
  ["wrong source", { status: "ok", sourceProgram: "pi", models: { models: [{ provider: "anthropic", id: "claude-sonnet-5", name: "Sonnet 5" }] } }],
])("a %s target catalog offers no model choice", async (_case, answer) => {
  const view = mount({ loadCatalog: async () => answer })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  await waitFor(() => expect(dialog.textContent).toContain("Model catalog unavailable"))
  expect(view.calls).toEqual([])
  expect(within(dialog).queryByRole("menuitemradio")).toBeNull()
})

test("an unavailable catalog offers one explicit default-model switch and browsing stays read-only", async () => {
  const view = mount({ modelName: "Kimi K3" })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  const fallback = await within(dialog).findByRole("button", { name: "Use Claude Code default model" })
  expect(view.calls).toEqual([])
  fireEvent.click(fallback)
  await waitFor(() => expect(view.calls).toEqual([["program-default", "claude-code"]]))
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Default model" })).toBeDefined()
})

test("a default-model switch refusal prints the controller's exact reason and keeps Pi", async () => {
  const attempts: string[] = []
  const view = mount({ modelName: "Kimi K3", onProgramDefault: async program => { attempts.push(program); return false }, failureReason: () => "Claude Code is not signed in." })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  fireEvent.click(await within(dialog).findByRole("button", { name: "Use Claude Code default model" }))
  await waitFor(() => expect(within(dialog).getByRole("status").textContent).toBe("Claude Code is not signed in."))
  expect(attempts).toEqual(["claude-code"])
  expect(view.getByRole("button", { name: "Provider and model: Pi, Kimi K3" })).toBeDefined()
})

test("the default-model switch ignores repeated presses until its one configure settles", async () => {
  let release: (accepted: boolean) => void = () => {}
  const attempts: string[] = []
  const view = mount({ onProgramDefault: program => { attempts.push(program); return new Promise(resolve => { release = resolve }) } })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  const fallback = await within(dialog).findByRole("button", { name: "Use Claude Code default model" })
  fireEvent.click(fallback)
  fireEvent.click(fallback)
  expect(attempts).toEqual(["claude-code"])
  await act(async () => { release(true) })
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Default model" })).toBeDefined()
})

test("an authoritative face and model that arrive before configure resolves win over the optimistic label", async () => {
  let release: (accepted: boolean) => void = () => {}
  const view = mount({ modelName: "Kimi K3", currentModel: "kimi", onProgramDefault: () => new Promise(resolve => { release = resolve }) })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  fireEvent.click(await within(dialog).findByRole("button", { name: "Use Claude Code default model" }))
  const face = { program: "claude-code", label: "Claude Code" }
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Sonnet 5" currentModel="sonnet" />)
  await act(async () => { release(true) })
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Sonnet 5" })).toBeDefined()
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Opus 5" currentModel="opus" />)
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Opus 5" })).toBeDefined()
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Kimi K3" currentModel="kimi" />)
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Kimi K3" })).toBeDefined()
})

test("an optimistic label stays through a program-only face update, then yields to its model facts", async () => {
  let release: (accepted: boolean) => void = () => {}
  const view = mount({ modelName: "Kimi K3", currentModel: "kimi", onProgramDefault: () => new Promise(resolve => { release = resolve }) })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  fireEvent.click(await within(dialog).findByRole("button", { name: "Use Claude Code default model" }))
  await act(async () => { release(true) })
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Default model" })).toBeDefined()
  const face = { program: "claude-code", label: "Claude Code" }
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Kimi K3" currentModel="kimi" />)
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Default model" })).toBeDefined()
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Sonnet 5" currentModel="sonnet" />)
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Sonnet 5" })).toBeDefined()
})

test("a same-label target model value arriving before configure resolves is authoritative", async () => {
  let release: (accepted: boolean) => void = () => {}
  const view = mount({ modelName: "Kimi K3", currentModel: "pi/kimi", onProgramDefault: () => new Promise(resolve => { release = resolve }) })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  fireEvent.click(await within(dialog).findByRole("button", { name: "Use Claude Code default model" }))
  const face = { program: "claude-code", label: "Claude Code" }
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Kimi K3" currentModel="claude/kimi" />)
  await act(async () => { release(true) })
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Kimi K3" })).toBeDefined()
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Opus 5" currentModel="opus" />)
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Opus 5" })).toBeDefined()
})

test("a same-label target model value arriving after configure retires Default model", async () => {
  let release: (accepted: boolean) => void = () => {}
  const view = mount({ modelName: "Kimi K3", currentModel: "pi/kimi", onProgramDefault: () => new Promise(resolve => { release = resolve }) })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  fireEvent.click(await within(dialog).findByRole("button", { name: "Use Claude Code default model" }))
  await act(async () => { release(true) })
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Default model" })).toBeDefined()
  const face = { program: "claude-code", label: "Claude Code" }
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Kimi K3" currentModel="pi/kimi" />)
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Default model" })).toBeDefined()
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Kimi K3" currentModel="claude/kimi" />)
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Kimi K3" })).toBeDefined()
  view.rerender(<CombinedModelPicker {...view.props} face={face} modelName="Opus 5" currentModel="opus" />)
  expect(view.getByRole("button", { name: "Provider and model: Claude Code, Opus 5" })).toBeDefined()
})

test("browsing back during a target switch cannot submit a current model or context default", async () => {
  let release: (accepted: boolean) => void = () => {}
  const attempts: string[] = []
  const view = mount({ onProgramDefault: program => { attempts.push(program); return new Promise(resolve => { release = resolve }) } })
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  fireEvent.click(await within(dialog).findByRole("tab", { name: "Claude Code" }))
  fireEvent.click(await within(dialog).findByRole("button", { name: "Use Claude Code default model" }))
  fireEvent.click(within(dialog).getByRole("tab", { name: "Pi" }))
  const model = within(dialog).getAllByRole("menuitemradio", { name: /DeepSeek/ })[0]!
  const star = within(dialog).getAllByRole("button", { name: /context's default/ })[0]!
  expect(model.getAttribute("aria-disabled")).toBe("true")
  expect(star.getAttribute("aria-disabled")).toBe("true")
  fireEvent.click(model)
  fireEvent.click(star)
  expect(attempts).toEqual(["claude-code"])
  expect(view.calls).toEqual([])
  await act(async () => { release(true) })
})

test("the mounted dialog owns focus, traps Tab, and restores the opener", async () => {
  const Controlled = () => {
    const [open, setOpen] = useState(false)
    return <CombinedModelPicker sessionId="focus" face={{ program: "pi", label: "Pi" }} active busy={false} open={open} onOpenChange={setOpen} modelName={null} currentModel={null} rows={rows} defaultKey={null} onModel={() => {}} onDefault={() => {}} loadPrograms={async () => programs} loadCatalog={async () => ({ status: "unavailable", sourceProgram: "claude-code", models: { models: [] } })} onProgramModel={async () => true} onProgramDefault={async () => true} />
  }
  const view = render(<Controlled />)
  const trigger = view.getByRole("button", { name: /Provider and model:/ })
  trigger.focus()
  fireEvent.click(trigger)
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  expect(document.activeElement).toBe(within(dialog).getByRole("tab", { name: "Pi" }))
  const last = within(dialog).getAllByRole("button").at(-1)!
  last.focus()
  fireEvent.keyDown(last, { key: "Tab" })
  expect(document.activeElement).toBe(within(dialog).getByRole("tab", { name: "Pi" }))
  fireEvent.keyDown(dialog, { key: "Escape" })
  await waitFor(() => expect(view.queryByRole("dialog", { name: "Provider and model" })).toBeNull())
  expect(document.activeElement).toBe(trigger)
})

test("the phone dialog fits the viewport and keeps touch-sized tabs and search", async () => {
  setScreenWidth(390)
  const view = mount()
  const dialog = view.getByRole("dialog", { name: "Provider and model" })
  expect(dialog.className).toContain("calc(100vw-24px)")
  const tab = await within(dialog).findByRole("tab", { name: "Pi" })
  expect(tab.className).toContain("phone:min-h-11")
  expect(within(dialog).getByRole("searchbox", { name: "Search models" }).className).toContain("phone:h-11")
})
