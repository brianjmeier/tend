import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import type { ChatEntry } from "../chat/chat-session"
import { installExternalLinkPort } from "../platform/external-links"
import { ContentContext, Entry, LEAF_PHRASES, TailLoader, type ContentPort } from "./Transcript"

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
describe("delivered mail prints as mail, not as the person's turn", () => {
  test("it wears the mail voice and not the user's own block", () => {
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
    expect(mail!.textContent).toContain("mail")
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

/* pi loads a skill by reading its SKILL.md (pi docs/skills.md). A person
   scanning the transcript wants to see 'the agent picked up a skill', not
   another file read with a long path. */
describe("a skill load is its own trace, not a file read", () => {
  const readEntry = (path: string): ChatEntry => ({
    kind: "assistant",
    key: "a",
    textParts: [],
    thinkingParts: [],
    tools: [{ toolCallId: "t", toolName: "read", args: { path }, partial: null, resultText: "", details: null, isError: false, done: true, omitted: null, content: null }],
    stopReason: "stop",
    errorMessage: null,
    model: null,
  })

  test("a read of SKILL.md prints as a skill row named after the skill's directory", () => {
    const view = render(<Entry entry={readEntry("/Users/maria/.pi/agent/skills/brave-search/SKILL.md")} />)
    expect(view.container.querySelector('[data-trace="skill"]')).not.toBeNull()
    expect(view.container.querySelector('[data-trace="read"]')).toBeNull()
    expect(view.getByText("skill")).toBeDefined()
    expect(view.getByText("brave-search")).toBeDefined()
    expect(view.queryByText("/Users/maria/.pi/agent/skills/brave-search/SKILL.md")).toBeNull()
  })

  test("any other read stays a read", () => {
    const view = render(<Entry entry={readEntry("/repo/skills/README.md")} />)
    expect(view.container.querySelector('[data-trace="read"]')).not.toBeNull()
    expect(view.container.querySelector('[data-trace="skill"]')).toBeNull()
    expect(view.getByText("/repo/skills/README.md")).toBeDefined()
  })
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
