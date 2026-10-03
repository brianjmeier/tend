import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../renderer/test-support/render"
import { useCallback, useRef, useState } from "react"

import { RequestList, type RequestListRow, type RequestRefuseHand } from "./request-list"
import { useDismiss } from "./use-dismiss"

afterEach(cleanup)

const ROWS: readonly RequestListRow[] = [
  {
    id: "req-1",
    party: "from Backlog",
    kind: "delegate",
    age: "14m",
    state: "pending",
    input: { goal: "Ship the parser", refs: [{ kind: "ticket", id: "TEN-12" }] },
  },
  {
    id: "req-2",
    party: "to PRs",
    kind: "github",
    age: "2h",
    state: "settled",
    answeredBy: "Fix 41",
    input: ["pr", "view", "41"],
    answer: { result: { number: 41, state: "OPEN" } },
  },
  { id: "req-3", party: "from you", kind: "x-custom-9", age: "3d", state: "refused", input: null, answer: { refusal: "No machine is free." } },
]

describe("the request list", () => {
  test("each row prints its party, its kind verbatim, its age and where it stands", () => {
    const view = render(<RequestList rows={ROWS} />)
    const rows = [...view.container.querySelectorAll("[data-request]")]
    expect(rows.map((row) => row.getAttribute("data-request-state"))).toEqual(["pending", "settled", "refused"])
    expect(rows.map((row) => row.querySelector("[data-request-kind]")!.textContent)).toEqual(["delegate", "github", "x-custom-9"])
    expect(view.getByRole("heading", { name: "delegate" })).toBeDefined()
    expect(rows[0]!.textContent).toContain("from Backlog")
    expect(rows[0]!.textContent).toContain("14m")
    expect(rows[0]!.textContent).toContain("waiting")
    expect(rows[2]!.textContent).toContain("No machine is free.")
    /* Who answered stands beside where it stands. */
    expect(rows[1]!.textContent).toContain("settled by Fix 41")
    expect(rows[2]!.textContent).not.toContain(" by ")
  })

  test("arbitrary input and result lead with a bounded key summary; exact JSON opens on disclosure", () => {
    const view = render(<RequestList rows={ROWS} />)
    const first = view.container.querySelector('[data-request="req-1"]')!
    expect(first.querySelector("[data-request-summary='input']")?.textContent).toContain("goal")
    expect(first.querySelector("[data-request-summary='input']")?.textContent).toContain("Ship the parser")
    expect(first.querySelector("[data-request-summary='input']")?.textContent).toContain("refs")
    expect(first.querySelector("[data-request-summary='input']")?.textContent).not.toContain('"kind": "ticket"')
    const full = first.querySelector<HTMLDetailsElement>("[data-request-full='input']")!
    expect(full.open).toBe(false)
    expect(full.querySelector("summary")?.getAttribute("aria-label")).toBe("Full input for delegate from Backlog")
    fireEvent.click(full.querySelector("summary")!)
    expect(full.open).toBe(true)
    expect(full.querySelector("pre")?.textContent).toBe(JSON.stringify(ROWS[0]!.input, null, 2))
    expect(full.querySelector("pre")?.className).toContain("max-h-64")

    const settled = view.container.querySelector('[data-request="req-2"]')!
    expect(settled.querySelector("[data-request-summary='input']")?.textContent).toContain("0")
    expect(settled.querySelector("[data-request-summary='result']")?.textContent).toContain("number")
    expect(settled.querySelector("[data-request-full='result'] pre")?.textContent).toBe(JSON.stringify(ROWS[1]!.answer && "result" in ROWS[1]!.answer ? ROWS[1]!.answer.result : null, null, 2))
    expect(view.container.querySelector('[data-request="req-3"] [data-request-summary="input"]')?.textContent).toContain("null")
  })

  test("a large object previews only its first four literal keys and keeps every field in the disclosed JSON", () => {
    const input = { a: "first", b: true, c: [1, 2], d: { nested: "value" }, e: "fifth", f: "sixth" }
    const view = render(<RequestList rows={[{ ...ROWS[0]!, input }]} />)
    const summary = view.container.querySelector("[data-request-summary='input']")!
    expect(summary.textContent).toContain("a")
    expect(summary.textContent).toContain("d")
    expect(summary.textContent).toContain("2 more fields")
    expect(summary.textContent).not.toContain("fifth")
    const full = view.container.querySelector<HTMLDetailsElement>("[data-request-full='input']")!
    fireEvent.click(full.querySelector("summary")!)
    expect(full.querySelector("pre")?.textContent).toBe(JSON.stringify(input, null, 2))
  })

  test("a long primitive is shortened in the preview while its disclosure keeps every character", () => {
    const input = "x".repeat(300)
    const view = render(<RequestList rows={[{ ...ROWS[0]!, input }]} />)
    const summary = view.container.querySelector("[data-request-summary='input']")!
    expect(summary.textContent!.length).toBeLessThan(130)
    const full = view.container.querySelector("[data-request-full='input'] pre")!
    expect(full.textContent).toBe(JSON.stringify(input, null, 2))
  })

  test("an empty list says so in the caller's words, and no text calls it an inbox", () => {
    const empty = render(<RequestList rows={[]} emptyReason="Reading the requests…" />)
    expect(empty.container.textContent).toBe("Reading the requests…")
    cleanup()
    const full = render(<RequestList rows={ROWS} />)
    expect(full.container.textContent!.toLowerCase()).not.toContain("inbox")
    expect(full.container.querySelectorAll("button")).toHaveLength(0)
  })
})

describe("Refuse by hand (Brian, 2026-09-24)", () => {
  const pending: readonly RequestListRow[] = [ROWS[0]!, { ...ROWS[0]!, id: "req-4", party: "from you", kind: "note", input: "hi" }, ROWS[1]!]

  test("without a hand, no row offers a verb; with one, each pending row offers Refuse and an answered row still offers nothing", () => {
    const silent = render(<RequestList rows={pending} />)
    expect(silent.container.querySelectorAll("button")).toHaveLength(0)
    cleanup()
    const view = render(<RequestList rows={pending} onRefuse={async () => {}} />)
    const refuses = view.getAllByRole("button", { name: /^Refuse/ })
    expect(refuses.map((button) => button.closest("[data-request]")!.getAttribute("data-request"))).toEqual(["req-1", "req-4"])
    expect(view.container.querySelector('[data-request="req-2"]')!.querySelectorAll("button")).toHaveLength(0)
  })

  test("Refuse asks for a one-line reason; an empty reason cannot be sent, and the reason goes to the hand with the row's id", async () => {
    const sent: [string, string][] = []
    const view = render(<RequestList rows={pending} onRefuse={async (id, refusal) => { sent.push([id, refusal]) }} />)
    fireEvent.click(view.getByRole("button", { name: "Refuse delegate from Backlog" }))
    const field = view.getByRole("textbox", { name: "Why not, in one line" }) as HTMLInputElement
    expect(document.activeElement).toBe(field)
    /* One row asks at a time; the other row's Refuse is still there. */
    expect(view.getAllByRole("textbox")).toHaveLength(1)
    const send = view.getByRole("button", { name: /^Refuse$/ }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.input(field, { target: { value: "   " } })
    expect(send.disabled).toBe(true)
    fireEvent.input(field, { target: { value: "No machine is free this week." } })
    expect(send.disabled).toBe(false)
    fireEvent.click(send)
    expect(sent).toEqual([["req-1", "No machine is free this week."]])
    await view.findByRole("button", { name: "Refuse delegate from Backlog" })
    expect(view.queryByRole("textbox")).toBeNull()
  })

  test("Enter sends the reason, Escape and Keep put it away, and a refused hand keeps the reason and says why", async () => {
    let answer: () => Promise<void> = async () => {}
    const view = render(<RequestList rows={pending} onRefuse={() => answer()} />)
    fireEvent.click(view.getByRole("button", { name: "Refuse note from you" }))
    let field = view.getByRole("textbox") as HTMLInputElement
    fireEvent.input(field, { target: { value: "Later." } })
    fireEvent.keyDown(field, { key: "Escape" })
    expect(view.queryByRole("textbox")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Refuse note from you" }))
    field = view.getByRole("textbox") as HTMLInputElement
    fireEvent.input(field, { target: { value: "Later." } })
    fireEvent.click(view.getByRole("button", { name: "Keep" }))
    expect(view.queryByRole("textbox")).toBeNull()

    answer = async () => { throw new Error('Request "req-4" is already refused; a request is answered once.') }
    fireEvent.click(view.getByRole("button", { name: "Refuse note from you" }))
    field = view.getByRole("textbox") as HTMLInputElement
    fireEvent.input(field, { target: { value: "Later." } })
    fireEvent.keyDown(field, { key: "Enter" })
    const alert = await view.findByRole("alert")
    expect(alert.textContent).toBe('Request "req-4" is already refused; a request is answered once.')
    expect((view.getByRole("textbox") as HTMLInputElement).value).toBe("Later.")
    /* Nothing in the words is an inbox. */
    expect(view.container.textContent!.toLowerCase()).not.toContain("inbox")
  })

  test("Enter on Keep keeps the request: only the field's Enter sends", async () => {
    const sent: string[] = []
    const view = render(<RequestList rows={pending} onRefuse={async (id) => { sent.push(id) }} />)
    fireEvent.click(view.getByRole("button", { name: "Refuse note from you" }))
    fireEvent.input(view.getByRole("textbox"), { target: { value: "Later." } })
    const keep = view.getByRole("button", { name: "Keep" })
    keep.focus()
    fireEvent.keyDown(keep, { key: "Enter" })
    expect(sent).toEqual([])
    /* The key is Keep's own: its activation is not cancelled. */
    fireEvent.click(keep)
    expect(view.queryByRole("textbox")).toBeNull()
    expect(sent).toEqual([])
  })

  test("Enter while a candidate is being composed is the IME's, not a send", () => {
    const sent: string[] = []
    const view = render(<RequestList rows={pending} onRefuse={async (id) => { sent.push(id) }} />)
    fireEvent.click(view.getByRole("button", { name: "Refuse note from you" }))
    const field = view.getByRole("textbox")
    fireEvent.input(field, { target: { value: "来週" } })
    fireEvent.keyDown(field, { key: "Enter", isComposing: true })
    expect(sent).toEqual([])
    expect(view.getByRole("textbox")).toBe(field)
  })

  test("the field put away by Keep or Escape hands focus back to the row's Refuse; a refusal that lands hands it to the row, which offers nothing now", async () => {
    let rows = pending
    const hand: RequestRefuseHand = async (id, refusal) => {
      rows = rows.map((row) => (row.id === id ? { ...row, state: "refused", answer: { refusal } } : row))
      view.rerender(<RequestList rows={rows} onRefuse={hand} />)
    }
    const view = render(<RequestList rows={rows} onRefuse={hand} />)
    const refuse = () => view.getByRole("button", { name: "Refuse note from you" })
    fireEvent.click(refuse())
    fireEvent.click(view.getByRole("button", { name: "Keep" }))
    expect(document.activeElement).toBe(refuse())
    fireEvent.click(refuse())
    fireEvent.keyDown(view.getByRole("textbox"), { key: "Escape" })
    expect(document.activeElement).toBe(refuse())
    fireEvent.click(refuse())
    fireEvent.input(view.getByRole("textbox"), { target: { value: "Later." } })
    fireEvent.keyDown(view.getByRole("textbox"), { key: "Enter" })
    const row = view.container.querySelector('[data-request="req-4"]')!
    /* Focus lands once the hand has answered, on the row that offers nothing now. */
    await waitFor(() => expect(document.activeElement).toBe(row))
    expect(row.getAttribute("data-request-state")).toBe("refused")
    expect(row.querySelectorAll("button")).toHaveLength(0)
  })

  test("hung in a popover that closes on Escape, the list puts the field away first and closes on the next Escape", () => {
    function Popover() {
      const [open, setOpen] = useState(true)
      const root = useRef<HTMLDivElement | null>(null)
      const inside = useCallback((target: EventTarget | null) => target instanceof Node && (root.current?.contains(target) ?? false), [])
      const close = useCallback(() => setOpen(false), [])
      useDismiss(open, inside, close)
      return open ? <div ref={root} data-popover><RequestList rows={pending} onRefuse={async () => {}} /></div> : null
    }
    const view = render(<Popover />)
    fireEvent.click(view.getByRole("button", { name: "Refuse note from you" }))
    const field = view.getByRole("textbox")
    fireEvent.input(field, { target: { value: "Later." } })
    fireEvent.keyDown(field, { key: "Escape" })
    expect(view.container.querySelector("[data-popover]")).not.toBeNull()
    expect(view.queryByRole("textbox")).toBeNull()
    const refuse = view.getByRole("button", { name: "Refuse note from you" })
    expect(document.activeElement).toBe(refuse)
    fireEvent.keyDown(refuse, { key: "Escape" })
    expect(view.container.querySelector("[data-popover]")).toBeNull()
  })
})
