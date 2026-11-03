import { afterEach, expect, test } from "bun:test"

import { TendViewProvider, type TendViewRuntime } from "../../../packages/kit/src/index"
import { cleanup, fireEvent, render } from "../../../packages/renderer/test-support/render"
import PrsView from "../../../examples/stations/brian/lib/pr-station/region"
import { DesignAdoptionFixture } from "./design-adoption-fixture"
import { getVisualState } from "./visual-fixtures"

afterEach(cleanup)

test("design-adoption mounts its Workers sample and then draws Pull Requests rows", () => {
  const view = render(<DesignAdoptionFixture />)
  expect(view.container.querySelector("[data-qa-station]")?.childElementCount).toBeGreaterThan(0)
  fireEvent.click(view.getByRole("button", { name: "Pull Requests" }))
  expect(view.container.querySelectorAll("[data-qa-station] [data-pr]").length).toBeGreaterThan(0)
})

test("the shell's Pull requests station (layout=m3prs) carries a draw the current view lists as rows", () => {
  const station = getVisualState("shell").snapshot!.stations.find((entry) => entry.id === "fixers")!
  const runtime = { station, titleId: "prs-title", now: 0 } as unknown as TendViewRuntime
  const view = render(
    <TendViewProvider runtime={runtime}>
      <PrsView draw={station.draw as never} sessions={station.sessions as never} frame={null} dispatch={async () => ({})} stage={{ key: null, open: () => {}, close: () => {} }} />
    </TendViewProvider>,
  )
  expect(view.container.querySelectorAll("[data-pr]").length).toBeGreaterThan(0)
})
