import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { PiConversationToolBody } from "../../../../examples/ui/conversation-pi"
import { AnnotationContext, annotationText } from "../chat/DiffAnnotation"
import type { ChatEntry } from "../chat/chat-session"
import { installExternalLinkPort } from "../platform/external-links"
import { ContentContext, ToolPresentationContext, Entry, LEAF_PHRASES, TailLoader, type ContentPort } from "./Transcript"

afterEach(() => {
  cleanup()
  installExternalLinkPort()
})

describe("the leaf's calm working words", () => {
  test("compaction prints its actual progress instead of a rotating working phrase", () => {
    const view = render(<TailLoader word="compacting" />)
    expect(view.getByText("Compacting…")).toBeDefined()
    expect(view.getByRole("status", { name: "compacting" })).toBeDefined()
    expect(view.queryByText("Tending")).toBeNull()
  })
  test("keeps twenty capitalized phrases, including Tending and never the rejected line", () => {
    expect(LEAF_PHRASES).toHaveLength(20)
    expect(new Set(LEAF_PHRASES).size).toBe(20)
    expect(LEAF_PHRASES).toContain("Tending")
    expect(LEAF_PHRASES).not.toContain("Listening for the answer")
    expect(LEAF_PHRASES.every((phrase) => /^[A-Z]/.test(phrase))).toBe(true)
  })

  test("rotates to another phrase without changing the leaf's accessible state", async () => {
    const view = render(<TailLoader word="working" random={() => 0} rotateEveryMs={100} />)

    expect(view.getByText("Tending")).toBeDefined()
    expect(view.getByRole("status", { name: "working" })).toBeDefined()

    await waitFor(() => expect(view.getByText("Meditating")).toBeDefined())
    expect(view.getByRole("status", { name: "working" })).toBeDefined()
  })
})

describe("an aborted turn (ledger 191, h8)", () => {
  test("prints one muted 'aborted' row — never a red heading, never pi's sentence", () => {
    const view = render(
      <Entry
        entry={{
          kind: "assistant",
          key: "a1",
          textParts: ["partway"],
          thinkingParts: [],
          tools: [],
          stopReason: "aborted",
          errorMessage: "Request was aborted",
          model: null,
        }}
      />,
    )
    expect(view.queryByText("Request was aborted")).toBeNull()
    expect(view.container.querySelector(".text-red")).toBeNull()
    const rows = view.getAllByText(/aborted/)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.textContent).toBe("aborted")
    expect(rows[0]!.className).toContain("text-muted")
    expect(rows[0]!.className).toContain("text-meta")
  })

  test("a turn that failed for another reason keeps its words", () => {
    const view = render(
      <Entry entry={{ kind: "assistant", key: "a2", textParts: [], thinkingParts: [], tools: [], stopReason: "error", errorMessage: "rate limited", model: null }} />,
    )
    expect(view.getByText("rate limited")).toBeDefined()
    expect(view.queryByText("aborted")).toBeNull()
  })
})

/* WC-04: mail is agent-to-agent coordination. It rides the transcript as
   words because words are how an agent hears anything, but a reader must
   never take it for the person in this conversation speaking. */
describe("delivered coordination prints as Messages", () => {
  test("it keeps its sender and separate presentation", () => {
    const view = render(
      <Entry
        entry={{
          kind: "mail",
          key: "m1",
          text: "from session sess-judge · message 3\nlane one is green",
          entryId: null,
        }}
      />,
    )

    const mail = view.container.querySelector('[data-turn="mail"]')
    expect(mail).not.toBeNull()
    expect(mail!.textContent).toContain("Messages")
    expect(mail!.textContent).toContain("from session sess-judge")
    expect(mail!.textContent).toContain("lane one is green")
    /* The person's turn is the right-aligned block; mail is not it, and
       carries no fork pencil, because it is nobody's turn to fork from. */
    expect(view.container.querySelector('[data-turn="user"]')).toBeNull()
    expect(view.queryByRole("button", { name: "Fork from here" })).toBeNull()
  })
})

/* A person pastes an address as often as a model writes one, and the user
   turn is deliberately not Markdown — its words stay verbatim. The address
   inside them is still an address. */
describe("addresses in a person's own words", () => {
  test("links a pasted address without turning the turn into Markdown", () => {
    const opened: string[] = []
    installExternalLinkPort({ open: async (href) => void opened.push(href) })
    const view = render(
      <Entry
        entry={{
          kind: "user",
          key: "u1",
          text: "look at https://linear.app/get-theo-ai/issue/THE-5077 — **not bold**",
          imageCount: 0,
          local: false,
          entryId: null,
        }}
      />,
    )

    const link = view.getByRole("link", {
      name: "https://linear.app/get-theo-ai/issue/THE-5077",
    })
    expect(fireEvent.click(link)).toBe(false)
    expect(opened).toEqual(["https://linear.app/get-theo-ai/issue/THE-5077"])
    expect(view.container.querySelector("strong")).toBeNull()
    expect(view.container.textContent).toContain("**not bold**")
  })
})

test("generic tools keep literal names and arguments without Pi conventions", () => {
  const view = render(<Entry entry={{ kind: "assistant", key: "a", textParts: [], thinkingParts: [], tools: [{ toolCallId: "t", toolName: "thread_read", args: { path: "/skills/search/SKILL.md", count: 3 }, partial: null, resultText: "result", details: null, isError: false, done: false, omitted: null, content: null }], stopReason: null, errorMessage: null, model: null }} />)
  expect(view.getByText("thread_read")).toBeDefined()
  expect(view.container.querySelector('[data-trace="skill"]')).toBeNull()
  expect(view.container.textContent).toContain('/skills/search/SKILL.md')
  expect(view.container.textContent).toContain('"count": 3')
})

describe("a tool result the page carried head-first", () => {
  const tool = {
    toolCallId: "c1", toolName: "bash", args: { command: "ls" }, partial: null,
    resultText: "line 0\nline 1", details: null, isError: false, done: true,
    omitted: { bytes: 9000, lines: 240 }, content: { id: "k1", byteLength: 9000 },
  }
  const opened: string[] = []
  const row = (read: ContentPort["read"]) => render(
    <ContentContext.Provider value={{ read, open: (content) => void opened.push(content.id) }}>
      <Entry entry={{ kind: "assistant", key: "a1", textParts: [], thinkingParts: [], tools: [tool], stopReason: null, errorMessage: null, model: null }} />
    </ContentContext.Provider>,
  )
  test("says what is waiting and pulls it in under the head, in place", async () => {
    const view = row(async () => ({ text: "line 0\nline 1\nline 2\nline 3", complete: true, byteLength: 9000 }))
    fireEvent.click(view.getByRole("button", { name: /bash/ }))
    expect(view.getByText("line 0\nline 1", { normalizer: text => text })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "+240 lines — show the rest" }))
    await waitFor(() => expect(view.getByText("line 0\nline 1\nline 2\nline 3", { normalizer: text => text })).toBeDefined())
    // The row stayed the row: no dialog stood between the hand and the text.
    expect(view.queryByRole("dialog")).toBeNull()
  })
  test("a remainder past the row's budget routes to the viewer instead of a piece of itself", async () => {
    const view = row(async () => ({ text: "", complete: false, byteLength: 9 * 1024 * 1024 }))
    fireEvent.click(view.getByRole("button", { name: /bash/ }))
    fireEvent.click(view.getByRole("button", { name: "+240 lines — show the rest" }))
    const open = await view.findByRole("button", { name: "open the full content" })
    // Never half a document standing in for the whole one.
    expect(view.queryByText(/line 2/)).toBeNull()
    fireEvent.click(open)
    expect(opened).toEqual(["k1"])
  })

  test("a remainder that cannot be read says so and leaves the head standing", async () => {
    const view = row(async () => { throw new Error("The referenced content changed") })
    fireEvent.click(view.getByRole("button", { name: /bash/ }))
    fireEvent.click(view.getByRole("button", { name: "+240 lines — show the rest" }))
    await waitFor(() => expect(view.getByText("The referenced content changed")).toBeDefined())
    expect(view.getByText("line 0\nline 1", { normalizer: text => text })).toBeDefined()
  })
})


describe("selected tool body custody", () => {
  const tool = { toolCallId: "actual-call", toolName: "custom_edit", args: { count: 42 }, callCompleteness: "complete" as const, resultContent: ["literal", 7], resultDetails: { nested: true }, resultIsError: true, resultCompleteness: "complete" as const, partial: null, resultText: "refusal", details: null, isError: true, done: true, omitted: null, content: { id: "result-ref", byteLength: 10 } }
  const entry: ChatEntry = { kind: "assistant", key: "entry-key", textParts: [], thinkingParts: [], tools: [tool], stopReason: null, errorMessage: null, model: null }
  test("custom bodies receive literal identity, and null cannot hide host refusal or original access", () => {
    const seen: unknown[] = [], opened: string[] = []
    const Body = (props: import("../../../kit/src/conversation").ConversationToolBodyProps) => { seen.push(props.tool); return <p>Authored body</p> }
    const tree = (component: typeof Body | null) => <ContentContext.Provider value={{ read: async () => ({ text: "original", complete: true, byteLength: 8 }), open: ref => { opened.push(ref.id) } }}><ToolPresentationContext.Provider value={{ sessionId: "actual-session", epoch: 9, component }}><Entry entry={entry} /></ToolPresentationContext.Provider></ContentContext.Provider>
    const view = render(tree(Body))
    expect(seen[0]).toMatchObject({ sessionId: "actual-session", epoch: 9, entryKey: "entry-key", toolCallId: "actual-call", toolName: "custom_edit", call: { arguments: { count: 42 }, completeness: "complete" }, result: { content: ["literal", 7], details: { nested: true }, isError: true }, phase: "completed" })
    expect(view.getByText("failed")).toBeDefined()
    view.rerender(tree(null))
    expect(view.queryByText("Authored body")).toBeNull()
    expect(view.getByText("failed")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Open original result" }))
    expect(opened).toEqual(["result-ref"])
    const detail = view.container.querySelector("details")!
    detail.open = true
    fireEvent(detail, new window.Event("toggle"))
    expect(view.container.textContent).toContain('"count": 42')
  })
  test("throwing selection falls back to raw values and a replacement recovers", () => {
    const Broken = () => { throw new Error("bad authored tool") }
    const Healthy = () => <p>Recovered body</p>
    const tree = (component: typeof Healthy) => <ToolPresentationContext.Provider value={{ sessionId: "s", epoch: 1, component }}><Entry entry={entry} /></ToolPresentationContext.Provider>
    const view = render(tree(Broken))
    expect(view.getByText("Custom tool body unavailable. Showing the default.")).toBeDefined()
    expect(view.container.textContent).toContain('"nested": true')
    view.rerender(tree(Healthy))
    expect(view.getByText("Recovered body")).toBeDefined()
  })
  test("orphan results stay visible without fabricated call facts", () => {
    let facts: unknown
    const Body = (props: import("../../../kit/src/conversation").ConversationToolBodyProps) => { facts = props.tool; return props.fallback }
    const view = render(<ToolPresentationContext.Provider value={{ sessionId: "s", epoch: 1, component: Body }}><Entry entry={{ kind: "tool-result", key: "orphan", entryId: "history-id", tool: { ...tool, toolCallId: "", toolName: "", hasCall: false } }} /></ToolPresentationContext.Provider>)
    expect(view.getByText("Tool result")).toBeDefined()
    expect(facts).toMatchObject({ toolCallId: null, toolName: null, call: null, entryKey: "orphan" })
  })
  test("all supplied text remains available beyond the paint preview", () => {
    const text = "x".repeat(9000) + "retained-tail"
    const view = render(<Entry entry={{ ...entry, tools: [{ ...tool, resultContent: text, resultDetails: null }] }} />)
    expect(view.container.textContent).not.toContain("retained-tail")
    fireEvent.click(view.getByRole("button", { name: "Show all supplied content" }))
    expect(view.container.textContent).toContain("retained-tail")
  })
})


test("selected Pi edit uses the stable host annotation component and each session's port", async () => {
  const collected: string[][] = [[], []]
  const tool = { toolCallId: "edit-call", toolName: "edit", args: { path: "file.ts", oldText: "old", newText: "new" }, callCompleteness: "complete" as const, resultContent: "edited", resultDetails: null, resultCompleteness: "complete" as const, resultIsError: false, partial: null, resultText: "edited", details: null, isError: false, done: true, omitted: null, content: null }
  const entry: ChatEntry = { kind: "assistant", key: "a", textParts: [], thinkingParts: [], tools: [tool], stopReason: null, errorMessage: null, model: null }
  const tree = () => <>{collected.map((_, index) => <div key={index} data-session={index}><AnnotationContext.Provider value={{ collect: note => { collected[index]!.push(annotationText(note)) } }}><ToolPresentationContext.Provider value={{ sessionId: `session-${index}`, epoch: 1, component: PiConversationToolBody }}><Entry entry={entry} /></ToolPresentationContext.Provider></AnnotationContext.Provider></div>)}</>
  const view = render(tree())
  for (const button of view.getAllByRole("button", { name: /edit actual|edit edit-call/ })) fireEvent.click(button)
  fireEvent.click(view.getAllByRole("button", { name: "Annotate line 2" })[0]!)
  const note = view.getByRole("textbox", { name: "Annotation" }) as HTMLTextAreaElement
  fireEvent.input(note, { target: { value: "keep this note" } })
  note.focus()
  view.rerender(tree())
  expect(document.activeElement).toBe(note)
  expect(view.getByRole("textbox", { name: "Annotation" })).toBe(note)
  expect(note.value).toBe("keep this note")
  fireEvent.click(view.getByRole("button", { name: "Add note" }))
  await waitFor(() => expect(collected[0]).toHaveLength(1))
  expect(collected[0]![0]).toContain("file.ts")
  expect(collected[0]![0]).toContain("> +new")
  expect(collected[0]![0]).toContain("keep this note")
  expect(collected[1]).toEqual([])
  view.rerender(<Entry entry={entry} />)
  fireEvent.click(view.getByRole("button", { name: /edit edit-call/ }))
  expect(view.queryByRole("button", { name: "Annotate line 2" })).toBeNull()
  expect(view.container.textContent).toContain('"oldText": "old"')
})
