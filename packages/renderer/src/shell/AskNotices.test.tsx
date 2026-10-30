import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { useMemo } from "react"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import type { OpenAskSession, OpenAsksListing } from "../../../protocol/src/open-asks-wire"
import type { SessionAsk } from "../../../protocol/src/session-ask"
import type { AskNote, AskNotifierPort, WindowFocusPort } from "../platform/ask-notifier"
import { AskNotices } from "./AskNotices"

afterEach(cleanup)

const ask = (id: string, overrides: Partial<SessionAsk> = {}): SessionAsk => ({
  id,
  askedAt: "2026-10-26T09:00:00.000Z",
  raisedBy: { kind: "agent" },
  context: "Fixing the build",
  questions: [{ question: "Which branch?\nThe release one or the next one.", options: [], answer: { kind: "words" } }],
  wait: { waits: true },
  answer: null,
  ...overrides,
})

const session = (id: string, displayName: string, asks: readonly SessionAsk[]): OpenAskSession => ({
  id,
  displayName,
  stationId: "workers",
  stationTitle: "Workers",
  asks,
})

const listingOf = (...sessions: OpenAskSession[]): OpenAsksListing => ({
  hosts: [{ machine: "local", local: true, sessions }],
  unreachable: [],
})

type World = {
  listing: OpenAsksListing
  readonly notes: AskNote[]
  readonly opened: string[]
  questionsOpened: number
  focused: boolean
  readonly focusListeners: Set<() => void>
}

const worldOf = (listing: OpenAsksListing): World => ({ listing, notes: [], opened: [], questionsOpened: 0, focused: true, focusListeners: new Set() })

function Harness({ world, refreshKey, connected = true, inView = [] }: {
  readonly world: World
  readonly refreshKey: string
  readonly connected?: boolean
  readonly inView?: readonly string[]
}) {
  const readAsks = useMemo(() => async () => world.listing, [world])
  const notifier = useMemo<AskNotifierPort>(() => ({ notify: async (note) => { world.notes.push(note) } }), [world])
  const focus = useMemo<WindowFocusPort>(
    () => ({
      focused: () => world.focused,
      onFocus: (listener) => {
        world.focusListeners.add(listener)
        return () => world.focusListeners.delete(listener)
      },
    }),
    [world],
  )
  return (
    <AskNotices
      readAsks={readAsks}
      refreshKey={refreshKey}
      connected={connected}
      inView={new Set(inView)}
      notifier={notifier}
      focus={focus}
      onOpenSession={(id) => world.opened.push(id)}
      onOpenQuestions={() => { world.questionsOpened += 1 }}
    />
  )
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 10))

test("a new question from a session out of view raises one notice with who asks, the first line and that it waits, and Open goes there", async () => {
  const world = worldOf(listingOf())
  const view = render(<Harness world={world} refreshKey="a" />)
  await settle()
  expect(view.queryAllByRole("status")).toHaveLength(0)

  world.listing = listingOf(session("sess-fixer", "Fixer", [ask("ask:1")]))
  view.rerender(<Harness world={world} refreshKey="b" />)

  const notice = await waitFor(() => view.getByRole("status"))
  expect(within(notice).getByText("Fixer")).toBeDefined()
  expect(within(notice).getByText("Which branch?")).toBeDefined()
  expect(within(notice).getByText("waiting")).toBeDefined()
  expect(notice.textContent).not.toContain("The release one")
  fireEvent.click(within(notice).getByRole("button", { name: "Open" }))
  expect(world.opened).toEqual(["sess-fixer"])
  await waitFor(() => expect(view.queryAllByRole("status")).toHaveLength(0))
})

test("a question that does not wait carries no waiting chip", async () => {
  const world = worldOf(listingOf())
  const view = render(<Harness world={world} refreshKey="a" />)
  await settle()
  world.listing = listingOf(session("sess-fixer", "Fixer", [ask("ask:1", { wait: { waits: false, assumption: "main" } })]))
  view.rerender(<Harness world={world} refreshKey="b" />)
  const notice = await waitFor(() => view.getByRole("status"))
  expect(within(notice).queryByText("waiting")).toBeNull()
})

test("a new question from the session in view raises nothing", async () => {
  const world = worldOf(listingOf())
  const view = render(<Harness world={world} refreshKey="a" inView={["sess-fixer"]} />)
  await settle()
  world.focused = false
  world.listing = listingOf(session("sess-fixer", "Fixer", [ask("ask:1")]))
  view.rerender(<Harness world={world} refreshKey="b" inView={["sess-fixer"]} />)
  await settle()
  expect(view.queryAllByRole("status")).toHaveLength(0)
  expect(world.notes).toEqual([])
})

test("the first listing and the first listing after a reconnect raise nothing", async () => {
  const world = worldOf(listingOf(session("sess-fixer", "Fixer", [ask("ask:1")])))
  const view = render(<Harness world={world} refreshKey="a" />)
  await settle()
  expect(view.queryAllByRole("status")).toHaveLength(0)

  view.rerender(<Harness world={world} refreshKey="a" connected={false} />)
  world.listing = listingOf(session("sess-fixer", "Fixer", [ask("ask:1"), ask("ask:2")]))
  view.rerender(<Harness world={world} refreshKey="b" connected />)
  await settle()
  expect(view.queryAllByRole("status")).toHaveLength(0)

  world.listing = listingOf(session("sess-fixer", "Fixer", [ask("ask:1"), ask("ask:2"), ask("ask:3")]))
  view.rerender(<Harness world={world} refreshKey="c" connected />)
  await waitFor(() => expect(view.getAllByRole("status")).toHaveLength(1))
})

test("three questions in one update raise one notice that opens the Questions page", async () => {
  const world = worldOf(listingOf())
  const view = render(<Harness world={world} refreshKey="a" />)
  await settle()
  world.listing = listingOf(
    session("sess-fixer", "Fixer", [ask("ask:1"), ask("ask:2")]),
    session("sess-reviewer", "Reviewer", [ask("ask:3")]),
  )
  view.rerender(<Harness world={world} refreshKey="b" />)
  const notice = await waitFor(() => view.getByRole("status"))
  expect(view.getAllByRole("status")).toHaveLength(1)
  expect(notice.textContent).toContain("3 new questions")
  fireEvent.click(within(notice).getByRole("button", { name: "Open" }))
  expect(world.questionsOpened).toBe(1)
  expect(world.opened).toEqual([])
})

test("with the window away each new question goes to the system once; with it in front none does", async () => {
  const world = worldOf(listingOf())
  const view = render(<Harness world={world} refreshKey="a" />)
  await settle()

  world.listing = listingOf(session("sess-fixer", "Fixer", [ask("ask:1")]))
  view.rerender(<Harness world={world} refreshKey="b" />)
  await waitFor(() => view.getByRole("status"))
  expect(world.notes).toEqual([])

  world.focused = false
  world.listing = listingOf(
    session("sess-fixer", "Fixer", [ask("ask:1"), ask("ask:2", { wait: { waits: false, assumption: "main" } })]),
    session("sess-reviewer", "Reviewer", [ask("ask:3", { questions: [{ question: "Merge now?", options: [], answer: { kind: "words" } }] })]),
  )
  view.rerender(<Harness world={world} refreshKey="c" />)
  await waitFor(() => expect(world.notes).toHaveLength(2))
  expect(world.notes).toEqual([
    { title: "Fixer", body: "Which branch?" },
    { title: "Reviewer", body: "Waiting: Merge now?" },
  ])
  view.rerender(<Harness world={world} refreshKey="c" />)
  await settle()
  expect(world.notes).toHaveLength(2)
})

test("coming back to Tend after a system notice opens the session it named", async () => {
  const world = worldOf(listingOf())
  const view = render(<Harness world={world} refreshKey="a" />)
  await settle()
  world.focused = false
  world.listing = listingOf(session("sess-fixer", "Fixer", [ask("ask:1")]))
  view.rerender(<Harness world={world} refreshKey="b" />)
  await waitFor(() => expect(world.notes).toHaveLength(1))

  world.focused = true
  for (const listener of world.focusListeners) listener()
  expect(world.opened).toEqual(["sess-fixer"])
  await waitFor(() => expect(view.queryAllByRole("status")).toHaveLength(0))
  for (const listener of world.focusListeners) listener()
  expect(world.opened).toEqual(["sess-fixer"])
})

const noticesIn = (view: ReturnType<typeof render>) => Array.from(view.container.querySelectorAll("[data-ask-notice]"))
const reviewer = () => session("sess-reviewer", "Reviewer", [ask("ask:2", { questions: [{ question: "Merge now?", options: [], answer: { kind: "words" } }] })])

test("questions arriving across reads stand as one notice that counts them all, and the one left once the listing drops the other is named", async () => {
  const world = worldOf(listingOf())
  const view = render(<Harness world={world} refreshKey="a" />)
  await settle()

  const fixer = session("sess-fixer", "Fixer", [ask("ask:1", { wait: { waits: false, assumption: "main" } })])
  world.listing = listingOf(fixer)
  view.rerender(<Harness world={world} refreshKey="b" />)
  await waitFor(() => expect(noticesIn(view)).toHaveLength(1))

  world.listing = listingOf(fixer, reviewer())
  view.rerender(<Harness world={world} refreshKey="c" />)
  await waitFor(() => expect(noticesIn(view)[0]?.textContent).toContain("2 new questions"))
  expect(noticesIn(view)).toHaveLength(1)

  world.listing = listingOf(reviewer())
  view.rerender(<Harness world={world} refreshKey="d" />)
  await waitFor(() => expect(noticesIn(view)[0]?.textContent).toContain("Merge now?"))
  expect(noticesIn(view)).toHaveLength(1)
  expect(noticesIn(view)[0]?.textContent).not.toContain("new questions")
})

test("a waiting question merged into a standing notice keeps it from timing out", async () => {
  const world = worldOf(listingOf())
  const view = render(<Harness world={world} refreshKey="a" />)
  await settle()

  const fixer = session("sess-fixer", "Fixer", [ask("ask:1", { wait: { waits: false, assumption: "main" } })])
  world.listing = listingOf(fixer)
  view.rerender(<Harness world={world} refreshKey="b" />)
  const first = await waitFor(() => view.getByRole("status"))
  expect(within(first).queryByRole("progressbar", { name: "Time left" })).not.toBeNull()

  world.listing = listingOf(fixer, reviewer())
  view.rerender(<Harness world={world} refreshKey="c" />)
  await waitFor(() => expect(noticesIn(view)[0]?.textContent).toContain("2 new questions"))
  const merged = view.getByRole("status")
  expect(within(merged).getByText("waiting")).toBeDefined()
  expect(within(merged).queryByRole("progressbar", { name: "Time left" })).toBeNull()
})

test("a question closed or already raised, replayed when a machine's snapshot comes back, notifies nothing; a new one notifies once", async () => {
  const devboxOf = (...sessions: OpenAskSession[]): OpenAsksListing => ({
    hosts: [{ machine: "local", local: true, sessions: [] }, { machine: "devbox", local: false, sessions }],
    unreachable: [],
  })
  const closed = { at: "2026-10-30T12:40:00.000Z", by: { kind: "closed", closedBy: null, why: "withdrawn", elsewhere: false }, values: ["withdrawn"], delivery: { kind: "delivered", at: "2026-10-30T12:40:00.000Z" } } as const
  const gone: OpenAsksListing = { hosts: [{ machine: "local", local: true, sessions: [] }], unreachable: [{ machineId: "devbox", detail: "reconnecting" }] }
  const world = worldOf(devboxOf(session("sess-lead", "Backlog lead", [ask("ask:1"), ask("ask:2")])))
  world.focused = false
  const view = render(<Harness world={world} refreshKey="a" />)
  await settle()

  world.listing = devboxOf(session("sess-lead", "Backlog lead", [ask("ask:1", { answer: closed }), ask("ask:2")]))
  view.rerender(<Harness world={world} refreshKey="b" />)
  await settle()
  world.listing = gone
  view.rerender(<Harness world={world} refreshKey="c" />)
  await settle()
  world.listing = devboxOf(session("sess-lead", "Backlog lead", [ask("ask:1"), ask("ask:2")]))
  view.rerender(<Harness world={world} refreshKey="d" />)
  await settle()
  view.rerender(<Harness world={world} refreshKey="d" connected={false} />)
  world.listing = gone
  view.rerender(<Harness world={world} refreshKey="e" connected />)
  await settle()
  world.listing = devboxOf(session("sess-lead", "Backlog lead", [ask("ask:1"), ask("ask:2")]))
  view.rerender(<Harness world={world} refreshKey="f" connected />)
  await settle()
  expect(world.notes).toEqual([])

  world.listing = devboxOf(session("sess-lead", "Backlog lead", [ask("ask:1"), ask("ask:2"), ask("ask:3", { questions: [{ question: "Fresh?", options: [], answer: { kind: "words" } }] })]))
  view.rerender(<Harness world={world} refreshKey="g" />)
  await waitFor(() => expect(world.notes).toHaveLength(1))
  view.rerender(<Harness world={world} refreshKey="h" />)
  await settle()
  expect(world.notes).toEqual([{ title: "Backlog lead", body: "Waiting: Fresh?" }])
})
