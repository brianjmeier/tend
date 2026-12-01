import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { answered, fakeClient } from "../../../../../../packages/client/src/fake"
import { BuildId } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture, linkDownFixture } from "../../../../../../packages/view/src/fake"
import { homeOf } from "../../../../../../packages/view/src/index"
import { seqIds } from "../../../../../../packages/world/src/fake"
import { answersOn } from "../../../answers"
import { pressesOf } from "../../acts"
import { Surface } from "../../description"
import { GARDEN_IN_VIEW } from "../../live"
import { portsFor } from "../../../../test-support/descriptions/ports"
import { drawnShipped } from "../../../../test-support/descriptions/seen-live"
import { breakSegmentsOf, computedStyleOf, DESKTOP_LIGHT } from "../../../../test-support/drawn-style"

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

test("a machine build id breaks after hyphens and dots rather than mid-word", async () => {
  const data = linkDownFixture()
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "machines.links": () => answered([]),
      "daemon.report": () => answered({ build: BuildId.spelled("tend-2026.11.11-b4"), startedAt: "2026-11-11T09:15:00.000Z", phases: [], groups: [] }),
    },
  })
  const presses = pressesOf(() => {}, answersOn(client.call), seqIds())
  const view = render(<Surface text='root = Stack("stack", [Reports("Health")])' ports={{ ...portsFor({ data, now: FIXTURE_NOW, here: homeOf(data)!.id, inView: GARDEN_IN_VIEW }, presses, () => {}), writer: "tend" }} />)
  const build = await view.findByText("tend-2026.11.11-b4")
  const style = computedStyleOf(build, DESKTOP_LIGHT)
  expect([style.get("word-break") === "break-all", style.get("overflow-wrap")]).toEqual([false, "break-word"])
  expect(breakSegmentsOf(build)).toEqual(["tend-", "2026.", "11.", "11-", "b4"])
})

test("machine report cards align with the Health header on the left rather than centring on wide screens", async () => {
  const data = linkDownFixture()
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "machines.links": () => answered([]),
      "daemon.report": () => answered({ build: BuildId.spelled("tend-2026.11.11-b4"), startedAt: "2026-11-11T09:15:00.000Z", phases: [], groups: [] }),
    },
  })
  const presses = pressesOf(() => {}, answersOn(client.call), seqIds())
  const view = render(<Surface text='root = Stack("stack", [Reports("Health")])' ports={{ ...portsFor({ data, now: FIXTURE_NOW, here: homeOf(data)!.id, inView: GARDEN_IN_VIEW }, presses, () => {}), writer: "tend" }} />)
  const card = await view.findByRole("region", { name: "the machine you sit at" })
  const listStyle = computedStyleOf(card.parentElement!, DESKTOP_LIGHT)
  expect([listStyle.get("margin-inline") === "auto", listStyle.get("margin-left") === "auto"]).toEqual([false, false])
})
