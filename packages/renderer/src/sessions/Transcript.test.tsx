import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { installExternalLinkPort } from "../platform/external-links"
import { Entry, LEAF_PHRASES, TailLoader } from "./Transcript"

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
  const read = (path: string, id: string) => ({
    toolCallId: id,
    toolName: "read",
    args: { path },
    partial: null,
    resultText: "---\nname: brave-search\n---\n",
    details: null,
    isError: false,
    done: true,
  })

  test("a read of SKILL.md prints as a skill row named after the skill's directory", () => {
    const view = render(
      <Entry
        entry={{
          kind: "assistant",
          key: "a1",
          textParts: [],
          thinkingParts: [],
          tools: [read("/Users/maria/.pi/agent/skills/brave-search/SKILL.md", "t1")],
          stopReason: "stop",
          errorMessage: null,
          model: null,
        }}
      />,
    )
    const row = view.container.querySelector('[data-trace="skill"]')
    expect(row).not.toBeNull()
    expect(view.getByText("skill")).toBeDefined()
    expect(view.getByText("brave-search")).toBeDefined()
    expect(view.queryByText("/Users/maria/.pi/agent/skills/brave-search/SKILL.md")).toBeNull()
    expect(view.container.querySelector('[data-trace="read"]')).toBeNull()
  })

  test("any other read stays a read", () => {
    const view = render(
      <Entry
        entry={{
          kind: "assistant",
          key: "a2",
          textParts: [],
          thinkingParts: [],
          tools: [read("/repo/skills/README.md", "t2")],
          stopReason: "stop",
          errorMessage: null,
          model: null,
        }}
      />,
    )
    expect(view.container.querySelector('[data-trace="read"]')).not.toBeNull()
    expect(view.container.querySelector('[data-trace="skill"]')).toBeNull()
    expect(view.getByText("/repo/skills/README.md")).toBeDefined()
  })
})
