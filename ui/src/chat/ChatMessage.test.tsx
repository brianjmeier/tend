/**
 * A note on a diff line reaches the agent as one ordinary mail.
 */

import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { ToolCallCard } from "./ChatMessage"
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
