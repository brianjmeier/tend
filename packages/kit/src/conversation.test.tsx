import "../../renderer/test-support/test-dom"
import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "../../renderer/test-support/render"
import { lazy } from "react"
import { Composer } from "./chat"
import { ConversationPart, DefaultConversationFooter, DefaultConversationInitialLoading, resolveConversationPresentation, type ConversationFooterProps } from "./conversation"

afterEach(cleanup)

const footer: ConversationFooterProps = {
  sessionId: "s", epoch: 1, phone: false, bare: false,
  modelValue: "provider/literal-model-id", effort: "high",
  chips: [{ label: "model", value: "Model name" }, { label: "effort", value: "high" }, { label: "context", value: "12k" }], statusLine: null,
  model: "Model name", level: "high", facts: ["12k · $0.03"], usage: null,
}

describe("public conversation presentation", () => {
  test("partial local overrides inherit owner parts, and null explicitly hides", () => {
    const Owner = () => <span>owner</span>
    const Local = () => <span>local</span>
    const resolved = resolveConversationPresentation({ Footer: Owner, Activity: Owner }, { Footer: Local, InitialLoading: null })
    expect(resolved.Footer).toBe(Local)
    expect(resolved.Activity).toBe(Owner)
    expect(resolved.InitialLoading).toBeNull()
    expect(resolveConversationPresentation({ Footer: Owner }, { Footer: undefined }).Footer).toBe(Owner)
    expect(resolveConversationPresentation({ ToolHeading: Owner }, { ToolHeading: Local }).ToolHeading).toBe(Local)
    expect(resolveConversationPresentation({ ToolHeading: Owner }, { ToolHeading: undefined }).ToolHeading).toBe(Owner)
    expect(resolveConversationPresentation({ ToolHeading: Owner }, { ToolHeading: null }).ToolHeading).toBeNull()
  })

  test("replacing a footer preserves the same editor and unsent words", () => {
    const view = render(<Composer model="" level="" footer={<DefaultConversationFooter {...footer} />} />)
    const editor = view.getByRole("textbox") as HTMLTextAreaElement
    fireEvent.input(editor, { target: { value: "unsent words" } })
    view.rerender(<Composer model="" level="" footer={<div>custom footer</div>} />)
    expect(view.getByRole("textbox") === editor).toBe(true)
    expect(editor.value).toBe("unsent words")
    expect(view.queryByText("12k · $0.03")).toBeNull()
    expect(view.getByText("custom footer")).toBeDefined()
    view.rerender(<Composer model="" level="" footer={null} />)
    expect(view.container.querySelector("[data-print-line]")).toBeNull()
  })

  test("the default phone footer retains model and thinking callbacks", () => {
    let model = 0, thinking = 0
    const view = render(<DefaultConversationFooter {...footer} phone onModel={() => model++} onLevel={() => thinking++} />)
    fireEvent.click(view.getByRole("button", { name: "Model name" }))
    fireEvent.click(view.getByRole("button", { name: "high" }))
    expect([model, thinking]).toEqual([1, 1])
    expect(view.getByText("12k · $0.03")).toBeDefined()
  })

  test("an exhausted limit shows the account, the kind and when it frees, with the provider's reason and what Tend does below it, on either line", () => {
    const now = Date.parse("2026-10-30T10:11:00Z")
    const limit = {
      window: "five_hour", resetsAt: "2026-10-30T11:20:00Z", utilization: 1, exhausted: true, detail: "Claude Code's five_hour limit is reached.",
      kind: "individual spend limit", reason: "You've hit your individual spend limit", account: "work", meanwhile: { kind: "held" as const, until: "2026-10-30T11:20:00Z" },
    }
    for (const phone of [false, true]) {
      const view = render(<DefaultConversationFooter {...footer} phone={phone} usage={{ limit, now, zone: "UTC" }} />)
      expect(view.getByText("work · individual spend limit · frees at 11:20")).toBeDefined()
      expect(view.getByText("You've hit your individual spend limit · held until then")).toBeDefined()
      cleanup()
    }
  })

  test("a signed-out agent reads as signed out, not as a limit", () => {
    const limit = { window: "signed_out", exhausted: true, detail: "Claude Code is signed out" }
    const view = render(<DefaultConversationFooter {...footer} usage={{ limit, now: 0, zone: "UTC" }} />)
    expect(view.getByText("Signed out").getAttribute("title")).toBe("Claude Code is signed out")
  })

  test("a warning reads quietly as the share used, and one with no share reads nothing", () => {
    const limit = { window: "seven_day", utilization: 0.82, exhausted: false, detail: "Claude Code's seven_day limit is 82% used." }
    const view = render(<DefaultConversationFooter {...footer} usage={{ limit, now: 0, zone: "UTC" }} />)
    expect(view.getByText("seven-day limit 82% used")).toBeDefined()
    view.rerender(<DefaultConversationFooter {...footer} usage={{ limit: { window: "seven_day", exhausted: false, detail: "reported" }, now: 0, zone: "UTC" }} />)
    expect(view.container.querySelector("[data-usage-limit]")).toBeNull()
  })

  test("no limit draws no mark", () => {
    const view = render(<DefaultConversationFooter {...footer} />)
    expect(view.container.querySelector("[data-usage-limit]")).toBeNull()
  })

  test("the default initial loading component keeps one accessible status", () => {
    const view = render(<DefaultConversationInitialLoading sessionId="s" epoch={null} />)
    expect(view.getAllByRole("status").length).toBe(1)
    expect(view.getByRole("status", { name: "Loading" })).toBeDefined()
  })

  test("a lazy authored part cannot suspend the composer while it loads", () => {
    const Pending = lazy(() => new Promise<{ default: () => React.ReactNode }>(() => {}))
    const view = render(<><input defaultValue="kept" /><ConversationPart component={Pending} facts={{}} fallback={<span>default footer</span>} label="footer" /></>)
    expect(view.getByRole("textbox")).toBeDefined()
    expect(view.getByText("default footer")).toBeDefined()
  })

  test("a failed authored part falls back without replacing its sibling editor and a new part recovers", () => {
    const Broken = () => { throw new Error("authored footer failed") }
    const Healthy = () => <span>new footer</span>
    const view = render(<><input defaultValue="kept" /><ConversationPart component={Broken} facts={{}} fallback={<span>default footer</span>} label="footer" /></>)
    const editor = view.getByRole("textbox")
    expect(view.getByText("default footer")).toBeDefined()
    view.rerender(<><input defaultValue="kept" /><ConversationPart component={Healthy} facts={{}} fallback={<span>default footer</span>} label="footer" /></>)
    expect(view.getByText("new footer")).toBeDefined()
    expect(view.getByRole("textbox") === editor).toBe(true)
  })
})

test("tool body selection inherits explicitly and null hides only its slot", () => {
  const Body = () => <span>selected tool</span>
  expect(resolveConversationPresentation({ ToolBody: Body }).ToolBody).toBe(Body)
  expect(resolveConversationPresentation({ ToolBody: Body }, { ToolBody: null }).ToolBody).toBeNull()
})
