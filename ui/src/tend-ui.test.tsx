/**
 * `tend/ui`, the design system, tested the way an author meets it: render a
 * component inside a region and read what lands on screen. The runtime is
 * the only thing these components are given, so every test provides one and
 * nothing else.
 */

import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { useState, type ReactNode } from "react"

import type {
  TendBoardContext,
  TendBoardSession,
  TendMailboxPage,
  TendSessionMessage,
} from "./client"
import {
  installExternalLinkPort,
  openExternalHref,
} from "./external-links"
import {
  ActionButton,
  attentionToneOf,
  Chip,
  chipsThatFit,
  DefaultContextView,
  Disclosure,
  EmptyState,
  ExternalLink,
  GroupedSections,
  RegionActions,
  RegionAdd,
  refusalOf,
  controlKey,
  useControls,
  Row,
  Refusal,
  RegionFrame,
  Switch,
  RegionTitle,
  Section,
  TreeStack,
  treeOf,
  useSessionIndex,
  SessionCard,
  SessionList,
  SessionMail,
  SessionRow,
  SessionState,
  SessionTitle,
  SkeletonCard,
  Stamp,
  StatusNote,
  TendLoader,
  TendViewProvider,
  tokens,
  useContextView,
  useSelection,
  type SessionAffordances,
} from "./tend-ui"

afterEach(cleanup)

const aSession = (
  id: string,
  displayName: string,
  alive = true,
): TendBoardSession => ({
  id,
  displayName,
  alive,
  machine: "local",
  terminal: "zellij",
  mail: { revision: 0, count: 0 },
  card: { context: null, agent: null },
})

const aContext = (
  overrides: Partial<TendBoardContext> = {},
): TendBoardContext => ({
  id: "pr-babysitters",
  title: "PR Babysitters",
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  sessions: [],
  frame: null,
  ...overrides,
})

const someAffordances = (
  overrides: Partial<SessionAffordances> = {},
): SessionAffordances => ({
  takeOver: () => {},
  kill: () => {},
  revive: () => {},
  move: () => {},
  archive: () => {},
  rename: () => Promise.resolve(),
  messages: (_session, afterRevision) =>
    Promise.resolve({ messages: [], nextRevision: afterRevision }),
  send: () => Promise.resolve(),
  onPointerDown: () => {},
  isDragging: () => false,
  failureFor: () => undefined,
  ...overrides,
})

const inRegion = (
  children: ReactNode,
  context: TendBoardContext = aContext(),
  titleId = "context-title-0",
  affordances?: SessionAffordances,
  dispatch?: (action: string, input: object) => Promise<object>,
  cardOrder?: readonly string[],
) =>
  render(
    <TendViewProvider
      runtime={{
        context,
        titleId,
        ...(affordances === undefined ? {} : { affordances }),
        ...(dispatch === undefined ? {} : { dispatch }),
        ...(cardOrder === undefined ? {} : { cardOrder }),
      }}
    >
      {children}
    </TendViewProvider>,
  )

/** A session whose two card slots carry whatever the test stages. */
const aDrawnSession = (
  card: { readonly context?: unknown; readonly agent?: unknown },
  alive = true,
): TendBoardSession => ({
  ...aSession("sess-15", "PR #15 · registro auth", alive),
  card: { context: card.context ?? null, agent: card.agent ?? null },
})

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

  test("counts many in the plural", () => {
    const many = inRegion(
      <RegionTitle />,
      aContext({
        sessions: [aSession("a", "A"), aSession("b", "B"), aSession("c", "C")],
      }),
    )
    expect(many.getByText("3 sessions")).toBeDefined()
  })

  /* A "0" at glance size reads as a mark on the title bar rather than as
     nothing at all; the rule under the header already says the region is
     empty. */
  test("prints no count at all when the region holds nothing", () => {
    const none = inRegion(<RegionTitle />, aContext({ sessions: [] }))

    expect(none.container.querySelector(".context-region__count")).toBeNull()
    expect(none.queryByText("0 sessions")).toBeNull()
  })

  /* "Toolwrights" wrapped to "Toolwright / s" in a narrow column. The name
     runs on one line now and wears its whole self — the name, never a
     sentence about it. */
  test("carries the whole name as the heading's title", () => {
    const view = inRegion(
      <RegionTitle />,
      aContext({ title: "Toolwrights" }),
    )

    expect(view.getByRole("heading", { level: 2 }).getAttribute("title")).toBe(
      "Toolwrights",
    )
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

/* The shell's half of the + handshake, as the app really wires it: the
   header's slot element is state, its setter is the ref, and the interior
   renders `RegionAdd` under the same runtime. */
function RegionWithAdd({
  context = aContext(),
  add,
  addsSessions,
}: {
  readonly context?: TendBoardContext
  readonly add: ReactNode
  readonly addsSessions?: boolean
}) {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  return (
    <TendViewProvider
      runtime={{
        context,
        titleId: "context-title-0",
        titleActions: slot,
        onTitleActions: setSlot,
        ...(addsSessions === undefined ? {} : { addsSessions }),
      }}
    >
      <RegionTitle />
      {add}
    </TendViewProvider>
  )
}

describe("the region's +", () => {
  test("lands on the title line, right of the name, and presses through", () => {
    let pressed = 0
    const view = render(
      <RegionWithAdd
        add={<RegionAdd label="New worker" onPress={() => (pressed += 1)} />}
      />,
    )

    const button = view.getByRole("button", { name: "New worker" })
    expect(
      button.closest(".context-region__title-actions"),
    ).not.toBeNull()
    fireEvent.click(button)
    expect(pressed).toBe(1)
  })

  test("a shell that adds nothing here draws no + at all", () => {
    const view = render(
      <RegionWithAdd
        addsSessions={false}
        add={<RegionAdd label="New worker" onPress={() => {}} />}
      />,
    )
    expect(view.queryByRole("button", { name: "New worker" })).toBeNull()
    expect(view.container.querySelector(".region-add__glyph")).toBeNull()
  })

  test("a choosing + opens its panel and hands the content close", () => {
    const view = render(
      <RegionWithAdd
        add={
          <RegionAdd label="New plan">
            {(close) => (
              <button type="button" onClick={close}>
                Done
              </button>
            )}
          </RegionAdd>
        }
      />,
    )

    const button = view.getByRole("button", { name: "New plan" })
    expect(button.getAttribute("aria-haspopup")).toBe("dialog")
    fireEvent.click(button)
    expect(view.getByRole("dialog", { name: "New plan" })).toBeDefined()
    expect(button.getAttribute("aria-expanded")).toBe("true")

    fireEvent.click(view.getByRole("button", { name: "Done" }))
    expect(view.queryByRole("dialog")).toBeNull()
  })

  test("Esc closes the panel and claims the key from the shell", () => {
    const view = render(
      <RegionWithAdd
        add={<RegionAdd label="New plan">{() => <p>choices</p>}</RegionAdd>}
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "New plan" }))
    expect(view.getByRole("dialog")).toBeDefined()

    /* `fireEvent` answers false when the default was prevented — the mark
       the shell's own Esc listener yields to. */
    const claimed = !fireEvent.keyDown(document.body, {
      key: "Escape",
      cancelable: true,
    })
    expect(claimed).toBe(true)
    expect(view.queryByRole("dialog")).toBeNull()
  })

  test("a press outside the panel closes it; one inside does not", () => {
    const view = render(
      <RegionWithAdd
        add={
          <RegionAdd label="New plan">
            {() => <input type="text" aria-label="Ticket" />}
          </RegionAdd>
        }
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "New plan" }))

    fireEvent.pointerDown(view.getByRole("textbox", { name: "Ticket" }))
    expect(view.getByRole("dialog")).toBeDefined()

    fireEvent.pointerDown(document.body)
    expect(view.queryByRole("dialog")).toBeNull()
  })

  /* Home's tile row lends a slot marked worded: there the + is the kit's
     action-button with its verb written out, because the row already holds
     a + that means "another tab". The rail's title bar lends an unmarked
     slot and keeps the icon, its label spoken by aria alone. */
  test("wears its verb in a worded slot and only the glyph in the title bar", () => {
    function WordedSlot() {
      const [slot, setSlot] = useState<HTMLElement | null>(null)
      return (
        <TendViewProvider
          runtime={{
            context: aContext(),
            titleId: "context-title-0",
            titleActions: slot,
          }}
        >
          <span data-look="worded" ref={setSlot} />
          <RegionAdd label="New plan">{() => <p>choices</p>}</RegionAdd>
        </TendViewProvider>
      )
    }
    const worded = render(<WordedSlot />)
    /* The glyph is decoration; the name is the verb, and the verb is what
       the eye reads too. */
    const button = worded.getByRole("button", { name: "New plan" })
    expect(button.className).toContain("action-button")
    expect(button.textContent).toBe("+New plan")
    expect(button.getAttribute("aria-haspopup")).toBe("dialog")
    fireEvent.click(button)
    expect(worded.getByRole("dialog", { name: "New plan" })).toBeDefined()
    worded.unmount()

    const icon = render(
      <RegionWithAdd add={<RegionAdd label="New plan" onPress={() => {}} />} />,
    )
    const glyph = icon.getByRole("button", { name: "New plan" })
    expect(glyph.textContent).toBe("+")
    expect(glyph.className).not.toContain("action-button")
  })

  test("renders nothing where the shell lends no slot", () => {
    const view = inRegion(<RegionAdd label="New worker" onPress={() => {}} />)

    expect(view.queryByRole("button")).toBeNull()
  })

  test("a busy + disables itself and sways the leaf beside it", () => {
    const view = render(
      <RegionWithAdd
        add={<RegionAdd label="New worker" busy onPress={() => {}} />}
      />,
    )

    const button = view.getByRole("button", { name: "New worker" })
    expect((button as HTMLButtonElement).disabled).toBe(true)
    const loader = view.getByRole("status", { name: "Working…" })
    expect(loader.querySelector(".tend-loader__leaf")).not.toBeNull()
  })
})

describe("the +'s submit flow", () => {
  test("a panel form submits, closes on success, and prints the refusal on failure", async () => {
    let answers: Array<() => Promise<unknown>> = []
    const view = render(
      <RegionWithAdd
        add={
          <RegionAdd
            label="New plan"
            submitLabel="Plan"
            skeleton="Opening…"
            onSubmit={() => answers.shift()!()}
          >
            {() => <input aria-label="Ticket" />}
          </RegionAdd>
        }
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "New plan" }))
    expect(view.getByRole("dialog", { name: "New plan" })).toBeDefined()

    answers = [() => Promise.reject(new Error("No such ticket."))]
    fireEvent.click(view.getByRole("button", { name: "Plan" }))
    await view.findByRole("alert")
    expect(view.getByRole("alert").textContent).toBe("No such ticket.")
    expect(view.getByRole("dialog", { name: "New plan" })).toBeDefined()

    answers = [() => Promise.resolve({})]
    fireEvent.click(view.getByRole("button", { name: "Plan" }))
    await waitFor(() =>
      expect(view.queryByRole("dialog", { name: "New plan" })).toBeNull(),
    )
    expect(view.queryByRole("alert")).toBeNull()
  })

  test("an instant + owns its dispatch: skeleton while pending, refusal under the row", async () => {
    let settle: (value: unknown) => void = () => {}
    const view = render(
      <RegionWithAdd
        add={
          <RegionAdd
            label="Open shell"
            skeleton="Opening a shell…"
            onSubmit={() =>
              new Promise((resolve) => {
                settle = resolve
              })
            }
          />
        }
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "Open shell" }))
    expect(view.getByRole("status", { name: "Opening a shell…" })).toBeDefined()
    settle({})
    await waitFor(() =>
      expect(view.queryByRole("status", { name: "Opening a shell…" })).toBeNull(),
    )
  })
})

describe("a view's keyed hand", () => {
  test("useControls keeps busy, note and refusal per key, by the kit's refusal rule", async () => {
    const seen: string[] = []
    function Hand() {
      const controls = useControls((action) =>
        action === "ok"
          ? Promise.resolve({ stopped: 2 })
          : Promise.reject(new Error("")),
      )
      const ok = controls.state(controlKey("ok", 1))
      const bad = controls.state(controlKey("bad", 1))
      seen.push(`${ok.busy ?? false}/${ok.note ?? "-"}/${bad.failure ?? "-"}`)
      return (
        <>
          <button
            type="button"
            onClick={() =>
              controls.run(controlKey("ok", 1), "ok", {}, (answer) =>
                `stopped ${(answer as { stopped: number }).stopped}`,
              )
            }
          >
            ok
          </button>
          <button type="button" onClick={() => controls.run(controlKey("bad", 1), "bad", {})}>
            bad
          </button>
          <Refusal text={bad.failure} />
        </>
      )
    }
    const view = render(<Hand />)
    fireEvent.click(view.getByRole("button", { name: "ok" }))
    expect(seen.at(-1)).toBe("true/-/-")
    await waitFor(() => expect(seen.at(-1)).toBe("false/stopped 2/-"))
    fireEvent.click(view.getByRole("button", { name: "bad" }))
    await view.findByRole("alert")
    expect(view.getByRole("alert").textContent).toBe("Tend refused, and did not say why.")
    expect(controlKey("fix", 3075)).toBe("fix:3075")
    expect(refusalOf(new Error("Nope."))).toBe("Nope.")
    expect(refusalOf("string")).toBe("Tend refused, and did not say why.")
  })

  test("Refusal prints nothing for nothing", () => {
    const view = render(<Refusal />)
    expect(view.queryByRole("alert")).toBeNull()
  })
})

describe("a row with nothing behind it", () => {
  test("keeps the place, steps by depth, and opens on press", () => {
    let opened = 0
    const view = render(
      <Row dot="kept" name="Backfill fixtures" fact="launch lost" depth={2} id="slot-1" onOpen={() => (opened += 1)} trailing={<button type="button">Discard</button>} />,
    )
    const row = view.container.querySelector("[data-row=\"slot-1\"]") as HTMLElement
    expect(row.style.paddingLeft).toBe("calc(10px + 2 * 14px)")
    expect(view.getByText("launch lost")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Open Backfill fixtures" }))
    expect(opened).toBe(1)
    expect(view.getByRole("button", { name: "Discard" })).toBeDefined()
  })
})

describe("the loader and the skeleton card", () => {
  test("the leaf announces what it is waiting on", () => {
    const view = render(<TendLoader label="Preparing a clone…" />)

    const loader = view.getByRole("status", { name: "Preparing a clone…" })
    expect(loader.querySelector(".tend-loader__leaf")).not.toBeNull()
  })

  test("the skeleton card wears the card's paper and says it is loading", () => {
    const view = render(<SkeletonCard />)

    const card = view.getByRole("status", { name: "Preparing a session…" })
    expect(card.className).toContain("skeleton-card")
    expect(card.querySelectorAll(".skeleton-card__bar").length).toBeGreaterThan(1)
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

    const repair = inRegion(
      <RegionFrame />,
      aContext({
        frame: {
          kind: "unpinned-activation",
          detail: "This context was activated from its current files.",
        },
      }),
    )
    expect(
      repair.getByText("This context was activated from its current files.")
        .className,
    ).toContain("context-region__frame--warning")
  })
})

/* The humanized summary line a region's frame prints, read off the screen.
   The humanizer itself is private to tend/ui (the droppable copy is one
   self-contained file), so these tests speak to it through RegionFrame. */
const frameSummaryOf = (detail: string) =>
  inRegion(
    <RegionFrame />,
    aContext({ frame: { kind: "loop-failing", detail } }),
  ).container.querySelector(
    ".context-region__frame-summary",
  ) as HTMLElement

describe("the frame detail, spoken for humans", () => {
  test("a plain sentence stands as it is", () => {
    expect(frameSummaryOf("poll: gh timeout after 20s").textContent).toBe(
      "poll: gh timeout after 20s",
    )
  })

  test("a JSON envelope's own message is the line", () => {
    expect(
      frameSummaryOf(
        'linear exited with status 1. {"errors":[{"message":"Authentication required"}]}',
      ).textContent,
    ).toBe("linear exited with status 1 — Authentication required")
  })

  test("a presentable message wins over the envelope's bare message", () => {
    expect(
      frameSummaryOf(
        '{"userPresentableMessage":"Sign in again","message":"HTTP 401"}',
      ).textContent,
    ).toBe("Sign in again")
  })

  test("a truncated envelope falls back to the prose before it", () => {
    expect(
      frameSummaryOf(
        'linear exited with status 1. {"errors":[{"message":"Authentication requ',
      ).textContent,
    ).toBe("linear exited with status 1.")
  })

  test("a long detail is one sentence, and an unbroken one is capped", () => {
    expect(
      frameSummaryOf("the poll failed again. the poll failed again.")
        .textContent,
    ).toBe("the poll failed again.")
    const summary = frameSummaryOf("word ".repeat(60)).textContent ?? ""
    expect(summary.endsWith("…")).toBe(true)
    expect(summary.length).toBeLessThanOrEqual(140)
  })

  test("the summary line keeps the kind's temperature and tag", () => {
    const view = inRegion(
      <RegionFrame />,
      aContext({
        frame: {
          kind: "loop-failing",
          detail:
            'linear exited with status 1. {"errors":[{"message":"Authentication required"}]}',
        },
      }),
    )
    const line = view.getByText("linear exited with status 1 — Authentication required")
    expect(line.dataset.frameKind).toBe("loop-failing")
    expect(line.className).toContain("context-region__frame--critical")
    /* …and the raw print waits behind the disclosure. */
    expect(view.getByText("details")).toBeDefined()
  })

  test("a detail that needs no shortening wears no disclosure", () => {
    const view = inRegion(
      <RegionFrame />,
      aContext({ frame: { kind: "provisioning", detail: "Uploading the daemon." } }),
    )
    expect(view.queryByText("details")).toBeNull()
  })
})

describe("a session's state", () => {
  test("draws an accessible pulse, not a word, while it is running", () => {
    const view = inRegion(<SessionState session={aSession("s", "One", true)} />)

    const running = view.getByLabelText("running")
    expect(running.classList.contains("session-card__liveness")).toBe(true)
    expect(running.classList.contains("session-card__liveness--running")).toBe(
      true,
    )
    expect(running.getAttribute("title")).toBe("running")
    expect(running.textContent).toBe("")
  })

  test("draws an accessible idle dot, not a completion mark, when the agent settled", () => {
    const settled = {
      ...aSession("s", "One", true),
      conversation: {
        program: "pi",
        status: "idle" as const,
        revision: 1,
        epoch: 1,
        pendingRequests: 0,
      },
    }
    const view = inRegion(<SessionState session={settled} />)

    const mark = view.getByLabelText("idle")
    expect(mark.classList.contains("session-card__liveness--settled")).toBe(true)
    expect(mark.getAttribute("title")).toBe("idle")
    expect(mark.textContent).toBe("")
  })

  test("reads a stopped session as resting rather than an error", () => {
    const view = inRegion(<SessionState session={aSession("s", "One", false)} />)

    const resting = view.getByText("resting")
    expect(resting.classList.contains("session-card__liveness")).toBe(true)
    expect(resting.classList.contains("session-card__liveness--running")).toBe(
      false,
    )
    expect(resting.classList.contains("session-card__state--error")).toBe(false)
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

  /* A session at rest greys where it stands. Greying is the whole of what
     happens to it — the card keeps its slot, and it is still the card that
     wakes the session. */
  test("a session at rest wears the resting card", () => {
    const resting = inRegion(
      <SessionCard session={aSession("sess-17", "Three", false)} />,
    )
    const awake = inRegion(<SessionCard session={aSession("sess-18", "Four")} />)

    expect(
      resting.container
        .querySelector('[data-session-id="sess-17"]')
        ?.classList.contains("session-card--resting"),
    ).toBe(true)
    expect(
      awake.container
        .querySelector('[data-session-id="sess-18"]')
        ?.classList.contains("session-card--resting"),
    ).toBe(false)
  })
})

describe("the default card's slots", () => {
  test("prints the context slot's line; the agent's line wears the hand", () => {
    const view = inRegion(
      <SessionCard
        session={aDrawnSession({
          context: { title: "babysitting: CI green" },
          agent: { title: "poking CodeRabbit again in 5m" },
        })}
      />,
    )

    const contextLine = view.getByText("babysitting: CI green")
    const agentLine = view.getByText("poking CodeRabbit again in 5m")
    expect(contextLine.className).toContain("session-card__context-status")
    expect(contextLine.className).not.toContain("session-card__agent-status")
    expect(agentLine.className).toContain("session-card__agent-status")
  })

  test("renders a slot's chips as tend-chips in the draw's tone", () => {
    const view = inRegion(
      <SessionCard
        session={aDrawnSession({
          context: { chips: ["merge conflict"], tone: "warning" },
          agent: { chips: ["3 of 5 passing"], tone: "active" },
        })}
      />,
    )

    expect(view.getByText("merge conflict").className).toContain(
      "tend-chip--warning",
    )
    /* The card vocabulary says `active`; the chip palette speaks the same
       temperature as `positive`. */
    expect(view.getByText("3 of 5 passing").className).toContain(
      "tend-chip--positive",
    )
    expect(
      view.getByText("3 of 5 passing").closest(".session-card__slot--hand"),
    ).not.toBeNull()
    expect(
      view.getByText("merge conflict").closest(".session-card__slot--hand"),
    ).toBeNull()
  })

  /* A chip clamps at 140px and ends in an ellipsis, so what it says can be
     longer than what it prints; the tooltip is what the pointer gets back. */
  test("a chip carries its whole string as its tooltip", () => {
    const view = inRegion(
      <SessionCard
        session={aDrawnSession({
          context: { chips: ["docker-build-apps-and-push"] },
        })}
      />,
    )

    expect(
      view.getByText("docker-build-apps-and-push").getAttribute("title"),
    ).toBe("docker-build-apps-and-push")
  })

  test("the card wears the strongest tone either slot drew", () => {
    const view = inRegion(
      <SessionCard
        session={aDrawnSession({
          context: { tone: "warning" },
          agent: { tone: "critical" },
        })}
      />,
    )

    const card = view.container.querySelector('[data-session-id="sess-15"]')
    expect(card?.className).toContain("session-card--critical")
    expect(card?.className).not.toContain("session-card--warning")
  })

  test("a neutral draw leaves the card's face alone", () => {
    const view = inRegion(
      <SessionCard
        session={aDrawnSession({ context: { title: "quiet", tone: "neutral" } })}
      />,
    )

    const card = view.container.querySelector('[data-session-id="sess-15"]')
    expect(card?.className).toBe("session-card")
  })

  test("ignores a foreign shape in a slot without crashing", () => {
    const view = inRegion(
      <SessionCard
        session={aDrawnSession({
          context: { headline: "never printed", severity: 9 },
          agent: 42,
        })}
      />,
    )

    expect(view.queryByText("never printed")).toBeNull()
    expect(view.getByText("PR #15 · registro auth")).toBeDefined()
  })

  test("renders the matching subset of a partly foreign draw", () => {
    const view = inRegion(
      <SessionCard
        session={aDrawnSession({
          context: { title: 42, chips: ["ok", 7, null], tone: "loud" },
        })}
      />,
    )

    const chip = view.getByText("ok")
    expect(chip.className).toContain("tend-chip--neutral")
    expect(view.queryByText("42")).toBeNull()
    expect(view.queryByText("7")).toBeNull()
    expect(
      view.container.querySelector('[data-session-id="sess-15"]')?.className,
    ).toBe("session-card")
  })
})

/**
 * The arithmetic on its own, where a row's width and its chips' widths are
 * just numbers — which is the only way to test it, because the test DOM
 * draws nothing and hands every measurement back as zero.
 */
describe("how many chips fit a row", () => {
  const fit = (
    rowWidth: number,
    chipWidths: readonly number[],
    overflowWidth = 30,
    gap = 4,
  ) => chipsThatFit({ rowWidth, chipWidths, overflowWidth, gap })

  test("prints every chip when the row has room for all of them", () => {
    expect(fit(400, [100, 100, 100])).toBe(3)
  })

  test("keeps the row's end free for the +N", () => {
    /* Two chips measure 204 with the gap between them, which fits a row of
       230 on its own — and does not once the third chip has put a +N on the
       row's end. */
    expect(fit(230, [100, 100, 100])).toBe(1)
    expect(fit(250, [100, 100, 100])).toBe(2)
  })

  test("prints one chip however narrow the row", () => {
    expect(fit(40, [100, 100])).toBe(1)
  })

  test("prints every chip when there is no layout to read", () => {
    /* An undrawn row — a test DOM, the first pass anywhere — measures zero,
       and a zero is no evidence that anything does not fit. */
    expect(fit(0, [100, 100, 100])).toBe(3)
    expect(fit(250, [0, 0, 0])).toBe(3)
  })

  test("an empty row prints nothing", () => {
    expect(fit(250, [])).toBe(0)
  })
})

/**
 * The row itself. happy-dom draws nothing, so these tests stage a layout —
 * a width per chip and a width for the row — which is exactly the numbers a
 * browser would hand the same code.
 */
describe("a card's chip row", () => {
  const drawnAs = (width: (element: HTMLElement) => number) => {
    const drawn = ["offsetWidth", "clientWidth"].map(
      (property) =>
        [
          property,
          Object.getOwnPropertyDescriptor(HTMLElement.prototype, property),
        ] as const,
    )
    for (const [property] of drawn) {
      Object.defineProperty(HTMLElement.prototype, property, {
        configurable: true,
        get(this: HTMLElement) {
          return width(this)
        },
      })
    }
    return () => {
      for (const [property, descriptor] of drawn) {
        if (descriptor === undefined) {
          Reflect.deleteProperty(HTMLElement.prototype, property)
        } else {
          Object.defineProperty(HTMLElement.prototype, property, descriptor)
        }
      }
    }
  }

  /* Twenty pixels a character, a row 220 wide: "alpha" and its neighbours
     cannot all print, and the +N takes the row's end. */
  const asDrawn = (element: HTMLElement) =>
    element.className.includes("tend-chip-row")
      ? 220
      : (element.textContent?.length ?? 0) * 20

  const aChippedCard = () => (
    <SessionCard
      session={aDrawnSession({
        context: { chips: ["alpha", "bravo", "charlie"] },
      })}
    />
  )

  test("prints every chip when nothing can be measured", () => {
    const view = inRegion(aChippedCard())

    expect(view.getByText("alpha")).toBeDefined()
    expect(view.getByText("bravo")).toBeDefined()
    expect(view.getByText("charlie")).toBeDefined()
    expect(view.queryByRole("button", { name: /more/ })).toBeNull()
  })

  test("prints what fits and hands the rest to a +N", () => {
    const undo = drawnAs(asDrawn)
    try {
      const view = inRegion(aChippedCard())

      expect(view.getByText("alpha")).toBeDefined()
      expect(view.queryByText("bravo")).toBeNull()
      expect(view.queryByText("charlie")).toBeNull()
      expect(view.getByText("+2").className).toContain("tend-chip--overflow")
    } finally {
      undo()
    }
  })

  test("the +N reveals the labels the row could not print", () => {
    const undo = drawnAs(asDrawn)
    try {
      const view = inRegion(aChippedCard())
      const more = view.getByText("+2")
      expect(more.getAttribute("aria-expanded")).toBe("false")

      act(() => {
        fireEvent.click(more)
      })

      expect(more.getAttribute("aria-expanded")).toBe("true")
      const revealed = view.getByRole("list")
      expect(revealed.textContent).toContain("bravo")
      expect(revealed.textContent).toContain("charlie")
      /* Fixed against the chip's own box, so a scrolling column cannot cut
         it off. */
      expect(revealed.getAttribute("style")).toContain("left")

      act(() => {
        fireEvent.click(more)
      })
      expect(view.queryByRole("list")).toBeNull()
    } finally {
      undo()
    }
  })

  test("the keyboard reaches the +N and a scroll closes it again", () => {
    const undo = drawnAs(asDrawn)
    try {
      const view = inRegion(aChippedCard())
      const more = view.getByText("+2")
      expect(more.getAttribute("tabindex")).toBe("0")

      act(() => {
        fireEvent.focusIn(more)
      })
      expect(view.getByRole("list").textContent).toContain("bravo")

      act(() => {
        fireEvent.scroll(window)
      })
      expect(view.queryByRole("list")).toBeNull()
    } finally {
      undo()
    }
  })

  test("the +N speaks what it stands for", () => {
    const undo = drawnAs(asDrawn)
    try {
      const view = inRegion(aChippedCard())

      expect(view.getByText("+2").getAttribute("aria-label")).toBe(
        "2 more: bravo, charlie",
      )
    } finally {
      undo()
    }
  })
})

describe("a session card's authored trailing action", () => {
  test("renders after the open body and before Tend's icon actions", () => {
    const reached: string[] = []
    const view = inRegion(
      <SessionCard
        session={aSession("sess-15", "PR #15")}
        trailing={
          <button
            type="button"
            onClick={() => {
              reached.push("plan")
            }}
          >
            Plan
          </button>
        }
      />,
      aContext(),
      "context-title-0",
      someAffordances({
        takeOver: () => {
          reached.push("open")
        },
      }),
    )

    /* Open body, then the machine edge: the author's trailing action ahead
       of Tend's three icons. Mail lives inside the session, not here. */
    expect(
      view.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["PR #15", "Plan", "", "", ""])
    expect(view.getByLabelText("running")).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Plan" }))
    expect(reached).toEqual(["plan"])
  })
})

describe("a session's affordance icons", () => {
  test("an alive card offers rename, archive and kill — no revive", () => {
    const view = inRegion(
      <SessionCard session={aSession("sess-15", "PR #15")} />,
      aContext(),
      "context-title-0",
      someAffordances(),
    )

    expect(view.queryByRole("button", { name: "Revive PR #15" })).toBeNull()
    expect(
      view.getByRole("button", { name: "Rename PR #15" }).className,
    ).toContain("session-card__rename")
    expect(
      view.getByRole("button", { name: "Archive PR #15" }).className,
    ).toContain("session-card__archive")
    expect(
      view.getByRole("button", { name: "Kill PR #15" }).className,
    ).toContain("session-card__kill")
  })

  test("a dead card leads with revive, in 0.1.7's order", () => {
    const view = inRegion(
      <SessionCard session={aSession("sess-15", "PR #15", false)} />,
      aContext(),
      "context-title-0",
      someAffordances(),
    )

    const icons = Array.from(
      view.container.querySelectorAll(".icon-action"),
    ).map((button) => button.className)
    expect(icons).toHaveLength(4)
    expect(icons[0]).toContain("session-card__revive")
    expect(icons[1]).toContain("session-card__rename")
    expect(icons[2]).toContain("session-card__archive")
    expect(icons[3]).toContain("session-card__kill")
  })

  test("the icons reach the verbs they are named for", () => {
    const reached: string[] = []
    const view = inRegion(
      <SessionCard session={aSession("sess-15", "PR #15", false)} />,
      aContext(),
      "context-title-0",
      someAffordances({
        kill: () => {
          reached.push("kill")
        },
        revive: () => {
          reached.push("revive")
        },
        archive: () => {
          reached.push("archive")
        },
      }),
    )

    fireEvent.click(view.getByRole("button", { name: "Revive PR #15" }))
    fireEvent.click(view.getByRole("button", { name: "Archive PR #15" }))
    fireEvent.click(view.getByRole("button", { name: "Kill PR #15" }))
    expect(reached).toEqual(["revive", "archive", "kill"])
  })

  test("the pencil takes the card over with the rename form; Escape hands it back", () => {
    const view = inRegion(
      <SessionCard session={aSession("sess-15", "PR #15")} />,
      aContext(),
      "context-title-0",
      someAffordances(),
    )

    fireEvent.click(view.getByRole("button", { name: "Rename PR #15" }))
    const editing = view.container.querySelector(
      '[data-session-id="sess-15"]',
    )
    expect(editing?.className).toContain("session-card--editing")
    const input = view.getByLabelText(
      "Session display name",
    ) as HTMLInputElement
    expect(input.value).toBe("PR #15")

    fireEvent.keyDown(input.closest("form")!, { key: "Escape" })
    expect(view.queryByLabelText("Session display name")).toBeNull()
    expect(view.getByText("PR #15")).toBeDefined()
  })

  test("without affordances a card offers no icons", () => {
    const view = inRegion(<SessionCard session={aSession("sess-15", "PR #15")} />)

    expect(view.container.querySelector(".icon-action")).toBeNull()
  })
})

describe("the card's mail", () => {
  const withMail = (
    revision: number,
    count: number,
    id = "sess-15",
    displayName = "PR #15",
  ): TendBoardSession => ({
    ...aSession(id, displayName),
    mail: { revision, count },
  })

  const aMessage = (
    revision: number,
    from: TendSessionMessage["from"],
    body: string,
  ): TendSessionMessage => ({
    id: `msg-${revision}`,
    revision,
    from,
    body,
    createdAt: "2026-08-12T09:00:00.000Z",
  })

  /** A mailbox answered the way the read answers it: ascending, paged. */
  const mailboxOf = (
    held: readonly TendSessionMessage[],
    pageSize = 32,
  ): SessionAffordances["messages"] =>
    (_session, afterRevision) => {
      const page = held
        .filter((message) => message.revision > afterRevision)
        .slice(0, pageSize)
      return Promise.resolve({
        messages: page,
        nextRevision: page[page.length - 1]?.revision ?? afterRevision,
      })
    }

  const openMail = async (view: ReturnType<typeof inRegion>, label: string) => {
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: label }))
    })
  }

  /** A mailbox that answers only when the test says so, one page at a time —
   *  the way two reads end up in the air at once. */
  const heldMailbox = () => {
    const answers: Array<(page: TendMailboxPage) => void> = []
    const messages: SessionAffordances["messages"] = () =>
      new Promise<TendMailboxPage>((resolve) => {
        answers.push(resolve)
      })
    const settle = async (index: number, page: TendMailboxPage) => {
      await act(async () => {
        answers[index]!(page)
      })
    }
    /* A read that has been retired stops asking for the next page, so the
       call may not be there at all; answering it when it is proves that even
       a fully finished stale read lands nowhere. */
    const settleIfAsked = async (index: number, page: TendMailboxPage) => {
      if (answers[index] === undefined) return
      await settle(index, page)
    }
    return { answers, messages, settle, settleIfAsked }
  }

  test("counts the revisions the card's own cursor has not seen", () => {
    const view = inRegion(
      <SessionMail session={withMail(3, 3)} />,
      aContext(),
      "context-title-0",
      someAffordances(),
    )

    expect(
      view.getByRole("button", { name: "Mail for PR #15 — 3 unread of 3" }),
    ).toBeDefined()
    expect(
      view.container.querySelector(".session-card__mail-unread")?.textContent,
    ).toBe("3 unread")
  })

  test("an unspoken-to mailbox has nothing unread", () => {
    const view = inRegion(
      <SessionMail session={withMail(0, 0)} />,
      aContext(),
      "context-title-0",
      someAffordances(),
    )

    expect(
      view.getByRole("button", { name: "Mail for PR #15 — 0 unread of 0" }),
    ).toBeDefined()
    expect(view.container.querySelector(".session-card__mail-unread")).toBeNull()
  })

  test("without affordances the card offers no mail at all", () => {
    const view = inRegion(<SessionMail session={withMail(3, 3)} />)

    expect(view.container.querySelector(".session-card__mail")).toBeNull()
  })

  test("the drawer fetches nothing until it is opened", async () => {
    const asked: number[] = []
    const view = inRegion(
      <SessionMail session={withMail(1, 1)} />,
      aContext(),
      "context-title-0",
      someAffordances({
        messages: (session, afterRevision) => {
          asked.push(afterRevision)
          return mailboxOf([
            aMessage(1, { kind: "user" }, "ship it"),
          ])(session, afterRevision)
        },
      }),
    )

    expect(asked).toEqual([])
    expect(view.container.querySelector(".session-card__mail-drawer")).toBeNull()

    await openMail(view, "Mail for PR #15 — 1 unread of 1")

    expect(asked[0]).toBe(0)
    expect(view.getByText("ship it")).toBeDefined()
  })

  test("every author prints in its own voice — the agent's in the hand", async () => {
    const view = inRegion(
      <SessionMail session={withMail(3, 3)} />,
      aContext(),
      "context-title-0",
      someAffordances({
        messages: mailboxOf([
          aMessage(1, { kind: "user" }, "use the 3px ring"),
          aMessage(2, { kind: "agent", sessionId: "sess-15" }, "on it"),
          aMessage(3, { kind: "context", contextId: "workers" }, "review done"),
        ]),
      }),
    )

    await openMail(view, "Mail for PR #15 — 3 unread of 3")

    const voices = Array.from(
      view.container.querySelectorAll(".session-card__message"),
    ).map((entry) => [
      entry.getAttribute("data-author-kind"),
      entry.className.includes("session-card__message--hand") ? "hand" : "print",
    ])
    expect(voices).toEqual([
      ["user", "print"],
      ["agent", "hand"],
      ["context", "print"],
    ])
    expect(
      Array.from(
        view.container.querySelectorAll(".session-card__message-author"),
      ).map((entry) => entry.textContent),
    ).toEqual(["you", "sess-15", "workers"])
  })

  test("the drawer pages forward to the end of the mailbox", async () => {
    const held = Array.from({ length: 40 }, (_, index) =>
      aMessage(index + 1, { kind: "user" }, `line ${index + 1}`),
    )
    const asked: number[] = []
    const view = inRegion(
      <SessionMail session={withMail(40, 40)} />,
      aContext(),
      "context-title-0",
      someAffordances({
        messages: (session, afterRevision) => {
          asked.push(afterRevision)
          return mailboxOf(held)(session, afterRevision)
        },
      }),
    )

    await openMail(view, "Mail for PR #15 — 40 unread of 40")

    /* Ascending only: 0 → 32 → 40, then the empty page that ends it. */
    expect(asked).toEqual([0, 32, 40])
    expect(
      view.container.querySelectorAll(".session-card__message"),
    ).toHaveLength(40)
  })

  test("reading the mailbox advances the card's cursor past what it showed", async () => {
    const view = inRegion(
      <SessionMail session={withMail(2, 2)} />,
      aContext(),
      "context-title-0",
      someAffordances({
        messages: mailboxOf([
          aMessage(1, { kind: "user" }, "one"),
          aMessage(2, { kind: "user" }, "two"),
        ]),
      }),
    )

    await openMail(view, "Mail for PR #15 — 2 unread of 2")

    expect(
      view.getByRole("button", { name: "Mail for PR #15 — 0 unread of 2" }),
    ).toBeDefined()
    expect(view.container.querySelector(".session-card__mail-unread")).toBeNull()
  })

  test("a mailbox that will not open says why, and stays unread", async () => {
    const view = inRegion(
      <SessionMail session={withMail(2, 2)} />,
      aContext(),
      "context-title-0",
      someAffordances({
        messages: () =>
          Promise.reject(new Error("The session “sess-15” does not exist.")),
      }),
    )

    await openMail(view, "Mail for PR #15 — 2 unread of 2")

    expect(view.getByRole("alert").textContent).toBe(
      "The session “sess-15” does not exist.",
    )
    expect(
      view.getByRole("button", { name: "Mail for PR #15 — 2 unread of 2" }),
    ).toBeDefined()
  })

  test("the send affordance speaks one line, clears it, and reads the mailbox back", async () => {
    const spoken: Array<{ id: string; body: string }> = []
    const held: TendSessionMessage[] = []
    const view = inRegion(
      <SessionMail session={withMail(0, 0)} />,
      aContext(),
      "context-title-0",
      someAffordances({
        messages: (session, afterRevision) =>
          mailboxOf(held)(session, afterRevision),
        send: (session, body) => {
          spoken.push({ id: session.id, body })
          held.push(aMessage(held.length + 1, { kind: "user" }, body))
          return Promise.resolve()
        },
      }),
    )

    await openMail(view, "Mail for PR #15 — 0 unread of 0")
    const input = view.getByLabelText("Message PR #15") as HTMLInputElement
    fireEvent.input(input, { target: { value: "hold the PR" } })
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Send to PR #15" }))
    })

    expect(spoken).toEqual([{ id: "sess-15", body: "hold the PR" }])
    expect(input.value).toBe("")
    expect(view.getByText("hold the PR")).toBeDefined()
  })

  test("a refused send prints the daemon's sentence where the person is typing", async () => {
    const view = inRegion(
      <SessionMail session={withMail(0, 0)} />,
      aContext(),
      "context-title-0",
      someAffordances({
        send: () =>
          Promise.reject(
            new Error(
              'The mailbox for "sess-15" is full at 1000 messages; mail is bounded conversation, not a log.',
            ),
          ),
      }),
    )

    await openMail(view, "Mail for PR #15 — 0 unread of 0")
    const input = view.getByLabelText("Message PR #15") as HTMLInputElement
    fireEvent.input(input, { target: { value: "one more" } })
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Send to PR #15" }))
    })

    expect(view.getByRole("alert").textContent).toBe(
      'The mailbox for "sess-15" is full at 1000 messages; mail is bounded conversation, not a log.',
    )
    /* The line stays where it was typed, so nothing anyone wrote is lost. */
    expect(input.value).toBe("one more")
  })

  test("a read that lands after the drawer closed leaves the mail unread", async () => {
    const mailbox = heldMailbox()
    const view = inRegion(
      <SessionMail session={withMail(2, 2)} />,
      aContext(),
      "context-title-0",
      someAffordances({ messages: mailbox.messages }),
    )

    await openMail(view, "Mail for PR #15 — 2 unread of 2")
    /* Closed again before the mailbox answered. */
    await openMail(view, "Mail for PR #15 — 2 unread of 2")
    await mailbox.settle(0, {
      messages: [
        aMessage(1, { kind: "user" }, "one"),
        aMessage(2, { kind: "user" }, "two"),
      ],
      nextRevision: 2,
    })
    await mailbox.settleIfAsked(1, { messages: [], nextRevision: 2 })

    /* Nothing reached the screen, so nothing was read. */
    expect(
      view.getByRole("button", { name: "Mail for PR #15 — 2 unread of 2" }),
    ).toBeDefined()
    expect(view.container.querySelector(".session-card__mail-drawer")).toBeNull()
  })

  test("a slow read cannot overwrite the drawer a newer read filled", async () => {
    const mailbox = heldMailbox()
    const view = inRegion(
      <SessionMail session={withMail(5, 5)} />,
      aContext(),
      "context-title-0",
      someAffordances({ messages: mailbox.messages }),
    )

    await openMail(view, "Mail for PR #15 — 5 unread of 5")
    await openMail(view, "Mail for PR #15 — 5 unread of 5")
    await openMail(view, "Mail for PR #15 — 5 unread of 5")
    /* Two reads are in the air: the first open's, and the reopen's. */
    expect(mailbox.answers).toHaveLength(2)

    await mailbox.settle(1, {
      messages: [aMessage(5, { kind: "user" }, "the newer read")],
      nextRevision: 5,
    })
    await mailbox.settle(2, { messages: [], nextRevision: 5 })
    expect(view.getByText("the newer read")).toBeDefined()

    await mailbox.settle(0, {
      messages: [aMessage(1, { kind: "user" }, "the older read")],
      nextRevision: 1,
    })
    await mailbox.settleIfAsked(3, { messages: [], nextRevision: 1 })

    expect(view.queryByText("the older read")).toBeNull()
    expect(view.getByText("the newer read")).toBeDefined()
    expect(
      view.getByRole("button", { name: "Mail for PR #15 — 0 unread of 5" }),
    ).toBeDefined()
  })

  test("an empty line is not speech — nothing is sent", async () => {
    let sends = 0
    const view = inRegion(
      <SessionMail session={withMail(0, 0)} />,
      aContext(),
      "context-title-0",
      someAffordances({
        send: () => {
          sends += 1
          return Promise.resolve()
        },
      }),
    )

    await openMail(view, "Mail for PR #15 — 0 unread of 0")
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Send to PR #15" }))
    })

    expect(sends).toBe(0)
  })
})

describe("the card under the pointer", () => {
  test("hands its pointer-down to the shell with its session", () => {
    const seen: string[] = []
    const view = inRegion(
      <SessionCard session={aSession("sess-15", "PR #15")} />,
      aContext(),
      "context-title-0",
      someAffordances({
        onPointerDown: (_event, session) => {
          seen.push(session.id)
        },
      }),
    )

    fireEvent.pointerDown(
      view.container.querySelector('[data-session-id="sess-15"]')!,
      { pointerId: 4, button: 0 },
    )
    expect(seen).toEqual(["sess-15"])
  })

  test("wears the dragging face while the shell says it drags", () => {
    const view = inRegion(
      <SessionCard session={aSession("sess-15", "PR #15")} />,
      aContext(),
      "context-title-0",
      someAffordances({ isDragging: (session) => session.id === "sess-15" }),
    )

    expect(
      view.container.querySelector('[data-session-id="sess-15"]')?.className,
    ).toContain("session-card--dragging")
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
    expect(view.getByLabelText("running")).toBeDefined()
  })

  test("a draw outside the pinned shape renders as nothing matched", () => {
    const view = inRegion(
      <DefaultContextView />,
      aContext({ draw: { headline: "never printed" }, sessions: [] }),
    )

    expect(view.queryByText("never printed")).toBeNull()
  })
})

describe("the default region draw", () => {
  const aRegionDraw = () => ({
    note: "Assigned tickets, grouped the way Linear groups them.",
    sections: [
      {
        label: "Registro",
        items: [
          {
            key: "REG-12",
            title: "REG-12 · wheel picker snaps",
            chips: ["In Progress"],
            tone: "active",
            href: "https://linear.app/registro/REG-12",
            action: {
              label: "Plan",
              name: "plan",
              input: { identifier: "REG-12" },
            },
          },
        ],
      },
    ],
  })

  test("a loop-only context has a face: note, sections, facts, and a CTA", async () => {
    const calls: Array<{ action: string; input: object }> = []
    const view = inRegion(
      <DefaultContextView />,
      aContext({ draw: aRegionDraw(), sessions: [] }),
      "context-title-0",
      undefined,
      (action, input) => {
        calls.push({ action, input })
        return Promise.resolve({})
      },
    )

    expect(
      view.getByText("Assigned tickets, grouped the way Linear groups them."),
    ).toBeDefined()
    expect(view.getByText("Registro")).toBeDefined()
    expect(view.getByText("REG-12 · wheel picker snaps")).toBeDefined()
    expect(view.getByText("In Progress")).toBeDefined()
    const link = view.getByRole("link", { name: "Open" })
    expect(link.getAttribute("href")).toBe(
      "https://linear.app/registro/REG-12",
    )

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Plan" }))
    })
    expect(calls).toEqual([
      { action: "plan", input: { identifier: "REG-12" } },
    ])
  })

  test("a drawn section stacks flat — the count keeps speaking", () => {
    const view = inRegion(
      <DefaultContextView />,
      aContext({ draw: aRegionDraw(), sessions: [] }),
    )

    const arrow = view.getByRole("button", { name: "Stack Registro" })
    expect(arrow.getAttribute("aria-expanded")).toBe("true")
    fireEvent.click(arrow)
    /* Pressed cards are sealed, not removed. */
    expect(
      view.getByText("REG-12 · wheel picker snaps").closest("[inert]"),
    ).not.toBeNull()
    const pressed = view.getByRole("button", { name: "Unstack Registro" })
    expect(pressed.getAttribute("aria-expanded")).toBe("false")
    expect(pressed.textContent).toContain("1")
  })

  test("an item a session stands for renders the live card, not a row", () => {
    const draw = {
      sections: [
        {
          items: [
            {
              key: "REG-12",
              title: "REG-12 · wheel picker snaps",
              sessionId: "sess-15",
            },
          ],
        },
      ],
    }
    const view = inRegion(
      <DefaultContextView />,
      aContext({
        draw,
        sessions: [aSession("sess-15", "Plan REG-12 · wheel picker")],
      }),
    )

    expect(view.getByText("Plan REG-12 · wheel picker")).toBeDefined()
    expect(view.queryByText("REG-12 · wheel picker snaps")).toBeNull()
  })

  test("a session the draw did not place renders anyway — nothing hidden", () => {
    const view = inRegion(
      <DefaultContextView />,
      aContext({
        draw: aRegionDraw(),
        sessions: [aSession("sess-9", "moved in from another context")],
      }),
    )

    expect(view.getByText("REG-12 · wheel picker snaps")).toBeDefined()
    expect(view.getByText("moved in from another context")).toBeDefined()
  })

  test("a drawn section's plate carries the fire its session card wears", () => {
    const draw = {
      sections: [
        {
          label: "Registro",
          items: [
            {
              key: "REG-12",
              title: "REG-12 · wheel picker snaps",
              tone: "neutral",
              sessionId: "sess-15",
            },
          ],
        },
      ],
    }
    const view = inRegion(
      <DefaultContextView />,
      aContext({
        draw,
        sessions: [
          {
            ...aSession("sess-15", "Plan REG-12"),
            card: {
              context: { title: "planning" },
              agent: { title: "the branch will not rebase", tone: "critical" },
            },
          },
        ],
      }),
    )

    /* The context slot is quiet and the agent's is not; the section speaks
       for the card that is actually under it. */
    expect(
      view.container.querySelector('[data-session-id="sess-15"]')?.className,
    ).toContain("session-card--critical")
    expect(
      view
        .getByRole("button", { name: "Stack Registro" })
        .querySelector(".tend-fire--critical"),
    ).not.toBeNull()
  })

  test("a refused CTA prints the daemon's sentence until the next success", async () => {
    let refuse = true
    const view = inRegion(
      <DefaultContextView />,
      aContext({ draw: aRegionDraw(), sessions: [] }),
      "context-title-0",
      undefined,
      () =>
        refuse
          ? Promise.reject(new Error("REG-12 is no longer an assigned ticket."))
          : Promise.resolve({}),
    )

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Plan" }))
    })
    expect(
      view.getByRole("alert").textContent,
    ).toBe("REG-12 is no longer an assigned ticket.")

    refuse = false
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Plan" }))
    })
    expect(view.queryByRole("alert")).toBeNull()
  })
})

describe("the authored middle", () => {
  test("a disclosure holds its contents one click away, and a tick keeps it open", () => {
    const view = inRegion(
      <Disclosure label="the 2 workers inside checkout" count={2} summary={<p>checkout</p>}>
        <p>idempotency worker</p>
      </Disclosure>,
    )

    /* Closed by default: the worker is sealed under the pressed stack. */
    expect(
      view.getByText("idempotency worker").closest("[inert]"),
    ).not.toBeNull()
    const pressed = view.getByRole("button", {
      name: "Unstack the 2 workers inside checkout",
    })
    expect(pressed.getAttribute("aria-expanded")).toBe("false")
    expect(pressed.textContent).toContain("2")
    fireEvent.click(pressed)
    expect(view.getByText("idempotency worker").closest("[inert]")).toBeNull()
    expect(
      view
        .getByRole("button", { name: "Stack the 2 workers inside checkout" })
        .getAttribute("aria-expanded"),
    ).toBe("true")

    /* A snapshot tick re-renders the region; the stack stays dealt out. */
    view.rerender(
      <TendViewProvider
        runtime={{ context: aContext(), titleId: "context-title-0" }}
      >
        <Disclosure label="the 2 workers inside checkout" count={2} summary={<p>checkout</p>}>
          <p>idempotency worker</p>
        </Disclosure>
      </TendViewProvider>,
    )
    expect(view.getByText("idempotency worker").closest("[inert]")).toBeNull()
  })

  test("a disclosure is one frame: the edge line counts, burns, and carries the tree's verb", () => {
    const stops: string[] = []
    const view = inRegion(
      <Disclosure
        label="the 2 workers inside checkout"
        count={2}
        live
        summary={<p>checkout</p>}
        verb={
          <button type="button" onClick={() => stops.push("tree")}>
            Stop the work inside
          </button>
        }
      >
        <p>idempotency worker</p>
        <p>payment worker</p>
      </Disclosure>,
    )
    const pressed = view.getByRole("button", {
      name: "Unstack the 2 workers inside checkout",
    })
    expect(pressed.textContent).toContain("2 inside")
    /* Something inside is running: the row's running dot, on the edge line. */
    expect(pressed.querySelector(".tend-fire--live")).not.toBeNull()
    /* The verb stands beside the press, never inside it — its click is its own. */
    fireEvent.click(view.getByRole("button", { name: "Stop the work inside" }))
    expect(stops).toEqual(["tree"])
    expect(pressed.getAttribute("aria-expanded")).toBe("false")
    /* The frame is the folder's; the summary is its first layer. */
    const frame = view.container.querySelector(".disclosure")
    expect(frame?.getAttribute("data-open")).toBe("false")
    expect(frame?.firstElementChild?.textContent).toBe("checkout")
  })

  test("a disclosure prints the words it is handed on its edge", () => {
    const view = inRegion(
      <Disclosure
        label="the 2 pull requests stacked on #3075"
        count={2}
        edge="2 stacked on it"
        className="border-line"
        summary={<p>#3075</p>}
      >
        <p>#3078</p>
      </Disclosure>,
    )
    expect(
      view.getByRole("button", {
        name: "Unstack the 2 pull requests stacked on #3075",
      }).textContent,
    ).toContain("2 stacked on it")
    expect(
      view.container.querySelector(".disclosure")?.classList.contains("border-line"),
    ).toBe(true)
  })

  test("a section stacks flat, and the count keeps speaking", () => {
    const view = inRegion(
      <Section label="Board" count={2}>
        <p>idempotency worker</p>
        <p>payment worker</p>
      </Section>,
    )

    /* A section is a room: open by default, nothing sealed. */
    expect(view.getByText("idempotency worker").closest("[inert]")).toBeNull()
    const arrow = view.getByRole("button", { name: "Stack Board" })
    expect(arrow.getAttribute("aria-expanded")).toBe("true")

    fireEvent.click(arrow)
    expect(
      view.getByText("idempotency worker").closest("[inert]"),
    ).not.toBeNull()
    const pressed = view.getByRole("button", { name: "Unstack Board" })
    expect(pressed.getAttribute("aria-expanded")).toBe("false")
    expect(pressed.textContent).toContain("2")

    /* And the pressed stack deals back out. */
    fireEvent.click(pressed)
    expect(view.getByText("payment worker").closest("[inert]")).toBeNull()
  })

  test("a fire pressed inside marks the stack's edge", () => {
    const view = inRegion(
      <Section label="Board" count={1} tone="critical" defaultOpen={false}>
        <p>failing worker</p>
      </Section>,
    )

    expect(view.getByText("failing worker").closest("[inert]")).not.toBeNull()
    expect(
      view
        .getByRole("button", { name: "Unstack Board" })
        .querySelector(".tend-fire--critical"),
    ).not.toBeNull()
  })

  test("a session row is the session in miniature — dot, name, the agent's word", () => {
    const taken: string[] = []
    const view = inRegion(
      <SessionRow
        session={{
          ...aSession("worker-16", "checkout-tests"),
          card: {
            context: null,
            agent: { title: "rebasing onto main — tests green so far" },
          },
        }}
      />,
      aContext(),
      "context-title-0",
      someAffordances({ takeOver: (session) => taken.push(session.id) }),
    )

    expect(
      view.getByText("rebasing onto main — tests green so far"),
    ).toBeDefined()
    fireEvent.click(
      view.getByRole("button", { name: "Open checkout-tests — running" }),
    )
    expect(taken).toEqual(["worker-16"])
  })

  test("a resting session row says so to the screen reader", () => {
    const view = inRegion(
      <SessionRow session={aSession("worker-17", "api-docs", false)} />,
      aContext(),
      "context-title-0",
      someAffordances(),
    )
    expect(
      view.getByRole("button", { name: "Open api-docs — resting" }),
    ).toBeDefined()
    /* And dims with it, so the rail agrees with the column it folded out
       of — the hollow dot already said resting; this only keeps the two
       surfaces telling the same story. */
    expect(
      view.container
        .querySelector('[data-session-id="worker-17"]')
        ?.classList.contains("session-row--resting"),
    ).toBe(true)
  })

  test("a session row prints the name its holder knows, a fact, and its depth", () => {
    const view = inRegion(
      <SessionRow
        session={aSession("worker-18", "worker:5c10955a · Implement THE-4605", false)}
        name="Implement THE-4605"
        fact="returned"
        depth={2}
      />,
      aContext(),
      "context-title-0",
      someAffordances(),
    )
    /* The join key never prints; the goal is the name until the namer names it. */
    expect(
      view.getByRole("button", { name: "Open Implement THE-4605 — resting" }),
    ).toBeDefined()
    expect(view.queryByText(/5c10955a/)).toBeNull()
    expect(view.getByText("returned").classList.contains("session-row__fact")).toBe(
      true,
    )
    const row = view.container.querySelector<HTMLElement>(
      '[data-session-id="worker-18"]',
    )
    expect(row?.style.getPropertyValue("--row-depth")).toBe("2")
  })

  test("a session row's quiet actions archive, and kill only while alive", () => {
    const archived: string[] = []
    const killed: string[] = []
    const affordances = someAffordances({
      archive: (session) => archived.push(session.id),
      kill: (session) => killed.push(session.id),
    })
    const view = inRegion(
      <SessionRow session={aSession("worker-19", "audit copy")} actions="quiet" />,
      aContext(),
      "context-title-0",
      affordances,
    )
    fireEvent.click(view.getByRole("button", { name: "Kill audit copy" }))
    fireEvent.click(view.getByRole("button", { name: "Archive audit copy" }))
    expect(killed).toEqual(["worker-19"])
    expect(archived).toEqual(["worker-19"])

    /* At rest there is nothing to kill; Archive stays — it is the dismiss. */
    view.rerender(
      <TendViewProvider
        runtime={{ context: aContext(), titleId: "context-title-0", affordances }}
      >
        <SessionRow
          session={aSession("worker-20", "returned worker", false)}
          actions="quiet"
        />
      </TendViewProvider>,
    )
    expect(view.queryByRole("button", { name: "Kill returned worker" })).toBeNull()
    expect(
      view.getByRole("button", { name: "Archive returned worker" }),
    ).toBeDefined()
    /* And a row that offered no actions draws none. */
    view.rerender(
      <TendViewProvider
        runtime={{ context: aContext(), titleId: "context-title-0", affordances }}
      >
        <SessionRow session={aSession("worker-21", "plain row")} />
      </TendViewProvider>,
    )
    expect(view.queryByRole("button", { name: "Archive plain row" })).toBeNull()
  })

  test("an external link leaves, marked as leaving", () => {
    const view = inRegion(
      <ExternalLink href="https://github.com/pr/15">PR #15</ExternalLink>,
    )
    const link = view.getByRole("link", { name: /PR #15/ })
    expect(link.getAttribute("target")).toBe("_blank")
    expect(link.getAttribute("rel")).toBe("noreferrer")
  })

  /* A number on a row is a door too; dressed by its author, it is still the
     kit's link — it leaves the same way. */
  test("an external link wears the author's look when given one", () => {
    const view = inRegion(
      <ExternalLink href="https://github.com/pr/15" className="text-muted">
        #15
      </ExternalLink>,
    )
    const link = view.getByRole("link", { name: /#15/ })
    expect(link.className).toBe("text-muted")
    expect(link.getAttribute("target")).toBe("_blank")
  })

  test("the tokens speak the stylesheet's own names", () => {
    expect(tokens.color.muted).toBe("var(--muted)")
    expect(tokens.font.hand).toBe("var(--hand)")
    expect(tokens.space[4]).toBe("var(--space-4)")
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

describe("the high middle", () => {
  type Ticket = { readonly id: string; readonly on?: string }
  const chain = (items: readonly Ticket[]) =>
    treeOf(
      items,
      (ticket) => ticket.id,
      (ticket) => ticket.on,
    )

  test("treeOf keeps the caller's order and roots what it cannot reach", () => {
    const forest = chain([
      { id: "a" },
      { id: "b", on: "a" },
      { id: "c", on: "a" },
      { id: "d", on: "missing" },
      { id: "e", on: "f" },
      { id: "f", on: "e" },
    ])
    expect(forest.map((root) => root.key)).toEqual(["a", "d", "e"])
    expect(forest[0]!.children.map((child) => child.key)).toEqual(["b", "c"])
    /* The cycle roots at its first item and keeps the rest inside. */
    expect(forest[2]!.children.map((child) => child.key)).toEqual(["f"])
  })

  test("a TreeStack folds each fork in place, its plate counting the branch", () => {
    const forest = chain([
      { id: "40" },
      { id: "42", on: "40" },
      { id: "43", on: "40" },
      { id: "44", on: "43" },
    ])
    const view = inRegion(
      <TreeStack
        nodes={forest}
        row={(ticket) => <p>{`ticket ${ticket.id}`}</p>}
        speechFor={(ticket) => `#${ticket.id}`}
        toneOf={(ticket) => (ticket.id === "44" ? "critical" : "neutral")}
      />,
    )

    /* The run flows flat; the fork is sealed until walked into, and its
       plate carries the branch's count and its fire. */
    expect(view.getByText("ticket 42").closest("[inert]")).toBeNull()
    expect(view.getByText("ticket 44").closest("[inert]")).not.toBeNull()
    const plate = view.getByRole("button", { name: "Unstack #43" })
    expect(plate.textContent).toContain("2")
    expect(plate.querySelector(".tend-fire--critical")).not.toBeNull()
    fireEvent.click(plate)
    expect(view.getByText("ticket 44").closest("[inert]")).toBeNull()
    /* The section speaks for the whole tree. */
    expect(
      view.getByRole("button", { name: "Stack #40" }).textContent,
    ).toContain("4")
  })

  test("GroupedSections files the grouped, gathers the rest, or stands plain", () => {
    const grouped = inRegion(
      <GroupedSections
        items={[
          { name: "loose", place: undefined },
          { name: "filed", place: "Board" },
        ]}
        groupOf={(item) => item.place}
        ungrouped="No place"
        row={(item) => <p key={item.name}>{item.name}</p>}
      />,
    )
    const labels = Array.from(
      grouped.container.querySelectorAll(".section-label"),
    ).map((label) => label.textContent)
    expect(labels).toEqual(["Board", "No place"])
  })

  test("GroupedSections stands plain when nothing names a group", () => {
    const plain = inRegion(
      <GroupedSections
        items={[{ name: "loose", place: undefined }]}
        groupOf={(item) => item.place}
        ungrouped="No place"
        row={(item) => <p key={item.name}>{item.name}</p>}
      />,
    )
    expect(plain.queryByText("No place")).toBeNull()
    expect(plain.getByText("loose")).toBeDefined()
  })

  test("useSessionIndex joins by the card's key first, the fallback after", () => {
    const drawn = {
      ...aSession("sess-drawn", "#99 · misleading name"),
      card: { context: { key: "40" }, agent: null },
    }
    const named = aSession("sess-named", "#42 · by name")
    const keyless = aSession("sess-keyless", "no number here")
    let seen: {
      sessionFor: (key: string | number) => TendBoardSession | undefined
      unplaced: (known: Iterable<string | number>) => TendBoardSession[]
    } | null = null
    const Probe = () => {
      seen = useSessionIndex((session) => {
        const match = session.displayName.match(/^#(\d+) · /)
        return match === null ? undefined : Number(match[1])
      })
      return null
    }
    inRegion(
      <Probe />,
      aContext({ sessions: [drawn, named, keyless] }),
    )

    expect(seen!.sessionFor(40)?.id).toBe("sess-drawn")
    expect(seen!.sessionFor(42)?.id).toBe("sess-named")
    /* The drawn key wins over the name's number. */
    expect(seen!.sessionFor(99)).toBeUndefined()
    /* The keyless session is always unplaced — nothing hidden. */
    expect(seen!.unplaced([40, 42]).map(({ id }) => id)).toEqual([
      "sess-keyless",
    ])
  })

  test("useSessionIndex leaves the session that lost a shared key in the tail", () => {
    const withKey = (id: string, key: string): TendBoardSession => ({
      ...aSession(id, `${id} · both drawn #40`),
      card: { context: { key }, agent: null },
    })
    let seen: {
      sessionFor: (key: string | number) => TendBoardSession | undefined
      unplaced: (known: Iterable<string | number>) => TendBoardSession[]
    } | null = null
    const Probe = () => {
      seen = useSessionIndex()
      return null
    }
    inRegion(
      <Probe />,
      aContext({ sessions: [withKey("sess-a", "40"), withKey("sess-b", "40")] }),
    )

    /* One of them stands for #40; the other has no card anywhere, so it must
       still be reachable at the tail — otherwise it cannot be killed, moved
       or archived at all. */
    const placed = seen!.sessionFor(40)
    expect(placed).toBeDefined()
    const tail = seen!.unplaced([40]).map(({ id }) => id)
    expect(tail).toHaveLength(1)
    expect(tail[0]).not.toBe(placed!.id)
    expect(new Set([placed!.id, ...tail])).toEqual(
      new Set(["sess-a", "sess-b"]),
    )
  })

  test("a stacked card keeps its own state when the stack grows above it", () => {
    let dispatches = 0
    /* A dispatch that never settles: the button stays in flight, which is the
       state a remount would throw away. */
    const hang = () => {
      dispatches += 1
      return new Promise<object>(() => {})
    }
    const stack = (children: ReactNode) => (
      <TendViewProvider
        runtime={{
          context: aContext(),
          titleId: "context-title-0",
          dispatch: hang,
        }}
      >
        <Section label="Registro">{children}</Section>
      </TendViewProvider>
    )
    const twelve = (
      <ActionButton key="REG-12" action="plan" input={{ identifier: "REG-12" }}>
        Plan REG-12
      </ActionButton>
    )
    const view = render(stack(twelve))

    fireEvent.click(view.getByRole("button", { name: "Plan REG-12" }))
    expect(dispatches).toBe(1)

    /* A snapshot draws a new item above it — the cards move, they do not
       re-deal. */
    view.rerender(
      stack([
        <ActionButton
          key="REG-9"
          action="plan"
          input={{ identifier: "REG-9" }}
        >
          Plan REG-9
        </ActionButton>,
        twelve,
      ]),
    )

    const inFlight = view.getByRole("button", { name: "Plan REG-12" })
    expect(inFlight.getAttribute("aria-busy")).toBe("true")
    expect((inFlight as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(inFlight)
    expect(dispatches).toBe(1)
    /* And the new card is the one that is free to act. */
    const fresh = view.getByRole("button", { name: "Plan REG-9" })
    expect((fresh as HTMLButtonElement).disabled).toBe(false)
  })
})

describe("the strongest attention in a whole region", () => {
  test("a region with nothing the matter answers nothing", () => {
    expect(
      attentionToneOf(
        aContext({
          sessions: [aDrawnSession({ context: { title: "green", tone: "active" } })],
        }),
      ),
    ).toBeUndefined()
  })

  test("either card slot's fire is the region's fire, and critical outranks warning", () => {
    expect(
      attentionToneOf(
        aContext({
          sessions: [aDrawnSession({ agent: { title: "stuck", tone: "warning" } })],
        }),
      ),
    ).toBe("warning")
    expect(
      attentionToneOf(
        aContext({
          sessions: [
            aDrawnSession({ context: { title: "waiting", tone: "warning" } }),
            {
              ...aSession("sess-16", "PR #16"),
              card: { context: { title: "broke", tone: "critical" }, agent: null },
            },
          ],
        }),
      ),
    ).toBe("critical")
  })

  test("the frame Tend is showing marks the closed title too", () => {
    expect(
      attentionToneOf(
        aContext({
          frame: { kind: "reconnecting", detail: "The machine went away." },
        }),
      ),
    ).toBe("warning")
    expect(
      attentionToneOf(
        aContext({
          frame: { kind: "loop-failing", detail: "The loop threw." },
        }),
      ),
    ).toBe("critical")
    /* Provisioning is the region standing as it stands, not attention. */
    expect(
      attentionToneOf(
        aContext({
          frame: { kind: "provisioning", detail: "Bringing the machine up." },
        }),
      ),
    ).toBeUndefined()
  })

  test("an authored view's draw is its own payload — no fire is read from it", () => {
    expect(
      attentionToneOf(
        aContext({
          view: { href: "blob:authored", fingerprint: "f1" },
          draw: {
            sections: [
              { label: "Coincidence", items: [{ title: "X", tone: "critical" }] },
            ],
          },
        }),
      ),
    ).toBeUndefined()
    /* The card slots stay wire vocabulary even under an authored view. */
    expect(
      attentionToneOf(
        aContext({
          view: { href: "blob:authored", fingerprint: "f1" },
          sessions: [aDrawnSession({ agent: { title: "stuck", tone: "warning" } })],
        }),
      ),
    ).toBe("warning")
  })

  test("an object row the context drew calls just as loudly as a session", () => {
    expect(
      attentionToneOf(
        aContext({
          draw: {
            sections: [
              { label: "Registro", items: [{ title: "REG-12", tone: "warning" }] },
            ],
          },
        }),
      ),
    ).toBe("warning")
  })
})

describe("the card order inside a drawn section", () => {
  const twoSessions = [
    aSession("sess-a", "Alpha"),
    aSession("sess-b", "Bravo"),
  ]
  const drawnAs = (sessions: readonly TendBoardSession[]) =>
    aContext({
      sessions,
      draw: {
        sections: [
          {
            label: "Registro",
            items: [
              { title: "An object row", key: "object" },
              ...sessions.map((session) => ({
                title: session.displayName,
                sessionId: session.id,
              })),
            ],
          },
        ],
      },
    })

  const drawnTitles = (container: HTMLElement) =>
    Array.from(container.querySelectorAll(".session-card__title")).map(
      (title) => title.textContent,
    )

  test("with no order of the user's own, the section stands as the context drew it", () => {
    const view = inRegion(<DefaultContextView />, drawnAs(twoSessions))

    expect(drawnTitles(view.container)).toEqual([
      "An object row",
      "Alpha",
      "Bravo",
    ])
  })

  test("the user's order moves the session cards, and only them", () => {
    const view = inRegion(
      <DefaultContextView />,
      drawnAs(twoSessions),
      "context-title-0",
      undefined,
      undefined,
      ["sess-b", "sess-a"],
    )

    /* The object row keeps the slot the context gave it; the two session
       cards swap the slots they already occupied. */
    expect(drawnTitles(view.container)).toEqual([
      "An object row",
      "Bravo",
      "Alpha",
    ])
  })

  test("a session the order has never seen sits after the ones it has", () => {
    const sessions = [
      aSession("sess-a", "Alpha"),
      aSession("sess-new", "Newcomer"),
      aSession("sess-b", "Bravo"),
    ]
    const view = inRegion(
      <DefaultContextView />,
      drawnAs(sessions),
      "context-title-0",
      undefined,
      undefined,
      ["sess-b", "sess-a"],
    )

    expect(drawnTitles(view.container)).toEqual([
      "An object row",
      "Bravo",
      "Alpha",
      "Newcomer",
    ])
  })
})

describe("a link that leaves Tend", () => {
  /* The shell's opener is installed once, module-level; the runtime field is
     only how it reaches a kit that may not import it, so both halves are
     driven here the way the app drives them. */
  const linkIn = (opened?: string[]) => {
    installExternalLinkPort(
      opened === undefined
        ? undefined
        : {
            open: async (href) => {
              opened.push(href)
            },
          },
    )
    return render(
      <TendViewProvider
        runtime={{
          context: aContext(),
          titleId: "context-title-0",
          openExternal: openExternalHref,
        }}
      >
        <ExternalLink href="https://github.com/michiadas/tend/pull/40">
          Open
        </ExternalLink>
      </TendViewProvider>,
    )
  }

  afterEach(() => installExternalLinkPort())

  test("is handed to the shell, because a webview swallows the navigation", () => {
    const opened: string[] = []
    const view = linkIn(opened)

    /* `fireEvent` answers false when something called preventDefault — the
       navigation the webview would have swallowed never starts. */
    const navigated = fireEvent.click(view.getByRole("link", { name: "Open" }))

    expect(opened).toEqual(["https://github.com/michiadas/tend/pull/40"])
    expect(navigated).toBe(false)
  })

  test("still carries the address it points at, for anyone reading it", () => {
    const view = linkIn([])

    const link = view.getByRole("link", { name: "Open" }) as HTMLAnchorElement
    expect(link.getAttribute("href")).toBe(
      "https://github.com/michiadas/tend/pull/40",
    )
    expect(link.getAttribute("target")).toBe("_blank")
  })

  test("outside a shell the anchor is left to be an anchor", () => {
    const view = linkIn()

    const navigated = fireEvent.click(view.getByRole("link", { name: "Open" }))

    expect(navigated).toBe(true)
  })
})

/* ————— the selection ————— */

/** A list that picks the way every pickable list in Tend picks: plain, ⌘,
 *  ⇧; ⌘A and Esc on the container. */
function Picker({ order }: { readonly order: readonly string[] }) {
  const selection = useSelection(order)
  return (
    <div
      data-picker=""
      data-selected={[...selection.keys].sort().join(" ")}
      tabIndex={0}
      onKeyDown={(event) => selection.onKeyDown(event)}
    >
      {order.map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={selection.has(key)}
          onClick={(event) =>
            selection.pick(key, { extend: event.metaKey || event.ctrlKey, range: event.shiftKey })
          }
        >
          {key}
        </button>
      ))}
      <button type="button" onClick={() => selection.all()}>
        all
      </button>
      <button type="button" onClick={() => selection.none()}>
        none
      </button>
    </div>
  )
}

describe("useSelection", () => {
  afterEach(cleanup)
  const selected = (view: ReturnType<typeof render>) =>
    view.container.querySelector("[data-picker]")!.getAttribute("data-selected")

  test("a plain press picks one; ⌘ toggles; ⇧ spans from the anchor", () => {
    const view = render(<Picker order={["f0", "f1", "f2", "f3"]} />)
    fireEvent.click(view.getByRole("button", { name: "f1" }))
    expect(selected(view)).toBe("f1")
    expect(view.getByRole("button", { name: "f1" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(view.getByRole("button", { name: "f3" }), { metaKey: true })
    expect(selected(view)).toBe("f1 f3")
    fireEvent.click(view.getByRole("button", { name: "f3" }), { ctrlKey: true })
    expect(selected(view)).toBe("f1")
    /* The anchor is f3 (the last ⌘ press), so ⇧ on f0 spans f0..f3. */
    fireEvent.click(view.getByRole("button", { name: "f0" }), { shiftKey: true })
    expect(selected(view)).toBe("f0 f1 f2 f3")
    fireEvent.click(view.getByRole("button", { name: "f2" }))
    expect(selected(view)).toBe("f2")
  })

  test("all and none, by press and by key; Esc on nothing is left for the shell", () => {
    const view = render(<Picker order={["f0", "f1", "f2"]} />)
    const picker = view.container.querySelector("[data-picker]")!
    fireEvent.click(view.getByRole("button", { name: "all" }))
    expect(selected(view)).toBe("f0 f1 f2")
    fireEvent.click(view.getByRole("button", { name: "none" }))
    expect(selected(view)).toBe("")
    /* An Esc with nothing selected is not claimed — the shell's fold still fires. */
    expect(fireEvent.keyDown(picker, { key: "Escape" })).toBe(true)
    expect(fireEvent.keyDown(picker, { key: "a", metaKey: true })).toBe(false)
    expect(selected(view)).toBe("f0 f1 f2")
    expect(fireEvent.keyDown(picker, { key: "Escape" })).toBe(false)
    expect(selected(view)).toBe("")
  })

  test("keys that leave the order leave the selection", () => {
    const view = render(<Picker order={["f0", "f1", "f2"]} />)
    fireEvent.click(view.getByRole("button", { name: "all" }))
    view.rerender(<Picker order={["f0", "f2"]} />)
    expect(selected(view)).toBe("f0 f2")
    /* A range from the anchor still runs over what remains. */
    fireEvent.click(view.getByRole("button", { name: "f2" }), { shiftKey: true })
    expect(selected(view)).toBe("f0 f2")
  })
})

/* The region's own controls share the +'s slot: a row of a view's presses
   and switches on the title line. */
describe("the region's actions", () => {
  test("land in the title slot, in one row, and press through", () => {
    let pressed = 0
    const view = render(
      <RegionWithAdd
        add={
          <RegionActions>
            <button type="button" onClick={() => (pressed += 1)}>
              Refresh
            </button>
          </RegionActions>
        }
      />,
    )
    const button = view.getByRole("button", { name: "Refresh" })
    expect(button.closest("[data-region-actions]")).not.toBeNull()
    expect(
      button.closest(".context-region__title-actions") ??
        button.closest("[data-title-actions-for]"),
    ).not.toBeNull()
    button.click()
    expect(pressed).toBe(1)
  })

  test("render nothing without a slot", () => {
    const view = render(
      <TendViewProvider
        runtime={{ context: aContext(), titleId: "context-title-0" }}
      >
        <RegionActions>
          <button type="button">Refresh</button>
        </RegionActions>
      </TendViewProvider>,
    )
    expect(view.queryByRole("button", { name: "Refresh" })).toBeNull()
  })
})

describe("the kit's switch", () => {
  test("says its state, flips to the other one, and is inert without a flip", () => {
    const flips: boolean[] = []
    const view = render(
      <Switch label="Reviewing" on={false} onFlip={(on) => flips.push(on)} />,
    )
    const control = view.getByRole("switch", { name: "Reviewing" })
    expect(control.getAttribute("aria-checked")).toBe("false")
    control.click()
    expect(flips).toEqual([true])

    const inert = render(<Switch label="Fixing" on />)
    const still = inert.getByRole("switch", { name: "Fixing" })
    expect(still.getAttribute("aria-checked")).toBe("true")
    expect((still as HTMLButtonElement).disabled).toBe(true)
  })

  test("keeps its last state and puts its busy leaf inside the fixed-width track", () => {
    const view = render(
      <Switch label="Fixing" on busy onFlip={() => {}} />,
    )
    const control = view.getByRole("switch", { name: "Fixing" })
    expect(control.getAttribute("aria-checked")).toBe("true")
    expect(control.getAttribute("aria-busy")).toBe("true")
    expect((control as HTMLButtonElement).disabled).toBe(true)
    expect(control.querySelector(".tend-loader__leaf")).not.toBeNull()
    /* A 30px loader after the 30px track made a narrow region-actions row
       grow over the next switch. Busy paint belongs inside the track. */
    expect(view.queryByRole("status", { name: "Switching fixing…" })).toBeNull()
  })
})
