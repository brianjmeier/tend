import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../test-support/render"

import { renderOnClock } from "../../../kit/test-support/render-on-clock"
import { CodeModeTool, CodeModeToolBody } from "../../../kit/src/code-mode"
import { EditToolBody } from "../../test-support/edit-tool-body"
import { AnnotationContext, annotationText } from "../chat/DiffAnnotation"
import type { ChatEntry, ToolCallView } from "../chat/chat-session"
import { installExternalLinkPort } from "../platform/external-links"
import { ContentContext, ToolPresentationContext, Entry, LEAF_PHRASES, TailLoader, type ContentPort } from "./Transcript"

afterEach(() => {
  cleanup()
  installExternalLinkPort()
})

test("a held batch row shows the person's words as their own bubble between two letters", () => {
  const words = (body: string) => ({ kind: "words" as const, body })
  const stamp = (revision: number) => ({ via: null, tags: [], revision })
  const entry: ChatEntry = {
    kind: "said",
    key: "batch",
    entryId: null,
    said: { letters: [
      { from: { kind: "session", name: "sage-yak" }, mail: stamp(1), content: words("first letter") },
      { from: { kind: "user" }, mail: null, content: words("typed while waiting") },
      { from: { kind: "session", name: "sage-yak" }, mail: stamp(2), content: words("second letter") },
    ] },
  }
  const view = render(<Entry entry={entry} />)
  expect(view.container.querySelectorAll("[data-mail-revision]")).toHaveLength(2)
  const mine = view.getByText("typed while waiting")
  const letters = [...view.container.querySelectorAll("[data-mail-revision]")]
  expect(letters[0]!.compareDocumentPosition(mine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(mine.compareDocumentPosition(letters[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test("a station's tagged mail reads as its one opening line, folded; what follows opens on a press and keeps its tag", () => {
  const body = "Monitor “CI green #4101” fired: all checks passed → woke the worker\n[monitor CI green #4101] ok: all checks passed\nInspect with actions.workers.listMonitors; remove with actions.workers.removeMonitor."
  const entry: ChatEntry = {
    kind: "said",
    key: "monitor",
    entryId: null,
    said: { letters: [{ from: { kind: "station", stationId: "workers", title: "Workers" }, mail: { via: null, tags: ["monitor"], revision: 7 }, content: { kind: "words", body } }] },
  }
  const view = render(<Entry entry={entry} />)
  const letter = view.container.querySelector("[data-mail-revision]")!
  expect(letter.querySelector("[data-folded-gist]")?.textContent).toBe("Monitor “CI green #4101” fired: all checks passed → woke the worker")
  expect(letter.querySelector("[data-folded-body]")).toBeNull()
  expect(view.queryByText(/Inspect with actions\.workers\.listMonitors/)).toBeNull()
  fireEvent.click(letter.querySelector("[aria-expanded]")!)
  expect(view.getByText(/Inspect with actions\.workers\.listMonitors/)).toBeDefined()
  expect(letter.querySelector("[data-said-provenance]")?.textContent).toBe("monitor · message 7")
})

test("a code mode row keeps only its title and live source, and stays visible after completion", () => {
  const run = (outcome: Record<string, unknown>) => ({ codeMode: { outcome, logs: [], calls: [], elapsedMs: null } })
  const tool: ToolCallView = { toolCallId: "cm", toolName: "mcp__codemode__run", args: { code: "const evidence = 1;" }, partial: null, resultText: null, details: run({ kind: "running" }), isError: false, done: false, callCompleteness: "preview", inputCompleteness: "preview", omitted: null, content: null }
  const entry: ChatEntry = { kind: "assistant", key: "agent-cm", textParts: ["Gathering sources."], thinkingParts: [], tools: [tool], aborted: false, errorMessage: null }
  const tree = () => <ToolPresentationContext.Provider value={{ sessionId: "s", epoch: 1, row: CodeModeTool, component: CodeModeToolBody }}><Entry entry={{ ...entry, tools: [{ ...tool }] }} /></ToolPresentationContext.Provider>
  const view = render(tree())
  expect(view.getByText("codemode")).toBeDefined()
  expect(view.container.querySelector("[data-trace]")).toBeNull()
  expect(view.container.querySelector("[data-code-caret]")).not.toBeNull()
  tool.done = true
  tool.callCompleteness = "complete"
  tool.inputCompleteness = "complete"
  Object.assign(tool, { resultText: "Read complete", resultContent: "Read complete", resultDetails: run({ kind: "returned", text: "Read complete" }), resultIsError: false, resultCompleteness: "complete" })
  view.rerender(tree())
  expect(view.container.querySelector("[data-code-preview]")).not.toBeNull()
  expect(view.container.querySelector("[data-code-caret]")).toBeNull()
  expect(view.getAllByText("Read complete").length).toBeGreaterThan(0)
})

test("a desk that names no tool row still draws a code mode run as the kit's row, and any other call as the trace", () => {
  const codeMode = { codeMode: { outcome: { kind: "returned", text: "Read complete" }, logs: [], calls: [{ tool: "Read", count: 1 }], elapsedMs: 40 } }
  const run: ToolCallView = { toolCallId: "cm", toolName: "mcp__codemode__run", args: { code: "return 1" }, partial: null, resultText: "Read complete", resultContent: "Read complete", resultDetails: codeMode, resultIsError: false, resultCompleteness: "complete", details: codeMode, isError: false, done: true, callCompleteness: "complete", inputCompleteness: "complete", omitted: null, content: null }
  const other: ToolCallView = { toolCallId: "other", toolName: "bash", args: { command: "ls" }, partial: null, resultText: "a.txt", details: null, isError: false, done: true, omitted: null, content: null }
  const entry: ChatEntry = { kind: "assistant", key: "agent-cm", textParts: [], thinkingParts: [], tools: [run, other], aborted: false, errorMessage: null }
  const view = render(<ToolPresentationContext.Provider value={{ sessionId: "s", epoch: 1, component: null }}><Entry entry={entry} /></ToolPresentationContext.Provider>)
  expect(view.container.querySelectorAll("[data-codemode]")).toHaveLength(1)
  expect(view.container.querySelector("[data-codemode-calls]")?.textContent).toContain("Read")
  expect(view.container.querySelectorAll("[data-trace]")).toHaveLength(1)
})

describe("a system note (C1)", () => {
  test("prints as Tend's own muted line, whole — never as the program's words, never clipped like a receipt", () => {
    const sentence = "Switched from Pi to Claude Code. Claude Code gets this conversation's earlier history with your next message. The earlier history is long: the most recent part rides inline and all of it is in /state/conversations/s1-abc/tend-history.md, which Claude Code can read. The 2 images you attached go with your next message: as images while the message has room, and past that named by the file Tend keeps, which the program can open."
    const view = render(<Entry entry={{ kind: "note", key: "n1", text: sentence }} />)
    const note = view.container.querySelector("[data-note='system']") as HTMLElement
    expect(note.textContent).toBe(sentence)
    expect(note.classList.contains("text-muted")).toBe(true)
    expect(note.classList.contains("text-red")).toBe(false)
    expect(view.container.querySelector("[data-turn='agent']")).toBeNull()
    expect(view.queryByText(/^Note ·/)).toBeNull()
  })
})

describe("the leaf's calm working words", () => {
  test("compaction prints its actual progress instead of a rotating working phrase", () => {
    const view = render(<TailLoader word="compacting" still />)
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
    const { view, advance } = renderOnClock(<TailLoader word="working" random={() => 0} rotateEveryMs={100} />)

    expect(view.getByText("Tending")).toBeDefined()
    expect(view.getByRole("status", { name: "working" })).toBeDefined()

    advance(100)
    expect(view.getByText("Meditating")).toBeDefined()
    expect(view.getByRole("status", { name: "working" })).toBeDefined()
  })
})

describe("an aborted turn (ledger 191, h8)", () => {
  test("prints one muted 'aborted' row — never a red heading, never the program's sentence", () => {
    const view = render(
      <Entry
        entry={{
          kind: "assistant",
          key: "a1",
          textParts: ["partway"],
          thinkingParts: [],
          tools: [],
          aborted: true,
          errorMessage: "Request was aborted",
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
      <Entry entry={{ kind: "assistant", key: "a2", textParts: [], thinkingParts: [], tools: [], aborted: false, errorMessage: "rate limited" }} />,
    )
    expect(view.getByText("rate limited")).toBeDefined()
    expect(view.queryByText("aborted")).toBeNull()
  })
})

describe("addresses in a person's own words", () => {
  test("links a pasted address without turning the turn into Markdown", () => {
    const opened: string[] = []
    installExternalLinkPort({ open: async (href) => void opened.push(href) })
    const view = render(
      <Entry
        entry={{
          kind: "user",
          key: "u1",
          text: "look at https://linear.app/example-org/issue/EX-5077 — **not bold**",
          imageCount: 0,
          turn: { words: "look at https://linear.app/example-org/issue/EX-5077 — **not bold**", blocks: [], board: null, files: [] },
          local: false,
          entryId: null,
        }}
      />,
    )

    const link = view.getByRole("link", {
      name: "https://linear.app/example-org/issue/EX-5077",
    })
    expect(fireEvent.click(link)).toBe(false)
    expect(opened).toEqual(["https://linear.app/example-org/issue/EX-5077"])
    expect(view.container.querySelector("strong")).toBeNull()
    expect(view.container.textContent).toContain("**not bold**")
  })
})

test("a sent block's chip opens as a plain chip, without the browser's button chrome", () => {
  const view = render(
    <Entry
      entry={{
        kind: "user",
        key: "u2",
        text: "who do I give the lease to?",
        imageCount: 0,
        turn: { words: "who do I give the lease to?", blocks: [{ name: "selection", text: "one\ntwo\n" }], board: null, files: [] },
        local: false,
        entryId: null,
      }}
    />,
  )
  const chip = view.getByRole("button", { name: /selection · 2 lines/ })
  expect(chip.className.split(" ")).toEqual(expect.arrayContaining(["border-0", "bg-transparent", "p-0"]))
  fireEvent.click(chip)
  expect(chip.getAttribute("aria-expanded")).toBe("true")
})

test("generic tools keep literal names and arguments without Pi conventions", () => {
  const view = render(<Entry entry={{ kind: "assistant", key: "a", textParts: [], thinkingParts: [], tools: [{ toolCallId: "t", toolName: "thread_read", args: { path: "/skills/search/SKILL.md", count: 3 }, partial: null, resultText: "result", details: null, isError: false, done: false, omitted: null, content: null }], aborted: false, errorMessage: null }} />)
  expect(view.getByText("thread_read")).toBeDefined()
  expect(view.container.querySelector('[data-trace="skill"]')).toBeNull()
  expect(view.container.textContent).toContain('/skills/search/SKILL.md')
  expect(view.container.textContent).toContain('"count": 3')
})

describe("reading a skill", () => {
  const tool: import("../chat/chat-session").ToolCallView = {
    toolCallId: "skill-call", toolName: "read", args: { path: "/work/skills/review/SKILL.md" },
    callCompleteness: "complete", partial: null, resultText: "Skill instructions", details: null,
    isError: false, done: true, omitted: null, content: null,
  }
  const row = (overrides: Partial<typeof tool> = {}): ChatEntry => ({ kind: "assistant", key: "skill-entry", textParts: [], thinkingParts: [], tools: [{ ...tool, ...overrides }], aborted: false, errorMessage: null })

  test("names a skill in the folded heading and retains its path and contents when opened", () => {
    const view = render(<Entry entry={row()} />)
    const heading = view.getByRole("button", { name: "Reading skill review" })
    expect(heading.getAttribute("aria-expanded")).toBe("false")
    expect(view.container.querySelector("[data-skill-read] svg")).not.toBeNull()
    expect(view.queryByText("Skill instructions")).toBeNull()
    expect(view.getByText("review").getAttribute("title")).toBe("/work/skills/review/SKILL.md")
    fireEvent.click(heading)
    expect(view.container.textContent).toContain("/work/skills/review/SKILL.md")
    expect(view.getByText("Skill instructions")).toBeDefined()
  })

  test("keeps skill identity through running, completed and failed states", () => {
    const view = render(<Entry entry={row({ done: false, resultText: null })} />)
    expect(view.getByRole("button", { name: "Reading skill review running" }).getAttribute("aria-expanded")).toBe("true")
    view.rerender(<Entry entry={row()} />)
    expect(view.getByRole("button", { name: "Reading skill review" }).getAttribute("aria-expanded")).toBe("false")
    view.rerender(<Entry entry={row({ isError: true, resultText: "Permission denied" })} />)
    expect(view.getByRole("button", { name: "Reading skill review failed" }).getAttribute("aria-expanded")).toBe("true")
    expect(view.getByText("Permission denied")).toBeDefined()
  })

  test("recognizes the explicit Read file_path convention", () => {
    const view = render(<Entry entry={row({ toolName: "Read", args: { file_path: "/skills/verify/SKILL.md" } })} />)
    expect(view.getByRole("button", { name: "Reading skill verify" })).toBeDefined()
  })

  test("keeps ordinary files, unknown tools, incomplete arguments and orphan results generic", () => {
    const view = render(<Entry entry={row()} />)
    for (const overrides of [
      { args: { path: "/skills/review/README.md" } },
      { args: { path: "/skills/review/SKILL.md.bak" } },
      { args: { path: "SKILL.md" } },
      { args: { path: 7 } },
      { toolName: "thread_read" },
      { callCompleteness: "preview" as const },
      { hasCall: false },
    ]) {
      view.rerender(<Entry entry={row(overrides)} />)
      expect(view.container.querySelector("[data-skill-read]")).toBeNull()
    }
  })

  test("a broken authored heading preserves the generic heading and host failure", () => {
    const Broken = () => { throw new Error("heading failed") }
    const view = render(<ToolPresentationContext.Provider value={{ sessionId: "s", epoch: 1, component: null, heading: Broken }}><Entry entry={row({ isError: true })} /></ToolPresentationContext.Provider>)
    expect(view.getByText("read")).toBeDefined()
    expect(view.getByText("failed")).toBeDefined()
    expect(view.getByText("Custom tool heading unavailable. Showing the default.")).toBeDefined()
  })
})

describe("a tool result the page carried head-first", () => {
  const tool = {
    toolCallId: "c1", toolName: "bash", args: { command: "ls" }, partial: null,
    resultText: "line 0\nline 1", details: null, isError: false, done: true,
    omitted: { bytes: 9000, lines: 240 }, content: { id: "k1", byteLength: 9000 },
  }
  const opened: string[] = []
  const row = (complete: ContentPort["complete"]) => render(
    <ContentContext.Provider value={{ complete, open: (content) => void opened.push(content.id) }}>
      <Entry entry={{ kind: "assistant", key: "a1", textParts: [], thinkingParts: [], tools: [tool], aborted: false, errorMessage: null }} />
    </ContentContext.Provider>,
  )
  test("says what is waiting and asks for the entry whole, in place", async () => {
    const completed: string[] = []
    const view = row(async (content) => { completed.push(content.id); return { complete: true } })
    fireEvent.click(view.getByRole("button", { name: /bash/ }))
    expect(view.getByText("line 0\nline 1", { normalizer: text => text })).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "+240 lines — show the rest" }))
    await waitFor(() => expect(completed).toEqual(["k1"]))
    expect(view.queryByRole("dialog")).toBeNull()
  })
  test("a remainder past the row's budget routes to the viewer instead of a piece of itself", async () => {
    const view = row(async () => ({ complete: false }))
    fireEvent.click(view.getByRole("button", { name: /bash/ }))
    fireEvent.click(view.getByRole("button", { name: "+240 lines — show the rest" }))
    const open = await view.findByRole("button", { name: "open the full content" })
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
  const entry: ChatEntry = { kind: "assistant", key: "entry-key", textParts: [], thinkingParts: [], tools: [tool], aborted: false, errorMessage: null }
  test("custom bodies receive literal identity, and null cannot hide host refusal or original access", () => {
    const seen: unknown[] = [], opened: string[] = []
    const Body = (props: import("../../../kit/src/conversation").ConversationToolBodyProps) => { seen.push(props.tool); return <p>Authored body</p> }
    const tree = (component: typeof Body | null) => <ContentContext.Provider value={{ complete: async () => ({ complete: true }), open: ref => { opened.push(ref.id) } }}><ToolPresentationContext.Provider value={{ sessionId: "actual-session", epoch: 9, component }}><Entry entry={entry} /></ToolPresentationContext.Provider></ContentContext.Provider>
    const view = render(tree(Body))
    expect(seen[0]).toMatchObject({ sessionId: "actual-session", epoch: 9, entryKey: "entry-key", toolCallId: "actual-call", toolName: "custom_edit", call: { arguments: { count: 42 }, completeness: "complete" }, result: { content: ["literal", 7], isError: true }, phase: "completed", detail: { nested: true } })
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


test("a selected edit body uses the stable host annotation component and each session's port", async () => {
  const collected: string[][] = [[], []]
  const tool = { toolCallId: "edit-call", toolName: "edit", args: { path: "file.ts", oldText: "old", newText: "new" }, callCompleteness: "complete" as const, resultContent: "edited", resultDetails: null, resultCompleteness: "complete" as const, resultIsError: false, partial: null, resultText: "edited", details: null, isError: false, done: true, omitted: null, content: null }
  const entry: ChatEntry = { kind: "assistant", key: "a", textParts: [], thinkingParts: [], tools: [tool], aborted: false, errorMessage: null }
  const tree = () => <>{collected.map((_, index) => <div key={index} data-session={index}><AnnotationContext.Provider value={{ collect: note => { collected[index]!.push(annotationText(note)) } }}><ToolPresentationContext.Provider value={{ sessionId: `session-${index}`, epoch: 1, component: EditToolBody }}><Entry entry={entry} /></ToolPresentationContext.Provider></AnnotationContext.Provider></div>)}</>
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

describe("a switch note with its programs (Brian, 2026-09-23)", () => {
  const text = "Switched from Pi to Claude Code. 1 image is carried as a description only."
  const switched = {
    from: { program: "pi", label: "Pi", model: "Kimi K3", effort: "high" },
    to: { program: "claude-code", label: "Claude Code" },
    caveats: "1 image is carried as a description only.",
  }

  test("draws [from mark] model effort → [to mark] with the names in the marks' tooltips, the caveats under, and the whole sentence for a reader", () => {
    const view = render(<Entry entry={{ kind: "note", key: "n1", text, switched }} />)
    const note = view.container.querySelector("[data-note='system'][data-switch]") as HTMLElement
    expect(note.querySelector("svg[data-program-mark='pi']")).not.toBeNull()
    expect(note.querySelector("svg[data-program-mark='claude-code']")).not.toBeNull()
    expect(note.querySelector("[data-program-face='pi']")?.getAttribute("title")).toBe("Pi")
    expect(note.querySelector("[data-program-face='pi']")?.textContent).toBe("Kimi K3high")
    expect(note.querySelector("[title='Claude Code']")).not.toBeNull()
    expect(view.getByText("1 image is carried as a description only.")).toBeDefined()
    const visible = [...note.querySelectorAll("[aria-hidden='true']")].map((node) => node.textContent).join("")
    expect(visible).not.toContain("Pi")
    expect(visible).not.toContain("Claude Code")
    expect(note.querySelector(".sr-only")?.textContent).toBe(text)
    expect(note.classList.contains("text-muted")).toBe(true)
  })

  test("the model prints as the composer prints it: the program's setting label loses its route and its endpoint suffix", () => {
    const routed = render(<Entry entry={{ kind: "note", key: "n1", text, switched: { ...switched, from: { ...switched.from, model: "moonshot/Kimi K3" } } }} />)
    expect(routed.container.querySelector("[data-program-face='pi']")?.textContent).toBe("Kimi K3high")
    cleanup()
    const suffixed = render(<Entry entry={{ kind: "note", key: "n1", text, switched: { ...switched, from: { ...switched.from, model: "openrouter/moonshotai/Kimi K3 (eu-west)" } } }} />)
    expect(suffixed.container.querySelector("[data-program-face='pi']")?.textContent).toBe("Kimi K3high")
    expect(suffixed.container.textContent).not.toContain("openrouter")
    expect(suffixed.container.textContent).not.toContain("eu-west")
  })

  test("an authored program's own mark is drawn, and no caveats prints no second line", () => {
    const d = "M12 2 22 22H2z"
    const view = render(<Entry entry={{ kind: "note", key: "n1", text: "Switched from Pi to Acme.", switched: { from: { program: "pi", label: "Pi" }, to: { program: "acme", label: "Acme", icon: d }, caveats: "" } }} />)
    const note = view.container.querySelector("[data-switch]") as HTMLElement
    expect(note.querySelector("svg[data-program-mark='acme'] path")?.getAttribute("d")).toBe(d)
    expect(note.querySelectorAll("p").length).toBe(0)
  })
})
