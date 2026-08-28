import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { TendViewProvider, type TendBoardContext } from "tend/ui"

import WorkersView from "./tend.view"
import type { WorkerCard } from "./types"

afterEach(cleanup)

const boardContext = (
  sessions: TendBoardContext["sessions"],
): TendBoardContext => ({
  id: "workers",
  title: "Workers",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions,
  frame: null,
})

const aWorker = (id: string, displayName: string, card: WorkerCard) => ({
  id,
  displayName,
  alive: true,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: card, agent: null },
})

describe("the Workers view", () => {
  test("shows its approved empty state", () => {
    const context = boardContext([])
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "workers-title" }}>
        <WorkersView
          draw={null}
          sessions={[]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("No assigned tickets.")).toBeDefined()
  })

  test("proves the assigned ticket's state and facts on its standard card", () => {
    const worker = aWorker("worker-1", "TEN-15 · Ship workers", {
      title: "working",
      chips: ["TEN-15"],
      tone: "active" as const,
    })
    const context = boardContext([worker])
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "workers-title" }}>
        <WorkersView
          draw={null}
          sessions={[worker]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.getByText("working")).toBeDefined()
    expect(view.getByText("TEN-15").className).toContain("tend-chip")
    expect(
      view.getByText("TEN-15 · Ship workers").closest(".session-card--active"),
    ).not.toBeNull()
  })

  test("workers file under their project's section, the projectless last", () => {
    const workers = [
      aWorker("worker-1", "TEN-15 · Ship workers", {
        title: "working",
        chips: ["TEN-15"],
        tone: "active" as const,
        project: "Canvas",
      }),
      aWorker("worker-2", "TEN-17 · Polish templates", {
        title: "working",
        chips: ["TEN-17"],
        tone: "critical" as const,
      }),
    ]
    const context = boardContext(workers)
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "workers-title" }}>
        <WorkersView
          draw={null}
          sessions={workers}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    /* The named project files first; the projectless gather last. */
    const labels = Array.from(
      view.container.querySelectorAll(".section-label"),
    ).map((label) => label.textContent)
    expect(labels).toEqual(["Canvas", "No project"])
    expect(view.getByText("TEN-15 · Ship workers")).toBeDefined()

    /* The project is the section, not a chip on the card. */
    expect(view.queryByText("Canvas", { selector: ".tend-chip" })).toBeNull()

    /* Stacking a project seals its cards; the count keeps speaking and
       the other section stands untouched. */
    fireEvent.click(view.getByRole("button", { name: "Stack Canvas" }))
    expect(
      view.getByText("TEN-15 · Ship workers").closest("[inert]"),
    ).not.toBeNull()
    expect(
      view.getByRole("button", { name: "Unstack Canvas" }).textContent,
    ).toContain("1")
    expect(
      view.getByText("TEN-17 · Polish templates").closest("[inert]"),
    ).toBeNull()

    /* The projectless worker's fire marks its pressed stack. */
    fireEvent.click(view.getByRole("button", { name: "Stack No project" }))
    expect(
      view
        .getByRole("button", { name: "Unstack No project" })
        .querySelector(".tend-fire--critical"),
    ).not.toBeNull()
  })

  test("with no project anywhere, the plain list stands — no noise header", () => {
    const worker = aWorker("worker-1", "TEN-15 · Ship workers", {
      title: "working",
      chips: ["TEN-15"],
      tone: "active" as const,
    })
    const context = boardContext([worker])
    const view = render(
      <TendViewProvider runtime={{ context, titleId: "workers-title" }}>
        <WorkersView
          draw={null}
          sessions={[worker]}
          frame={null}
          stage={{ key: null, open: () => {}, close: () => {} }}
          rail={false}
          dispatch={async () => ({})}
        />
      </TendViewProvider>,
    )

    expect(view.queryByText("No project")).toBeNull()
    expect(view.getByText("TEN-15 · Ship workers")).toBeDefined()
  })
})
