import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react"

import { fixture, linkDownFixture } from "../../../../../../packages/view/src/fake"
import { drawnShipped } from "../../../../test-support/descriptions/seen-live"

afterEach(cleanup)

test("Reports are headed by the title the description gives, and ask for the links and each connected machine's report, this machine first", async () => {
  const { view, seen } = drawnShipped('root = Stack("stack", [Reports("Every daemon")])', fixture())
  await waitFor(() => expect(seen.acts).toHaveLength(3))
  expect([view.container.querySelector("[data-page-title]")!.textContent, seen.acts]).toEqual(["Every daemon", [{ kind: "readLinks" }, { kind: "readReport", machine: "local" }, { kind: "readReport", machine: "devbox" }]])
})

test("Read again asks once more, and a machine out of reach is never asked", async () => {
  const { view, seen } = drawnShipped('root = Stack("stack", [Reports("Health")])', linkDownFixture())
  await waitFor(() => expect(seen.acts).toHaveLength(2))
  await act(async () => void fireEvent.click(view.getByRole("button", { name: "Read again" })))
  await waitFor(() => expect(seen.acts).toEqual([{ kind: "readLinks" }, { kind: "readReport", machine: "local" }, { kind: "readLinks" }, { kind: "readReport", machine: "local" }]))
})
