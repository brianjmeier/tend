import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import { TendViewProvider, type TendCanvasContext } from "tend/ui"

import WorkersView from "./tend.view"

afterEach(cleanup)

const canvasContext = (
  sessions: TendCanvasContext["sessions"],
): TendCanvasContext => ({
  id: "workers",
  title: "Workers",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

describe("the Workers view", () => {
  test("shows its approved empty state", () => {
    const context = canvasContext([])
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "workers-title" }}>
        <WorkersView
          draw={null}
          sessions={[]}
          frame={null}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("No assigned tickets.")).toBeDefined()
  })

  test("proves the assigned ticket's state and facts on its standard card", () => {
    const worker = {
      id: "worker-1",
      displayName: "TEN-15 · Ship workers",
      alive: true,
      machine: "local",
      terminal: "zellij",
      mail: { revision: 0, count: 0 },
      card: {
        context: {
          title: "working",
          chips: ["TEN-15", "Canvas"],
          tone: "active" as const,
        },
        agent: null,
      },
    }
    const context = canvasContext([worker])
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "workers-title" }}>
        <WorkersView
          draw={null}
          sessions={[worker]}
          frame={null}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("working")).toBeDefined()
    expect(view.getByText("TEN-15").className).toContain("tend-chip")
    expect(view.getByText("Canvas").className).toContain("tend-chip")
    expect(
      view.getByText("TEN-15 · Ship workers").closest(".session-card--active"),
    ).not.toBeNull()
  })
})
