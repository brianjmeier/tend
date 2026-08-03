/**
 * `tend/ui`, the design system, tested the way an author meets it: render a
 * component inside a region and read what lands on screen. The runtime is
 * the only thing these components are given, so every test provides one and
 * nothing else.
 */

import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"
import type { ReactNode } from "react"

import type { TendCanvasContext, TendCanvasSession } from "./client"
import {
  Chip,
  DefaultContextView,
  EmptyState,
  RegionFrame,
  RegionTitle,
  SessionCard,
  SessionList,
  SessionState,
  SessionTitle,
  Stamp,
  StatusNote,
  TendViewProvider,
  useContextView,
} from "./tend-ui"

afterEach(cleanup)

const aSession = (
  id: string,
  displayName: string,
  alive = true,
): TendCanvasSession => ({
  id,
  displayName,
  alive,
  machine: "local",
  terminal: "zellij",
  card: { context: null, agent: null },
})

const aContext = (
  overrides: Partial<TendCanvasContext> = {},
): TendCanvasContext => ({
  id: "pr-babysitters",
  title: "PR Babysitters",
  draw: null,
  view: null,
  sessions: [],
  frame: null,
  ...overrides,
})

const inRegion = (
  children: ReactNode,
  context: TendCanvasContext = aContext(),
  titleId = "context-title-0",
) =>
  render(
    <TendViewProvider runtime={{ context, titleId }}>
      {children}
    </TendViewProvider>,
  )

describe("the region's title", () => {
  test("prints the context's title as the region's heading", () => {
    const view = inRegion(<RegionTitle />, aContext({ title: "Workers" }))

    expect(view.getByRole("heading", { level: 2 }).textContent).toBe("Workers")
  })

  test("wears the id the region labels itself with", () => {
    const view = inRegion(<RegionTitle />, aContext(), "context-title-3")

    expect(view.getByRole("heading", { level: 2 }).id).toBe("context-title-3")
  })

  test("counts a lone session in the singular", () => {
    const view = inRegion(
      <RegionTitle />,
      aContext({ sessions: [aSession("sess-15", "PR #15")] }),
    )

    expect(view.getByText("1 session")).toBeDefined()
  })

  test("counts none and many in the plural", () => {
    const none = inRegion(<RegionTitle />, aContext({ sessions: [] }))
    expect(none.getByText("0 sessions")).toBeDefined()

    const many = inRegion(
      <RegionTitle />,
      aContext({
        sessions: [aSession("a", "A"), aSession("b", "B"), aSession("c", "C")],
      }),
    )
    expect(many.getByText("3 sessions")).toBeDefined()
  })

  test("lets an author add to the title line", () => {
    const view = inRegion(
      <RegionTitle>
        <Chip tone="warning">paused</Chip>
      </RegionTitle>,
    )

    expect(view.getByText("paused")).toBeDefined()
  })
})

describe("the region's frame", () => {
  test("prints Tend's line about the machinery, tagged with its kind", () => {
    const view = inRegion(
      <RegionFrame />,
      aContext({
        frame: { kind: "loop-failing", detail: "poll: gh timeout after 20s" },
      }),
    )

    const frame = view.getByText("poll: gh timeout after 20s")
    expect(frame.dataset.frameKind).toBe("loop-failing")
  })

  test("says nothing when there is no frame", () => {
    const view = inRegion(<RegionFrame />, aContext({ frame: null }))

    expect(view.container.querySelector("[data-frame-kind]")).toBeNull()
    expect(view.container.textContent).toBe("")
  })

  test("takes its temperature from the kind", () => {
    const critical = inRegion(
      <RegionFrame />,
      aContext({
        frame: {
          kind: "duplicate-id",
          detail: 'Directories alpha and beta both declare "shared".',
        },
      }),
    )
    expect(
      critical
        .getByText('Directories alpha and beta both declare "shared".')
        .className,
    ).toContain("context-region__frame--critical")

    const quiet = inRegion(
      <RegionFrame />,
      aContext({
        frame: { kind: "provisioning", detail: "Uploading the Tend daemon…" },
      }),
    )
    expect(quiet.getByText("Uploading the Tend daemon…").className).toContain(
      "context-region__frame--neutral",
    )
  })
})

describe("a session's state", () => {
  test("reads running while it is alive", () => {
    const view = inRegion(<SessionState session={aSession("s", "One", true)} />)

    expect(view.getByText("running")).toBeDefined()
  })

  test("reads not running once it is gone", () => {
    const view = inRegion(<SessionState session={aSession("s", "One", false)} />)

    expect(view.getByText("not running")).toBeDefined()
    expect(view.queryByText("running")).toBeNull()
  })
})

describe("a session's card", () => {
  test("shows the name a person gave the session", () => {
    const view = inRegion(
      <SessionCard session={aSession("sess-15", "PR #15 · registro auth")} />,
    )

    expect(view.getByText("PR #15 · registro auth")).toBeDefined()
  })

  test("falls back to the session id when there is no name", () => {
    const view = inRegion(<SessionTitle session={aSession("sess-15", "")} />)

    expect(view.getByText("sess-15")).toBeDefined()
  })

  test("carries the session it is for", () => {
    const view = inRegion(<SessionCard session={aSession("sess-16", "Two")} />)

    expect(
      view.container.querySelector('[data-session-id="sess-16"]'),
    ).not.toBeNull()
  })
})

describe("the session list", () => {
  test("renders one card per session, in the order the wire gave them", () => {
    const view = inRegion(
      <SessionList />,
      aContext({
        sessions: [
          aSession("sess-15", "PR #15"),
          aSession("sess-16", "PR #16"),
          aSession("sess-18", "PR #18", false),
        ],
      }),
    )

    const cards = Array.from(
      view.container.querySelectorAll("[data-session-id]"),
    )
    expect(cards.map((card) => card.getAttribute("data-session-id"))).toEqual([
      "sess-15",
      "sess-16",
      "sess-18",
    ])
  })

  test("says the region is empty when it holds no sessions", () => {
    const view = inRegion(<SessionList />, aContext({ sessions: [] }))

    expect(view.getByText("No active sessions.")).toBeDefined()
    expect(view.container.querySelector("[data-session-id]")).toBeNull()
  })

  test("lets an author put their own children in place of the cards", () => {
    const view = inRegion(
      <SessionList>
        <p>Nothing worth showing yet.</p>
      </SessionList>,
      aContext({ sessions: [aSession("sess-15", "PR #15")] }),
    )

    expect(view.getByText("Nothing worth showing yet.")).toBeDefined()
    expect(view.queryByText("PR #15")).toBeNull()
  })

  test("empty state carries the author's own words when given them", () => {
    const view = inRegion(<EmptyState>Waiting on the first PR.</EmptyState>)

    expect(view.getByText("Waiting on the first PR.")).toBeDefined()
  })
})

describe("the default view", () => {
  test("is the session list and nothing more", () => {
    const view = inRegion(
      <DefaultContextView />,
      aContext({ sessions: [aSession("sess-15", "PR #15 · registro auth")] }),
    )

    expect(view.getByText("PR #15 · registro auth")).toBeDefined()
    expect(view.getByText("running")).toBeDefined()
  })

  test("does not render the region's opaque draw", () => {
    const view = inRegion(
      <DefaultContextView />,
      aContext({ draw: { headline: "never printed" }, sessions: [] }),
    )

    expect(view.queryByText("never printed")).toBeNull()
  })
})

describe("the atoms", () => {
  test("a chip wears the tone it was given", () => {
    const view = inRegion(
      <>
        <Chip>quiet</Chip>
        <Chip tone="positive">green</Chip>
        <Chip tone="warning">amber</Chip>
        <Chip tone="critical">red</Chip>
      </>,
    )

    expect(view.getByText("quiet").className).toContain("tend-chip--neutral")
    expect(view.getByText("green").className).toContain("tend-chip--positive")
    expect(view.getByText("amber").className).toContain("tend-chip--warning")
    expect(view.getByText("red").className).toContain("tend-chip--critical")
  })

  test("a stamp only stamps for the tones that stamp", () => {
    const view = inRegion(
      <>
        <Stamp>idle</Stamp>
        <Stamp tone="positive">running</Stamp>
        <Stamp tone="critical">not running</Stamp>
      </>,
    )

    expect(view.getByText("idle").className).toBe("session-card__state")
    expect(view.getByText("running").className).toContain(
      "session-card__state--running",
    )
    expect(view.getByText("not running").className).toContain(
      "session-card__state--error",
    )
  })

  test("a status note prints the author's words in their tone", () => {
    const view = inRegion(<StatusNote text="Two PRs are stuck" tone="warning" />)

    expect(view.getByText("Two PRs are stuck").className).toContain(
      "context-region__margin-note--warning",
    )
  })
})

describe("the region runtime", () => {
  function ContextTitle() {
    return <span>{useContextView().title}</span>
  }

  test("hands a view the context it is rendering", () => {
    const view = inRegion(<ContextTitle />, aContext({ title: "Planner" }))

    expect(view.getByText("Planner")).toBeDefined()
  })

  test("refuses to render outside a region", () => {
    expect(() => render(<ContextTitle />)).toThrow(
      "Tend view components must be rendered inside a region.",
    )
  })
})
