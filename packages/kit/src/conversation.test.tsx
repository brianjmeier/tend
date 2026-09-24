import "../../renderer/test-support/test-dom"
import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { lazy } from "react"
import { Composer } from "./chat"
import { ConversationPart, DefaultConversationFooter, DefaultConversationInitialLoading, resolveConversationPresentation, type ConversationFooterProps } from "./conversation"

afterEach(cleanup)

const footer: ConversationFooterProps = {
  sessionId: "s", epoch: 1, phone: false, bare: false,
  modelValue: "provider/literal-model-id", effort: "high",
  chips: [{ label: "model", value: "Model name" }, { label: "effort", value: "high" }, { label: "context", value: "12k" }], statusLine: null,
  model: "Model name", level: "high", facts: ["12k · $0.03"],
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
