import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { RequestList, type RequestListRow } from "./request-list"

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
    expect(rows[0]!.textContent).toContain("from Backlog")
    expect(rows[0]!.textContent).toContain("14m")
    expect(rows[0]!.textContent).toContain("waiting")
    expect(rows[2]!.textContent).toContain("No machine is free.")
    /* Who answered stands beside where it stands. */
    expect(rows[1]!.textContent).toContain("settled by Fix 41")
    expect(rows[2]!.textContent).not.toContain(" by ")
  })

  test("input and result are the raw JSON, pretty-printed, never decoded", () => {
    const view = render(<RequestList rows={ROWS} />)
    const blocks = [...view.container.querySelectorAll("pre")].map((block) => block.textContent)
    expect(blocks).toEqual([
      JSON.stringify(ROWS[0]!.input, null, 2),
      JSON.stringify(ROWS[1]!.input, null, 2),
      JSON.stringify({ number: 41, state: "OPEN" }, null, 2),
      "null",
    ])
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
