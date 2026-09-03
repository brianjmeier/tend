/**
 * The Archive page with a machine out of reach (h8, ledger 148): the rows
 * the daemon could list stand and restore; the machine it could not reach
 * is one banner row with Retry — never an empty page.
 */

import "../test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { ArchivePage } from "./ArchivePage"
import type { ArchiveRow } from "./use-archive"

afterEach(cleanup)

const rows: readonly ArchiveRow[] = [
  { kind: "session", key: "session:s1", contextId: "toolwrights", id: "s1", title: "Loop backoff" },
]

describe("the archive page", () => {
  test("lists the reachable rows under a banner naming the unreachable machine", () => {
    let restored: ArchiveRow | undefined
    let retried = 0
    const view = render(
      <ArchivePage
        surface={{
          phase: "ready",
          rows,
          restoring: null,
          unreachable: [{ machineId: "brian@dev-brian", detail: 'The machine "brian@dev-brian" is unreachable.' }],
        }}
        contexts={[]}
        onRestore={(row) => {
          restored = row
        }}
        onRetry={() => retried++}
      />,
    )
    expect(view.getByRole("alert").textContent).toContain('The machine "brian@dev-brian" is unreachable.')
    expect(view.getByText("Loop backoff")).not.toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Restore" }))
    expect(restored?.key).toBe("session:s1")
    fireEvent.click(view.getByRole("button", { name: "Retry" }))
    expect(retried).toBe(1)
  })
})
