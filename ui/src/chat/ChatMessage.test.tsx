/**
 * A note on a diff line reaches the agent as one ordinary mail.
 */

import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { ChatMessage, QueuedTurn, ToolCallCard } from "./ChatMessage"
import type { ToolCallView } from "./chat-session"
import {
  AnnotationContext,
  annotationMail,
  numberDiffLines,
} from "./DiffAnnotation"

afterEach(cleanup)

const DIFF = [
  "--- a/packages/db/src/setup-ledger.ts",
  "+++ b/packages/db/src/setup-ledger.ts",
  "@@ -40,4 +40,5 @@ export const record = async () => {",
  "   const instance = await claim()",
  "-  ledger.recordSucceeded(instance)",
  "+  await ledger.recordSucceeded(instance)",
  "+  await ledger.fence(instance)",
  "   return instance",
].join("\n")

const edit = (overrides: Partial<ToolCallView> = {}): ToolCallView => ({
  toolCallId: "call-1",
  toolName: "edit",
  args: { path: "packages/db/src/setup-ledger.ts" },
  partial: null,
  resultText: "ok",
  details: { diff: DIFF },
  isError: false,
  done: true,
  ...overrides,
})

describe("numbering a unified diff", () => {
  test("added and context lines wear the new side, removed lines the old side, headers none", () => {
    expect(numberDiffLines(DIFF).map((line) => line.anchor)).toEqual([
      null,
      null,
      null,
      "40",
      "-41",
      "41",
      "42",
      "43",
    ])
  })

  test("without a hunk header nothing is numbered", () => {
    expect(numberDiffLines("+a\n-b\n c").map((line) => line.anchor)).toEqual([null, null, null])
  })

  test("the mail is file:line, the quoted line, the note", () => {
    expect(
      annotationMail({ file: "a.ts", anchor: "42", quote: "+  await fence()", note: "  inside the tx  " }),
    ).toBe("a.ts:42\n\n> +  await fence()\n\ninside the tx")
    expect(annotationMail({ file: "a.ts", anchor: null, quote: "-x", note: "why" })).toStartWith(
      "a.ts\n\n> -x",
    )
  })
})

describe("annotating from the tool card", () => {
  test("a click on a line opens a note; Send speaks it as mail and closes", async () => {
    const sent: string[] = []
    const view = render(
      <AnnotationContext.Provider value={{ send: async (body) => void sent.push(body) }}>
        <ToolCallCard tool={edit()} />
      </AnnotationContext.Provider>,
    )
    /* A finished edit starts folded; the reader opens it. */
    fireEvent.click(view.container.querySelector(".chat-tool__head")!)

    fireEvent.click(view.getByRole("button", { name: "Annotate line 42" }))
    const note = view.getByRole("textbox", { name: "Annotation" })
    expect((view.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.input(note, { target: { value: "the fence belongs inside the transaction" } })
    fireEvent.click(view.getByRole("button", { name: "Send" }))

    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toBe(
      [
        "packages/db/src/setup-ledger.ts:42",
        "",
        "> +  await ledger.fence(instance)",
        "",
        "the fence belongs inside the transaction",
      ].join("\n"),
    )
    await waitFor(() => expect(view.queryByRole("textbox", { name: "Annotation" })).toBeNull())
  })

  test("without a port the diff is the plain diff — nothing to click", () => {
    const view = render(<ToolCallCard tool={edit()} />)
    fireEvent.click(view.container.querySelector(".chat-tool__head")!)
    expect(view.container.querySelectorAll(".chat-diff__line")).toHaveLength(8)
    expect(view.queryByRole("button", { name: /Annotate line/ })).toBeNull()
  })

  test("old/new pairs are annotatable too, anchored on the file alone", async () => {
    const sent: string[] = []
    const view = render(
      <AnnotationContext.Provider value={{ send: async (body) => void sent.push(body) }}>
        <ToolCallCard
          tool={edit({ details: null, args: { path: "a.ts", oldText: "x = 1", newText: "x = 2" } })}
        />
      </AnnotationContext.Provider>,
    )
    fireEvent.click(view.container.querySelector(".chat-tool__head")!)
    fireEvent.click(view.getByRole("button", { name: "Annotate line 2" }))
    fireEvent.input(view.getByRole("textbox", { name: "Annotation" }), {
      target: { value: "why 2?" },
    })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(sent).toEqual(["a.ts\n\n> +x = 2\n\nwhy 2?"]))
  })

  test("a failed send says so and keeps the note", async () => {
    const view = render(
      <AnnotationContext.Provider
        value={{
          send: async () => {
            throw new Error("down")
          },
        }}
      >
        <ToolCallCard tool={edit()} />
      </AnnotationContext.Provider>,
    )
    fireEvent.click(view.container.querySelector(".chat-tool__head")!)
    fireEvent.click(view.getByRole("button", { name: "Annotate line 40" }))
    fireEvent.input(view.getByRole("textbox", { name: "Annotation" }), {
      target: { value: "hm" },
    })
    fireEvent.click(view.getByRole("button", { name: "Send" }))
    await waitFor(() => expect(view.getByText("the mail did not send")).toBeDefined())
    expect((view.getByRole("textbox", { name: "Annotation" }) as HTMLTextAreaElement).value).toBe("hm")
  })
})

describe("a user message that carried a board delta", () => {
  test("prints the words and folds the block under them, named by what it carried", () => {
    const view = render(
      <ChatMessage
        entry={{
          kind: "user",
          key: "u1",
          text: 'draw the parser\n\n[tend board]\nboard pipeline @2\na rect 0,0 140×60 "intake"\n- b\nselection: a',
          imageCount: 0,
          local: false,
          entryId: "entry-1",
        }}
        continues={false}
        onEdit={() => {}}
      />,
    )
    expect(view.getByText("draw the parser")).toBeTruthy()
    const head = view.getByText("board pipeline @2 · 2 changes")
    expect(view.queryByText(/a rect 0,0 140×60/)).toBeNull()
    fireEvent.click(head)
    expect(view.getByText(/a rect 0,0 140×60/)).toBeTruthy()
    /* The raw header never prints as the user's words. */
    expect(view.container.querySelector(".chat-user-text")?.textContent).toBe("draw the parser")
  })

  test("a selection that rode ahead of the board folds too, named by its header and its lines", () => {
    const view = render(
      <ChatMessage
        entry={{
          kind: "user",
          key: "u3",
          text: "soften 2\n\n[tend selection]\n#3237 finding 2 · major — Dependency lookups fall back.\n#3237 finding 4 · nit — No glossary entry.\n\n[tend board]\nboard pipeline @2 unchanged",
          imageCount: 0,
          local: false,
          entryId: "entry-3",
        }}
        continues={false}
      />,
    )
    expect(view.container.querySelector(".chat-user-text")?.textContent).toBe("soften 2")
    const head = view.getByText("selection · 2 lines")
    expect(view.queryByText(/finding 2 · major/)).toBeNull()
    fireEvent.click(head)
    expect(view.getByText(/finding 2 · major/)).toBeTruthy()
    expect(view.getByText("board pipeline @2 unchanged")).toBeTruthy()
  })

  test("a message without a delta prints as before", () => {
    const view = render(
      <ChatMessage entry={{ kind: "user", key: "u2", text: "plain words", imageCount: 0, local: true, entryId: null }} continues={false} />,
    )
    expect(view.getByText("plain words")).toBeTruthy()
    expect(view.container.querySelector(".chat-board-delta__head")).toBeNull()
  })

  test("a settled user message offers editing through a fork", () => {
    const edited: string[] = []
    const view = render(
      <ChatMessage
        entry={{
          kind: "user",
          key: "u4",
          text: "change this",
          imageCount: 0,
          local: false,
          entryId: "entry-4",
        }}
        continues={false}
        onEdit={(entryId) => edited.push(entryId)}
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "Edit this message in a fork" }))
    expect(edited).toEqual(["entry-4"])
  })
})

describe("a queued row", () => {
  test("prints the words as an unread bubble marked by its delivery moment", () => {
    const steer = render(
      <QueuedTurn queued={{ key: "q1", text: "also check the tests", mode: "steer" }} />,
    )
    const row = steer.container.querySelector(".chat-turn--queued")
    expect(row?.getAttribute("data-mode")).toBe("steer")
    expect(steer.container.querySelector(".chat-user-text")?.textContent).toBe(
      "also check the tests",
    )
    expect(steer.container.querySelector(".chat-queued-note")?.textContent).toBe(
      "next tool call",
    )

    const follow = render(
      <QueuedTurn queued={{ key: "q2", text: "then bump", mode: "followUp" }} />,
    )
    expect(
      follow.container.querySelector(".chat-turn--queued")?.getAttribute("data-mode"),
    ).toBe("followUp")
    expect(follow.container.querySelector(".chat-queued-note")?.textContent).toBe(
      "when done",
    )
  })

  test("a board delta that rode along folds beneath the words, as in a turn", () => {
    const view = render(
      <QueuedTurn
        queued={{
          key: "q3",
          text: 'draw the parser\n\n[tend board]\nboard pipeline @2\na rect 0,0 140×60 "intake"',
          mode: "steer",
        }}
      />,
    )
    expect(view.container.querySelector(".chat-user-text")?.textContent).toBe(
      "draw the parser",
    )
  })
})
