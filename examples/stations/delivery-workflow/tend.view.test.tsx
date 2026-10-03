/**
 * The delivery view, tested the way the shell meets it: render the region
 * with the runtime the shell wraps it in, press what a person presses, read
 * what it says. Behaviour and the words — never a snapshot.
 *
 * The truth these tests hold the view to (frontend-contract.md):
 * - sessions are the props' current sessions; a recorded child not among
 *   them is "not on this board · location unknown from here", never done;
 * - the receipt and the source flag are printed as history/existence, never
 *   as readiness; report text is flagged unreviewed and not shown as done;
 * - only declared actions get presses, `move` never, redirect never; Pause
 *   and Resume only once a draw reports admission, and then Pause prints
 *   abort ACCEPTANCE beside observed transcript status (never "stopped"),
 *   Resume reopens admission and restarts nothing, a late or older reading
 *   never regresses a newer one, and an unreadable answer invents nothing;
 *   the map and the list are one model.
 */

import "../../../packages/renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor, within } from "@ui/test-support/render"
import { useState } from "react"

import {
  TendViewProvider,
  type RegionProps,
  type RegionStage,
  type SessionAffordances,
  type TendBoardStation,
} from "tend/kit"

import DeliveryView, {
  ABORT_WORD,
  ADMISSION_GOVERNS,
  ADMISSION_UNKNOWN,
  CLAIMS_NOT_READ,
  CLAIM_WORD,
  CURRENT_ADMISSION,
  Desk,
  NOT_IMPLEMENTED,
  NOT_OBSERVED,
  NO_TARGETS,
  PAUSE_PENDING,
  PAUSE_UNREADABLE,
  PLACE_WORD,
  RECEIPT_IS_HISTORY,
  REPORT_IS_UNREVIEWED,
  RESUME_PENDING,
  RESUME_TAIL,
  RESUME_UNREADABLE,
  STILL_RUNNING,
  TRANSCRIPT_NOT_REPORTED,
  decodePause,
  forestOf,
  lifeOf,
  modelOf,
  newerAdmission,
  present,
  sessionKey,
  type Admission,
  type Worker,
} from "./tend.view"
import type { ChildClaim, DeliveryDraw } from "./types"

afterEach(cleanup)

/* ————— fixtures ————— */

const AT = Date.parse("2026-10-02T12:00:00.000Z")
const hoursAgo = (hours: number): string => new Date(AT - hours * 3_600_000).toISOString()

const aSession = (id: string, over: Partial<Worker> = {}): Worker => ({
  id,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fixture",
  mail: { revision: 0, count: 0 },
  card: { station: null, agent: null },
  ...over,
})

const talking = (status: "idle" | "running" | "compacting" | "waiting" | "exited", model?: string): NonNullable<Worker["conversation"]> => ({
  program: "delivery-peer",
  status,
  revision: 1,
  epoch: 1,
  pendingRequests: 0,
  ...(model === undefined ? {} : { model }),
})

const aDraw = (over: Partial<DeliveryDraw> = {}): DeliveryDraw => ({
  stationId: "delivery",
  source: null,
  activationReceipt: null,
  children: [],
  sessions: [],
  ...over,
})

const aClaim = (key: string, over: Partial<ChildClaim> = {}): ChildClaim => ({
  key,
  brief: `Implement chunk ${key} and report evidence`,
  originSessionId: null,
  displayName: `Chunk ${key} (fixture)`,
  status: "spawned",
  ...over,
})

const aReceipt = (): NonNullable<DeliveryDraw["activationReceipt"]> => ({
  requestId: "worker-create",
  stationId: "review",
  sourceDigest: "sha256:fixture",
  destinationName: "review",
  activation: { machine: "local", fingerprint: "fp-1", revision: 3 },
  viewStatus: "built",
})

/** The originating station's draw: a configured destination with a source
 *  on disk and an accepted activation recorded earlier. */
const originatingDraw = (over: Partial<DeliveryDraw> = {}): DeliveryDraw =>
  aDraw({ source: { directory: "/root/stations/review", retained: true }, activationReceipt: aReceipt(), ...over })

type Opened = Array<{ readonly id: string; readonly how: string | undefined }>

const aStage = (over: Partial<RegionStage> = {}): RegionStage & { readonly opened: Opened; readonly closed: number[] } => {
  const opened: Opened = []
  const closed: number[] = []
  return {
    key: null,
    open: (key, how) => opened.push({ id: key, how }),
    close: () => closed.push(1),
    opened,
    closed,
    ...over,
  }
}

const recorder = (answers: Record<string, (input: object) => Promise<object>> = {}) => {
  const calls: Array<{ readonly action: string; readonly input: object }> = []
  const dispatch: RegionProps["dispatch"] = (action, input) => {
    calls.push({ action, input })
    return (answers[action] ?? (() => Promise.resolve({})))(input)
  }
  return { calls, dispatch }
}

const propsOf = (over: Partial<RegionProps<DeliveryDraw>> = {}): RegionProps<DeliveryDraw> => ({
  draw: aDraw(),
  sessions: [],
  frame: null,
  dispatch: () => Promise.resolve({}),
  stage: aStage(),
  ...over,
})

const boardSessions = (sessions: readonly Worker[]): TendBoardStation["sessions"] => sessions as unknown as TendBoardStation["sessions"]

/** The declared actions as the shell's station carries them: an array of
 *  descriptors with the backend's own titles; `pause` and `resume` take no
 *  input, `spawn` does. */
const TITLE: Readonly<Record<string, string>> = { inspect: "Inspect", spawn: "Spawn child", report: "Report", pause: "Pause", resume: "Resume admission" }
const declaredFixture = (names: readonly string[]): NonNullable<TendBoardStation["actions"]> =>
  names.map((name) => ({ name, title: TITLE[name] ?? name, takesInput: name === "spawn" || name === "report", ...(name === "inspect" ? { primary: true as const } : {}) }))

const aStation = (props: RegionProps<DeliveryDraw>, actions?: readonly string[]): TendBoardStation => ({
  id: "delivery",
  title: "Delivery",
  updatedRevision: 0,
  draw: props.draw,
  view: null,
  pendingVersion: null,
  sessions: boardSessions(props.sessions),
  frame: props.frame === null ? null : { kind: props.frame.kind as never, detail: props.frame.detail },
  ...(actions === undefined ? {} : { actions: declaredFixture(actions) }),
})

const affordancesWith = (rename: SessionAffordances["rename"]): SessionAffordances => ({
  takeOver: () => {},
  revive: () => {},
  move: () => {},
  archive: () => {},
  archiving: () => {},
  rename,
  messages: () => Promise.resolve({} as never),
  send: () => Promise.resolve(),
  onPointerDown: () => {},
  isDragging: () => false,
  failureFor: () => undefined,
})

/** The region as StationPage renders it: the runtime, the title slot lent,
 *  and the station's declared action names when the test says so — absent
 *  by default, as a copy without the admission control would be. */
function Harness({
  props,
  slot = true,
  affordances,
  actions,
}: {
  readonly props: RegionProps<DeliveryDraw>
  readonly slot?: boolean
  readonly affordances?: SessionAffordances
  readonly actions?: readonly string[]
}) {
  const [host, setHost] = useState<HTMLElement | null>(null)
  return (
    <TendViewProvider
      runtime={{
        station: aStation(props, actions),
        titleId: "station-title-0",
        now: AT,
        titleActions: host,
        addsSessions: true,
        stage: props.stage,
        dispatch: props.dispatch,
        ...(affordances === undefined ? {} : { affordances }),
      }}
    >
      {slot ? <span data-title-actions-for="delivery" ref={setHost} /> : null}
      <DeliveryView {...props} />
    </TendViewProvider>
  )
}

/** A board with a caller, its child here, a child recorded elsewhere and a
 *  pending claim — the shapes the contract names. */
const aBoard = () => {
  const worker = aSession("sess-worker-1111", { displayName: "Extract", conversation: talking("running", "review-model"), createdAt: hoursAgo(3), lastActiveAt: hoursAgo(2) })
  const child = aSession("sess-child-2222", { displayName: "Chunk a", conversation: talking("idle"), parentId: worker.id, createdAt: hoursAgo(1) })
  const resting = aSession("sess-rest-3333", { displayName: "Old shell", alive: false })
  const children = [
    aClaim("a", { originSessionId: worker.id, sessionId: child.id, status: "spawned", result: "Chunk A implementation ready for independent review" }),
    aClaim("b", { originSessionId: worker.id, sessionId: "sess-gone-4444", status: "spawned" }),
    aClaim("c", { originSessionId: null, status: "pending" }),
  ]
  return { worker, child, resting, children, sessions: [worker, child, resting] }
}

/** Words the view must never print about a child or a destination. */
const NEVER_SAID = /\b(ready|completed?|finished)\b/i

/* ————— the model ————— */

describe("the model both renderings read", () => {
  test("a session's life state comes from its public facts only", () => {
    expect(lifeOf({ alive: false })).toBe("resting")
    expect(lifeOf({ alive: true })).toBe("settled")
    expect(lifeOf({ alive: true, conversation: { status: "running", pendingRequests: 0 } })).toBe("working")
    expect(lifeOf({ alive: true, conversation: { status: "compacting", pendingRequests: 0 } })).toBe("working")
    expect(lifeOf({ alive: true, conversation: { status: "waiting", pendingRequests: 0 } })).toBe("needs")
    expect(lifeOf({ alive: true, conversation: { status: "idle", pendingRequests: 2 } })).toBe("needs")
    expect(lifeOf({ alive: true, conversation: { status: "idle", pendingRequests: 0 } })).toBe("settled")
    expect(lifeOf({ alive: true, conversation: { status: "exited", pendingRequests: 0 } })).toBe("resting")
  })

  test("a child's place is a join of its recorded identity against the current sessions — nothing more", () => {
    const board = aBoard()
    const model = modelOf(aDraw({ children: board.children }), board.sessions, "delivery")
    const [a, b, c] = model.children
    expect(a?.place).toBe("here")
    expect(a?.session?.id).toBe(board.child.id)
    expect(a?.origin).toMatchObject({ kind: "session", id: board.worker.id })
    expect(b?.place).toBe("elsewhere")
    expect(b?.session).toBeUndefined()
    expect(c?.place).toBe("unrecorded")
    expect(c?.origin).toEqual({ kind: "user" })
    expect(model.destination).toBeNull()
    expect(model.originating).toBe(false)
  })

  test("the destination node exists only where the draw carries a source or a receipt; a source alone names it by its directory", () => {
    const withSourceOnly = modelOf(aDraw({ source: { directory: "/root/stations/review", retained: false } }), [], "delivery")
    expect(withSourceOnly.destination).toEqual({ name: "review", stationId: null, directory: "/root/stations/review", sourceOnDisk: false, receipt: null })
    expect(withSourceOnly.originating).toBe(true)
    const withReceipt = modelOf(originatingDraw(), [], "delivery")
    expect(withReceipt.destination?.stationId).toBe("review")
    expect(withReceipt.destination?.sourceOnDisk).toBe(true)
    /* No draw yet: the station is still itself, from the runtime. */
    expect(modelOf(null, [], "delivery").stationId).toBe("delivery")
  })
})

/* ————— the region ————— */

describe("the region with nothing drawn", () => {
  test("says the inspection has not been drawn, keeps only the current-station actions, and invents no control", () => {
    const view = render(<Harness props={propsOf({ draw: null })} />)
    expect(view.getByText("No inspection drawn yet")).toBeDefined()
    expect(view.queryByRole("group", { name: "Station map" })).toBeNull()
    const actions = view.getByRole("region", { name: "Declared actions" })
    for (const name of ["inspect", "spawn", "report", "move"]) expect(actions.querySelector(`[data-action="${name}"]`)).not.toBeNull()
    for (const name of ["create", "retain", "remove"]) expect(actions.querySelector(`[data-action="${name}"]`)).toBeNull()
    expect((actions.querySelector('[data-action="move"]') as HTMLElement).textContent).toContain("no user press")
    expect(view.getByText(NOT_IMPLEMENTED)).toBeDefined()
    expect(view.queryByRole("button", { name: /pause|resume|redirect|\bmove\b/i })).toBeNull()
  })

  test("a station with sessions but no draw yet still lists them — the sessions are the snapshot's, not the loop's", () => {
    const view = render(<Harness props={propsOf({ draw: null, sessions: [aSession("sess-1", { displayName: "Extract" })] })} />)
    expect(view.getByRole("button", { name: /Extract/ })).toBeDefined()
    expect(view.queryByText("No inspection drawn yet")).toBeNull()
  })

  test("a station with a draw but no sessions and no claims says a station stays meaningful with none", () => {
    const view = render(<Harness props={propsOf({ draw: aDraw() })} />)
    expect(view.getByText("No sessions on this board. A station stays meaningful with none.")).toBeDefined()
  })
})

describe("the current station's node", () => {
  test("every session is a row: dot · name · word · its identity as a chip; a shell session with no conversation reads settled", () => {
    const board = aBoard()
    const view = render(<Harness props={propsOf({ draw: aDraw({ children: board.children }), sessions: board.sessions })} />)
    const node = view.getByRole("group", { name: "Station map" }).querySelector('[data-node="delivery"]') as HTMLElement
    expect(within(node).getByRole("heading", { name: "Delivery" })).toBeDefined()
    expect(node.textContent).toContain("3 sessions on this board")

    const extract = within(node).getByRole("button", { name: /Extract/ })
    expect(within(extract).getByText("working")).toBeDefined()
    expect(extract.querySelector(`[title="${board.worker.id}"]`)).not.toBeNull()
    expect(extract.querySelector('[title="review-model"]')).not.toBeNull()
    expect(within(extract).getByText("2h")).toBeDefined()

    const old = within(node).getByRole("button", { name: /Old shell/ })
    expect(within(old).getByText("resting")).toBeDefined()
    expect(old.querySelector('[data-state="resting"]')).not.toBeNull()
  })

  test("a row opens through the shell's session opener when it is lent — click, Enter, Open beside — and through the desk when it is not", () => {
    const worker = aSession("sess-worker-1111", { displayName: "Extract" })
    const opened: Array<{ readonly id: string; readonly how: string }> = []
    const shell = aStage({ openSession: (id, how) => opened.push({ id, how }) })
    const view = render(<Harness props={propsOf({ sessions: [worker], stage: shell })} />)
    const row = view.getByRole("button", { name: /Extract/ })
    fireEvent.click(row)
    fireEvent.keyDown(row, { key: "Enter" })
    fireEvent.click(within(row).getByRole("button", { name: "Open beside" }))
    expect(opened).toEqual([
      { id: worker.id, how: "replace" },
      { id: worker.id, how: "replace" },
      { id: worker.id, how: "beside" },
    ])
    expect(shell.opened).toEqual([])

    const bare = aStage()
    view.rerender(<Harness props={propsOf({ sessions: [worker], stage: bare })} />)
    fireEvent.click(view.getByRole("button", { name: /Extract/ }))
    expect(bare.opened).toEqual([{ id: sessionKey(worker.id), how: "replace" }])
  })

  test("a row's ⋯ is the shell's session menu when lent; otherwise the same opens, offered here — desk only when no session opener exists", () => {
    const worker = aSession("sess-worker-1111", { displayName: "Extract" })
    const asked: Array<{ readonly id: string; readonly at: { readonly x: number; readonly y: number } }> = []
    const view = render(<Harness props={propsOf({ sessions: [worker], stage: aStage({ sessionMenu: (id, at) => asked.push({ id, at }) }) })} />)
    fireEvent.click(view.getByRole("button", { name: "More" }), { clientX: 40, clientY: 50 })
    expect(asked).toEqual([{ id: worker.id, at: { x: 40, y: 50 } }])
    expect(view.queryByRole("menu")).toBeNull()

    const bare = aStage()
    view.rerender(<Harness props={propsOf({ sessions: [worker], stage: bare })} />)
    fireEvent.click(view.getByRole("button", { name: "More" }))
    const menu = view.getByRole("menu")
    expect(within(menu).queryByRole("menuitem", { name: "Open" })).toBeNull()
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Open on desk" }))
    expect(bare.opened).toEqual([{ id: sessionKey(worker.id), how: undefined }])
    expect(view.queryByRole("menu")).toBeNull()
  })

  test("rename goes through the shipped affordance when the shell lends one; without it the pencil is inert", async () => {
    const worker = aSession("sess-worker-1111", { displayName: "Extract" })
    const renamed: Array<{ readonly id: string; readonly name: string }> = []
    const view = render(
      <Harness
        props={propsOf({ sessions: [worker] })}
        affordances={affordancesWith((session, name) => {
          renamed.push({ id: session.id, name })
          return Promise.resolve()
        })}
      />,
    )
    fireEvent.click(view.getByRole("button", { name: "Rename" }))
    const field = view.getByRole("textbox", { name: "Rename" })
    fireEvent.input(field, { target: { value: "Extract Sprint" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(renamed).toEqual([{ id: worker.id, name: "Extract Sprint" }]))

    view.rerender(<Harness props={propsOf({ sessions: [worker] })} />)
    fireEvent.click(view.getByRole("button", { name: "Rename" }))
    expect(view.queryByRole("textbox", { name: "Rename" })).toBeNull()
  })

  test("a refused rename prints the reason", async () => {
    const worker = aSession("sess-worker-1111", { displayName: "Extract" })
    const view = render(<Harness props={propsOf({ sessions: [worker] })} affordances={affordancesWith(() => Promise.reject(new Error("That name is taken.")))} />)
    fireEvent.click(view.getByRole("button", { name: "Rename" }))
    const field = view.getByRole("textbox", { name: "Rename" })
    fireEvent.input(field, { target: { value: "Taken" } })
    fireEvent.keyDown(field, { key: "Enter" })
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("That name is taken."))
  })
})

describe("authored children", () => {
  test("a child here files under its caller with its chunk; one recorded elsewhere is unknown from here; a pending claim has no identity — and none reads as done", () => {
    const board = aBoard()
    const view = render(<Harness props={propsOf({ draw: aDraw({ children: board.children }), sessions: board.sessions })} />)
    const node = view.getByRole("group", { name: "Station map" }).querySelector('[data-node="delivery"]') as HTMLElement

    /* a: a row, nested under Extract, wearing its chunk and identity. */
    const chunkA = within(node).getByRole("button", { name: /Chunk a/ })
    expect(chunkA.className).toContain("pl-[34px]")
    expect(chunkA.querySelector('[title="chunk a"]')).not.toBeNull()
    expect(chunkA.querySelector(`[title="${board.child.id}"]`)).not.toBeNull()
    expect(within(chunkA).getByText("settled")).toBeDefined()
    const extractBlock = node.querySelector(`[data-worker="${board.worker.id}"]`) as HTMLElement
    expect(extractBlock.contains(chunkA)).toBe(true)

    /* b: a quiet line under its caller — nothing to open here. */
    const chunkB = node.querySelector('[data-claim="b"]') as HTMLElement
    expect(extractBlock.contains(chunkB)).toBe(true)
    expect(chunkB.getAttribute("data-place")).toBe("elsewhere")
    expect(chunkB.getAttribute("role")).toBeNull()
    expect(chunkB.textContent).toContain(PLACE_WORD.elsewhere)
    expect(chunkB.textContent).toContain("from Extract")
    expect(chunkB.textContent).toContain(CLAIM_WORD.spawned)
    expect(chunkB.querySelector('[title="sess-gone-4444"]')).not.toBeNull()
    expect(chunkB.querySelector('[data-state="gone"]')).not.toBeNull()

    /* c: no caller here, no session recorded — under its own plate. */
    const chunkC = node.querySelector('[data-claim="c"]') as HTMLElement
    expect(chunkC.getAttribute("data-place")).toBe("unrecorded")
    expect(chunkC.textContent).toContain(PLACE_WORD.unrecorded)
    expect(chunkC.textContent).toContain("from user")
    expect(chunkC.textContent).toContain(CLAIM_WORD.pending)
    expect(chunkC.querySelector('[data-state="queued"]')).not.toBeNull()
    expect(within(node).getByRole("button", { name: /Authored claims without a session here/ })).toBeDefined()

    /* The report rides as a flag, never as its text, never as completion. */
    expect(view.container.textContent).not.toContain("Chunk A implementation")
    expect(extractBlock.textContent).toContain(REPORT_IS_UNREVIEWED)
    expect(view.container.textContent).not.toMatch(NEVER_SAID)
  })

  test("delegation nests to any depth: parent → child → grandchild each stand once, in their caller's block; a grandchild's missing child is a line under it", () => {
    const planner = aSession("sess-planner-1", { displayName: "Planner" })
    const builder = aSession("sess-builder-2", { displayName: "Builder" })
    const tester = aSession("sess-tester-3", { displayName: "Tester" })
    const children = [
      aClaim("build", { originSessionId: planner.id, sessionId: builder.id }),
      aClaim("test", { originSessionId: builder.id, sessionId: tester.id }),
      aClaim("lint", { originSessionId: tester.id, sessionId: "sess-lint-gone-4" }),
    ]
    const model = modelOf(aDraw({ children }), [planner, builder, tester], "delivery")
    const forest = forestOf(model)
    expect(forest.map((tree) => tree.session.id)).toEqual([planner.id])
    expect(forest[0]?.children.map((tree) => [tree.session.id, tree.depth])).toEqual([[builder.id, 1]])
    expect(forest[0]?.children[0]?.children.map((tree) => [tree.session.id, tree.depth])).toEqual([[tester.id, 2]])
    expect(forest[0]?.children[0]?.children[0]?.lines.map((line) => line.claim.key)).toEqual(["lint"])

    const view = render(<Harness props={propsOf({ draw: aDraw({ children }), sessions: [planner, builder, tester] })} />)
    const node = view.getByRole("group", { name: "Station map" }).querySelector('[data-node="delivery"]') as HTMLElement
    expect(node.textContent).toContain("3 sessions on this board")
    for (const name of ["Planner", "Builder", "Tester"]) expect(within(node).getAllByRole("button", { name: new RegExp(name) })).toHaveLength(1)
    const plannerBlock = node.querySelector(`[data-worker="${planner.id}"]`) as HTMLElement
    const builderBlock = node.querySelector(`[data-worker="${builder.id}"]`) as HTMLElement
    const testerBlock = node.querySelector(`[data-worker="${tester.id}"]`) as HTMLElement
    expect(plannerBlock.contains(builderBlock)).toBe(true)
    expect(builderBlock.contains(testerBlock)).toBe(true)
    expect(plannerBlock.getAttribute("data-depth")).toBe("0")
    expect(builderBlock.getAttribute("data-depth")).toBe("1")
    expect(testerBlock.getAttribute("data-depth")).toBe("2")
    expect(testerBlock.className).toContain("pl-[22px]")
    expect(within(node).getByRole("button", { name: /Planner/ }).className).not.toContain("pl-[34px]")
    expect(within(node).getByRole("button", { name: /Builder/ }).className).toContain("pl-[34px]")
    expect(within(node).getByRole("button", { name: /Tester/ }).className).toContain("pl-[34px]")
    const lint = testerBlock.querySelector('[data-claim="lint"]') as HTMLElement
    expect(lint.getAttribute("data-place")).toBe("elsewhere")
    expect(lint.textContent).toContain("from Tester")
    expect(node.querySelectorAll("[data-claim]")).toHaveLength(1)

    fireEvent.click(view.getByRole("radio", { name: "List" }))
    const list = view.getByRole("list", { name: "Delivery facts" })
    expect(list.querySelectorAll('[data-fact="session"]')).toHaveLength(3)
    for (const session of [planner, builder, tester]) expect(list.textContent).toContain(session.id)
    expect(list.textContent).toContain("sess-lint-gone-4")
  })

  test("authored edges that loop never hide a session or recurse forever: each cycle member stands once", () => {
    const a = aSession("sess-a-1", { displayName: "Alpha" })
    const b = aSession("sess-b-2", { displayName: "Beta" })
    const lone = aSession("sess-lone-3", { displayName: "Lone" })
    const children = [aClaim("x", { originSessionId: b.id, sessionId: a.id }), aClaim("y", { originSessionId: a.id, sessionId: b.id })]
    const model = modelOf(aDraw({ children }), [a, b, lone], "delivery")
    const forest = forestOf(model)
    const placed: string[] = []
    const walk = (trees: readonly (typeof forest)[number][]) => {
      for (const tree of trees) {
        placed.push(tree.session.id)
        walk(tree.children)
      }
    }
    walk(forest)
    expect(placed.sort()).toEqual([a.id, b.id, lone.id].sort())
    expect(forest.map((tree) => tree.session.id)).toEqual([lone.id, a.id])
    expect(forest[1]?.children.map((tree) => tree.session.id)).toEqual([b.id])
    expect(forest[1]?.children[0]?.children).toEqual([])

    const view = render(<Harness props={propsOf({ draw: aDraw({ children }), sessions: [a, b, lone] })} />)
    const node = view.getByRole("group", { name: "Station map" }).querySelector('[data-node="delivery"]') as HTMLElement
    for (const name of ["Alpha", "Beta", "Lone"]) expect(within(node).getAllByRole("button", { name: new RegExp(name) })).toHaveLength(1)
    expect(node.querySelectorAll("[data-worker]")).toHaveLength(3)
    fireEvent.click(view.getByRole("radio", { name: "List" }))
    expect(view.getByRole("list", { name: "Delivery facts" }).querySelectorAll('[data-fact="session"]')).toHaveLength(3)
  })

  test("duplicate or conflicting edges place a session once, under the first claim that recorded it; a self-edge is a root", () => {
    const p = aSession("sess-p-1", { displayName: "Primary" })
    const q = aSession("sess-q-2", { displayName: "Quiet" })
    const shared = aSession("sess-shared-3", { displayName: "Shared" })
    const selfish = aSession("sess-self-4", { displayName: "Selfish" })
    const children = [
      aClaim("first", { originSessionId: p.id, sessionId: shared.id }),
      aClaim("second", { originSessionId: q.id, sessionId: shared.id }),
      aClaim("self", { originSessionId: selfish.id, sessionId: selfish.id }),
    ]
    const forest = forestOf(modelOf(aDraw({ children }), [p, q, shared, selfish], "delivery"))
    expect(forest.map((tree) => tree.session.id)).toEqual([p.id, q.id, selfish.id])
    expect(forest[0]?.children.map((tree) => tree.session.id)).toEqual([shared.id])
    expect(forest[0]?.children[0]?.claim?.claim.key).toBe("first")
    expect(forest[1]?.children).toEqual([])
    expect(forest[2]?.claim?.claim.key).toBe("self")

    const view = render(<Harness props={propsOf({ draw: aDraw({ children }), sessions: [p, q, shared, selfish] })} />)
    const node = view.getByRole("group", { name: "Station map" }).querySelector('[data-node="delivery"]') as HTMLElement
    expect(within(node).getAllByRole("button", { name: /Shared/ })).toHaveLength(1)
    expect((node.querySelector(`[data-worker="${p.id}"]`) as HTMLElement).contains(node.querySelector(`[data-worker="${shared.id}"]`))).toBe(true)
    expect(within(node).getByRole("button", { name: /Shared/ }).querySelector('[title="chunk first"]')).not.toBeNull()
    expect((node.querySelector(`[data-worker="${selfish.id}"]`) as HTMLElement).getAttribute("data-depth")).toBe("0")
    expect(node.querySelectorAll("[data-worker]")).toHaveLength(4)
  })

  test("a caller that is not on this board is named by its id and said so; its child here stands at the top level", () => {
    const child = aSession("sess-child-2222", { displayName: "Chunk d" })
    const view = render(<Harness props={propsOf({ draw: aDraw({ children: [aClaim("d", { originSessionId: "sess-away-9999", sessionId: child.id })] }), sessions: [child] })} />)
    const row = view.getByRole("button", { name: /Chunk d/ })
    expect(row.className).not.toContain("pl-[34px]")
    fireEvent.click(view.getByRole("radio", { name: "List" }))
    const list = view.getByRole("list", { name: "Delivery facts" })
    expect(list.textContent).toContain("from sess-away-9999 (not on this board)")
  })
})

describe("the destination node", () => {
  test("prints the receipt as history, the source as existence, and says its workers are not observed from here", () => {
    const view = render(<Harness props={propsOf({ draw: originatingDraw() })} />)
    const map = view.getByRole("group", { name: "Station map" })
    const node = map.querySelector('[data-node="review"]') as HTMLElement
    expect(within(node).getByRole("heading", { name: "review" })).toBeDefined()
    expect(node.textContent).toContain("not observed from here")
    const facts = within(node).getByRole("list", { name: "Destination facts" })
    expect(facts.textContent).toContain("activation accepted · local · revision 3 · view built")
    expect(facts.textContent).toContain(RECEIPT_IS_HISTORY)
    expect(facts.textContent).toContain("source directory present on disk · /root/stations/review")
    expect(facts.textContent).toContain("existence only, not activation or ownership")
    expect(facts.textContent).toContain(NOT_OBSERVED)
    expect(view.getByRole("note", { name: "Route create · move: declared here · worker-invoked" })).toBeDefined()
    expect(view.container.textContent).not.toMatch(NEVER_SAID)
  })

  test("without a receipt it has no declared identity; an absent source says absent — and neither becomes readiness", () => {
    const view = render(<Harness props={propsOf({ draw: aDraw({ source: { directory: "/root/stations/review", retained: false } }) })} />)
    const node = view.getByRole("group", { name: "Station map" }).querySelector('[data-node="no declared identity recorded"]') as HTMLElement
    expect(node).not.toBeNull()
    expect(within(node).getByRole("heading", { name: "review" })).toBeDefined()
    const facts = within(node).getByRole("list", { name: "Destination facts" })
    expect(facts.textContent).toContain("no activation receipt recorded")
    expect(facts.textContent).toContain("source directory absent on disk")
    expect(view.container.textContent).not.toMatch(NEVER_SAID)
  })

  test("a station that configures no destination draws one node and no route", () => {
    const view = render(<Harness props={propsOf({ draw: aDraw(), sessions: [aSession("sess-1")] })} />)
    const map = view.getByRole("group", { name: "Station map" })
    expect(map.querySelectorAll("[data-node]")).toHaveLength(1)
    expect(view.queryByRole("note")).toBeNull()
    expect(map.className).toContain("grid-cols-1")
  })
})

describe("the list is the map in sentences", () => {
  test("switching to List keeps every truth — full identities, places, origins, the unreviewed flag, the destination's facts — and opens the same way", () => {
    const board = aBoard()
    const opened: string[] = []
    const view = render(<Harness props={propsOf({ draw: originatingDraw({ children: board.children }), sessions: board.sessions, stage: aStage({ openSession: (id) => opened.push(id) }) })} />)
    const map = view.getByRole("group", { name: "Station map" })
    const mapText = map.textContent ?? ""

    fireEvent.click(view.getByRole("radio", { name: "List" }))
    expect(view.queryByRole("group", { name: "Station map" })).toBeNull()
    const list = view.getByRole("list", { name: "Delivery facts" })
    const text = list.textContent ?? ""
    expect(list.querySelectorAll('[data-fact="session"]')).toHaveLength(3)
    for (const session of board.sessions) expect(text).toContain(session.id)
    expect(text).toContain(`Delivery delivery · 3 sessions on this board · originating station`)
    expect(text).toContain("sess-gone-4444")
    expect(text).toContain(PLACE_WORD.elsewhere)
    expect(text).toContain(PLACE_WORD.unrecorded)
    expect(text).toContain("from user")
    expect(text).toContain("from Extract")
    expect(text).toContain(REPORT_IS_UNREVIEWED)
    expect(text).toContain("chunk a")
    expect(text).toContain("review-model")
    expect(text).toContain(NOT_OBSERVED)
    expect(text).toContain(RECEIPT_IS_HISTORY)
    expect(text).toContain("source directory present on disk")
    expect(text).not.toContain("Chunk A implementation")
    expect(text).not.toMatch(NEVER_SAID)
    /* What the map said, the list says. */
    for (const truth of [PLACE_WORD.elsewhere, PLACE_WORD.unrecorded, NOT_OBSERVED, RECEIPT_IS_HISTORY, REPORT_IS_UNREVIEWED, "from Extract", "from user"]) {
      expect(mapText).toContain(truth)
      expect(text).toContain(truth)
    }

    fireEvent.click(within(list).getByRole("button", { name: "Extract" }))
    expect(opened).toEqual([board.worker.id])

    fireEvent.click(view.getByRole("radio", { name: "Map" }))
    expect(view.getByRole("group", { name: "Station map" })).toBeDefined()
  })
})

describe("declared actions", () => {
  test("the originating station offers Create, Keep and Remove; move is declared in every copy but never a press; nothing unimplemented is offered", () => {
    const view = render(<Harness props={propsOf({ draw: originatingDraw() })} />)
    const actions = view.getByRole("region", { name: "Declared actions" })
    for (const name of ["inspect", "spawn", "report", "create", "move", "retain", "remove"]) expect(actions.querySelector(`[data-action="${name}"]`)).not.toBeNull()
    expect(within(actions).getByRole("button", { name: "Create destination" })).toBeDefined()
    expect(within(actions).getByRole("button", { name: "Keep destination" })).toBeDefined()
    expect(within(actions).getByRole("button", { name: "Remove destination source" })).toBeDefined()
    expect(view.queryByRole("button", { name: /\bmove\b|pause|resume|redirect|report/i })).toBeNull()
    expect((actions.querySelector('[data-action="move"]') as HTMLElement).textContent).toContain("no user press")
    expect(within(actions).getByText(NOT_IMPLEMENTED)).toBeDefined()

    view.rerender(<Harness props={propsOf({ draw: aDraw() })} />)
    expect(view.queryByRole("button", { name: /Create destination|Keep destination|Remove destination source/ })).toBeNull()
  })

  test("Remove confirms first, dispatches the declared action with no input, and says what happened — sessions not deleted", async () => {
    const { calls, dispatch } = recorder({ remove: () => Promise.resolve({ stationId: "review", sourceRemoved: true }) })
    const view = render(<Harness props={propsOf({ draw: originatingDraw(), dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Remove destination source" }))
    const dialog = view.getByRole("alertdialog", { name: "Remove the created source?" })
    expect(dialog.textContent).toContain("/root/stations/review")
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }))
    expect(calls).toEqual([])

    fireEvent.click(view.getByRole("button", { name: "Remove destination source" }))
    fireEvent.click(within(view.getByRole("alertdialog")).getByRole("button", { name: "Remove source" }))
    expect(calls).toEqual([{ action: "remove", input: {} }])
    await waitFor(() => expect(view.getByText(/Source removed for review/)).toBeDefined())
    expect(view.getByText(/Source removed for review/).textContent).toContain("none was deleted")
  })

  test("a refusal stays visible with the backend's own words", async () => {
    const { dispatch } = recorder({ remove: () => Promise.reject(new Error("The created source was edited or replaced. Inspect it before removing it.")) })
    const view = render(<Harness props={propsOf({ draw: originatingDraw(), dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Remove destination source" }))
    fireEvent.click(within(view.getByRole("alertdialog")).getByRole("button", { name: "Remove source" }))
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("The created source was edited or replaced. Inspect it before removing it."))
  })

  test("Keep dispatches retain and says the source is kept", async () => {
    const { calls, dispatch } = recorder({ retain: () => Promise.resolve(originatingDraw()) })
    const view = render(<Harness props={propsOf({ draw: originatingDraw(), dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Keep destination" }))
    expect(calls).toEqual([{ action: "retain", input: {} }])
    await waitFor(() => expect(view.getByText(/Source kept/)).toBeDefined())
  })

  test("Create confirms, carries one request id for the view's lifetime so a second press is an exact retry, and prints the receipt as history", async () => {
    const { calls, dispatch } = recorder({ create: () => Promise.resolve(aReceipt()) })
    const view = render(<Harness props={propsOf({ draw: aDraw({ source: { directory: "/root/stations/review", retained: false } }), dispatch })} />)
    const create = () => {
      fireEvent.click(view.getByRole("button", { name: "Create destination" }))
      const dialog = view.getByRole("alertdialog", { name: "Create the destination?" })
      expect(dialog.textContent).toContain("/root/stations/review")
      fireEvent.click(within(dialog).getByRole("button", { name: "Create" }))
    }
    create()
    await waitFor(() => expect(view.getByText(/Activation accepted for review/)).toBeDefined())
    expect(view.getByText(/Activation accepted for review/).textContent).toContain(RECEIPT_IS_HISTORY)
    create()
    await waitFor(() => expect(calls).toHaveLength(2))
    const [first, second] = calls.map((call) => (call.input as { requestId: string }).requestId)
    expect(first).toMatch(/^view-/)
    expect(second).toBe(first)
    expect(calls.every((call) => call.action === "create")).toBe(true)
  })

  test("Inspect runs the declared action and prints what came back, or the refusal", async () => {
    const answers: Array<() => Promise<object>> = [
      () => Promise.resolve(aDraw({ sessions: [aSession("a"), aSession("b")] as never, children: [aClaim("a")] })),
      () => Promise.reject(new Error("Another activation or action owns this station's state. Retry after it settles.")),
    ]
    const { calls, dispatch } = recorder({ inspect: () => answers.shift()!() })
    const view = render(<Harness props={propsOf({ draw: aDraw(), dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Inspect" }))
    expect(calls).toEqual([{ action: "inspect", input: {} }])
    await waitFor(() => expect(view.getByText("Inspected · 2 sessions · 1 authored claims")).toBeDefined())
    /* Once, beside the press that ran it — the declared `inspect` row is a
       fact line with no press and repeats nothing. */
    expect(view.getAllByText("Inspected · 2 sessions · 1 authored claims")).toHaveLength(1)
    const toolbar = view.container.querySelector("[data-delivery-toolbar]") as HTMLElement
    expect(toolbar.contains(view.getByRole("status"))).toBe(true)
    const inspectRow = view.container.querySelector('[data-action="inspect"]') as HTMLElement
    expect(within(inspectRow).queryByRole("status")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Inspect" }))
    await waitFor(() => expect(view.getByRole("alert").textContent).toContain("Another activation or action owns this station's state."))
    expect(view.getAllByRole("alert")).toHaveLength(1)
    expect(toolbar.contains(view.getByRole("alert"))).toBe(true)
    expect(within(inspectRow).queryByRole("alert")).toBeNull()
  })
})

/* ————— Pause and Resume admission ————— */

describe("Pause and Resume admission", () => {
  const admission = (mode: Admission["mode"], generation: number): Admission => ({ mode, generation })
  /** The backend opens a fresh generation on every Pause and every Resume:
   *  from running · 1, a Pause answers paused · 2 and a Resume then
   *  running · 3. The fixtures below keep to that. */
  const admittedDraw = (over: Partial<DeliveryDraw> = {}): DeliveryDraw => aDraw({ admission: admission("running", 1), ...over })
  const BOTH: readonly string[] = ["pause", "resume"]
  const worker = () => aSession("sess-worker-1111", { displayName: "Extract", conversation: talking("running", "review-model") })
  const deferred = <T,>() => {
    let resolve!: (value: T) => void
    let reject!: (failure: unknown) => void
    const promise = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }
  type View = ReturnType<typeof render>
  const admissionLine = (view: View) => view.container.querySelector("[data-admission]") as HTMLElement
  const pauseRow = (view: View) => view.container.querySelector('[data-action="pause"]') as HTMLElement
  const resumeRow = (view: View) => view.container.querySelector('[data-action="resume"]') as HTMLElement
  const outcomes = (view: View) => view.container.querySelector("[data-pause-outcomes]") as HTMLElement | null
  const target = (view: View, id: string) => view.container.querySelector(`[data-pause-target="${id}"]`) as HTMLElement
  /** Words the Pause/Resume surface must never use for a worker: a request
   *  is not a stop, and Resume revives nothing. `settled` is the session
   *  rows' own life word, so it is checked on the outcomes only. */
  const NEVER_CLAIMED = /\b(stopped|settled|resumed|restarted|revived)\b/i

  test("a station that declares neither action offers neither control — even with admission drawn — and an undrawn admission reads unknown, never running", () => {
    /* No `actions` on the station at all; the draw still reports admission. */
    const view = render(<Harness props={propsOf({ sessions: [worker()], draw: admittedDraw() })} />)
    expect(view.queryByRole("button", { name: /pause|resume/i })).toBeNull()
    expect(pauseRow(view)).toBeNull()
    expect(resumeRow(view)).toBeNull()
    /* Admission is a reading, printed as such; it authorises no press. */
    expect(admissionLine(view).getAttribute("data-admission")).toBe("running")
    expect(admissionLine(view).textContent).toContain("admission running · generation 1")
    expect(view.getByText(NOT_IMPLEMENTED)).toBeDefined()

    view.rerender(<Harness actions={["inspect", "spawn", "report"]} props={propsOf({ draw: admittedDraw(), sessions: [worker()] })} />)
    expect(view.queryByRole("button", { name: /pause|resume/i })).toBeNull()
    view.unmount()

    /* Fresh mounts: a reading once held is kept (an older draw never
       regresses it), so "unknown" is what a view that never saw one says. */
    const undrawn = render(<Harness props={propsOf({ draw: aDraw(), sessions: [worker()] })} />)
    expect(undrawn.queryByRole("button", { name: /pause|resume/i })).toBeNull()
    expect(admissionLine(undrawn).getAttribute("data-admission")).toBe("unknown")
    expect(admissionLine(undrawn).textContent).toContain(ADMISSION_UNKNOWN)
    expect(admissionLine(undrawn).textContent).not.toContain("admission running")
    undrawn.unmount()

    const nothing = render(<Harness props={propsOf({ draw: null })} />)
    expect(nothing.queryByRole("button", { name: /pause|resume/i })).toBeNull()
    expect(admissionLine(nothing).textContent).toContain(ADMISSION_UNKNOWN)
  })

  test("each control follows its own declared name: pause alone offers only Pause, resume alone only Resume", () => {
    const view = render(<Harness actions={["pause"]} props={propsOf({ draw: admittedDraw() })} />)
    expect(view.getByRole("button", { name: "Pause admission" })).toBeDefined()
    expect(view.queryByRole("button", { name: "Resume admission" })).toBeNull()
    expect(pauseRow(view)).not.toBeNull()
    expect(resumeRow(view)).toBeNull()

    view.rerender(<Harness actions={["resume"]} props={propsOf({ draw: admittedDraw() })} />)
    expect(view.queryByRole("button", { name: "Pause admission" })).toBeNull()
    expect(view.getByRole("button", { name: "Resume admission" })).toBeDefined()
    expect(pauseRow(view)).toBeNull()
    expect(resumeRow(view)).not.toBeNull()
  })

  test("declared both with no admission drawn: both presses stand, admission reads unknown, and a Pause answer then supplies the first reading", async () => {
    const extract = worker()
    const { calls, dispatch } = recorder({
      pause: () => Promise.resolve({ requestedGeneration: 1, admission: admission("paused", 1), sessions: [{ id: extract.id, abort: { accepted: true }, observed: { status: "idle", held: false, epoch: 1, revision: 3 } }] }),
    })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: aDraw(), sessions: [extract], dispatch })} />)
    const actions = view.getByRole("region", { name: "Declared actions" })
    expect(within(actions).getByRole("button", { name: "Pause admission" })).toBeDefined()
    expect(within(actions).getByRole("button", { name: "Resume admission" })).toBeDefined()
    expect(pauseRow(view).textContent).toContain("user only")
    expect(view.queryByRole("button", { name: /\bmove\b|redirect|report/i })).toBeNull()
    expect(within(actions).getByText(NOT_IMPLEMENTED)).toBeDefined()
    expect(admissionLine(view).getAttribute("data-admission")).toBe("unknown")
    expect(admissionLine(view).textContent).toContain(ADMISSION_UNKNOWN)
    expect(admissionLine(view).textContent).toContain(ADMISSION_GOVERNS)

    /* No draw at all: the declared presses still stand. */
    view.rerender(<Harness actions={BOTH} props={propsOf({ draw: null, sessions: [extract], dispatch })} />)
    expect(within(actions).getByRole("button", { name: "Pause admission" })).toBeDefined()
    expect(admissionLine(view).textContent).toContain(ADMISSION_UNKNOWN)

    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    expect(calls).toEqual([{ action: "pause", input: {} }])
    await waitFor(() => expect(outcomes(view)).not.toBeNull())
    expect(admissionLine(view).getAttribute("data-admission")).toBe("paused")
    expect(admissionLine(view).textContent).toContain("admission paused · generation 1 · newer than the loop's draw, which does not report admission")
    expect((outcomes(view) as HTMLElement).textContent).toContain(CURRENT_ADMISSION)
    expect(target(view, extract.id).textContent).toContain(ABORT_WORD.accepted)
  })

  test("with both declared and admission drawn, the line reads the draw's mode and generation and follows a newer draw", () => {
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw() })} />)
    expect(admissionLine(view).getAttribute("data-admission")).toBe("running")
    expect(admissionLine(view).textContent).toContain("admission running · generation 1")
    expect(admissionLine(view).textContent).not.toContain("newer than the loop's draw")

    view.rerender(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw({ admission: admission("paused", 2) }) })} />)
    expect(admissionLine(view).getAttribute("data-admission")).toBe("paused")
    expect(admissionLine(view).textContent).toContain("admission paused · generation 2")
  })

  test("Pause dispatches pause with {} and prints abort acceptance beside the transcript still running — the worker is not called stopped or settled", async () => {
    const extract = worker()
    const { calls, dispatch } = recorder({
      pause: () =>
        Promise.resolve({
          requestedGeneration: 2,
          admission: admission("paused", 2),
          scope: "observed-station-and-child-claims",
          sessions: [{ id: extract.id, abort: { accepted: true }, observed: { status: "running", held: false, epoch: 1, revision: 4 } }],
        }),
    })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [extract], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    expect(calls).toEqual([{ action: "pause", input: {} }])
    await waitFor(() => expect(outcomes(view)).not.toBeNull())
    const list = outcomes(view) as HTMLElement
    expect(pauseRow(view).contains(list)).toBe(true)
    const summary = within(list).getByRole("status")
    expect(summary.textContent).toContain("requested generation 2")
    expect(summary.textContent).toContain("admission then read paused · generation 2")
    expect(summary.textContent).toContain("1 target · 1 abort accepted · 1 transcript observed")
    expect(list.querySelector("[data-standing]")?.getAttribute("data-standing")).toBe("current")
    expect(list.textContent).toContain(CURRENT_ADMISSION)

    const line = target(view, extract.id)
    expect(line.getAttribute("data-abort")).toBe("accepted")
    expect(line.textContent).toContain(extract.id)
    expect(line.textContent).toContain("Extract")
    expect((line.querySelector("[data-abort-words]") as HTMLElement).textContent).toContain(ABORT_WORD.accepted)
    const observed = (line.querySelector("[data-observed-words]") as HTMLElement).textContent ?? ""
    expect(observed).toContain("transcript observed · running · epoch 1 · revision 4")
    expect(observed).toContain(STILL_RUNNING)
    expect(list.textContent).not.toMatch(NEVER_CLAIMED)
    expect(list.textContent).not.toMatch(NEVER_SAID)
    /* The admission line follows the answer; the session row keeps its own
       life word from the props, untouched by the request. */
    expect(admissionLine(view).textContent).toContain("admission paused · generation 2")
    expect(within(view.getByRole("button", { name: /Extract/ })).getByText("working")).toBeDefined()
    /* Announced once: the summary, beside the press that ran it. */
    expect(within(pauseRow(view)).getAllByRole("status")).toHaveLength(1)
  })

  test("a refused abort keeps its reason on its own target, separately from what the transcript showed", async () => {
    const extract = worker()
    const quiet = aSession("sess-quiet-2222", { displayName: "Quiet", conversation: talking("idle") })
    const { dispatch } = recorder({
      pause: () =>
        Promise.resolve({
          requestedGeneration: 2,
          admission: admission("paused", 2),
          sessions: [
            { id: extract.id, abort: { accepted: true }, observed: { status: "idle", held: false, epoch: 1, revision: 5 } },
            { id: quiet.id, abort: { accepted: false, error: "No conversation is running for this session." }, observed: { status: "idle", held: false, epoch: 1, revision: 2 } },
          ],
        }),
    })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [extract, quiet], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    await waitFor(() => expect(outcomes(view)).not.toBeNull())
    expect(within(outcomes(view) as HTMLElement).getByRole("status").textContent).toContain("2 targets · 1 abort accepted · 1 abort refused · 2 transcript observed")
    const refused = target(view, quiet.id)
    expect(refused.getAttribute("data-abort")).toBe("refused")
    expect(refused.textContent).toContain(`${ABORT_WORD.refused} · No conversation is running for this session.`)
    expect(refused.textContent).toContain("transcript observed · idle")
    expect(target(view, extract.id).textContent).toContain(ABORT_WORD.accepted)
    expect(target(view, extract.id).textContent).not.toContain(ABORT_WORD.refused)
    /* An abort's acceptance and an idle transcript are two facts; neither
       is announced as an alert and none becomes "stopped". */
    expect(view.queryByRole("alert")).toBeNull()
    expect((outcomes(view) as HTMLElement).textContent).not.toMatch(NEVER_CLAIMED)
  })

  test("an observation error stays visible on its target while the abort's acceptance stands apart from it", async () => {
    const extract = worker()
    const { dispatch } = recorder({
      pause: () => Promise.resolve({ requestedGeneration: 2, admission: admission("paused", 2), sessions: [{ id: extract.id, abort: { accepted: true }, observationError: "transcript unavailable: session is detaching" }] }),
    })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [extract], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    await waitFor(() => expect(outcomes(view)).not.toBeNull())
    expect(within(outcomes(view) as HTMLElement).getByRole("status").textContent).toContain("1 target · 1 abort accepted · 0 transcript observed · 1 not observed")
    const line = target(view, extract.id)
    expect(line.getAttribute("data-abort")).toBe("accepted")
    expect((line.querySelector("[data-abort-words]") as HTMLElement).textContent).toContain(ABORT_WORD.accepted)
    expect((line.querySelector("[data-observed-words]") as HTMLElement).textContent).toContain("transcript not observed · observation error · transcript unavailable: session is detaching")
    expect(line.textContent).not.toMatch(NEVER_CLAIMED)
  })

  test("a claim observation error stays visible and says claimed sessions may be missing from the targets", async () => {
    const extract = worker()
    const { dispatch } = recorder({
      pause: () =>
        Promise.resolve({
          requestedGeneration: 2,
          admission: admission("paused", 2),
          sessions: [{ id: extract.id, abort: { accepted: true }, observed: { status: "idle", held: false, epoch: 1, revision: 1 } }],
          claimObservationError: "claim store is locked by another action",
        }),
    })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [extract], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    await waitFor(() => expect(outcomes(view)).not.toBeNull())
    const error = (outcomes(view) as HTMLElement).querySelector("[data-claim-observation-error]") as HTMLElement
    expect(error.textContent).toContain(`${CLAIMS_NOT_READ} · claim store is locked by another action`)
    expect(error.textContent).toContain("may be missing from these targets")
    expect(target(view, extract.id).textContent).toContain(ABORT_WORD.accepted)
  })

  test("zero targets says nothing was aborted — and still reads as the current admission", async () => {
    const { dispatch } = recorder({ pause: () => Promise.resolve({ requestedGeneration: 2, admission: admission("paused", 2), sessions: [] }) })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [aSession("sess-shell-1", { displayName: "Shell" })], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    await waitFor(() => expect(outcomes(view)).not.toBeNull())
    const list = outcomes(view) as HTMLElement
    expect(within(list).getByRole("status").textContent).toContain(NO_TARGETS)
    expect(list.querySelector("[data-pause-target]")).toBeNull()
    expect(list.textContent).toContain(CURRENT_ADMISSION)
    expect(admissionLine(view).textContent).toContain("admission paused · generation 2")
  })

  test("pending stands beside the press; a refusal prints once, beside it, and changes no admission", async () => {
    const pause = deferred<object>()
    const { calls, dispatch } = recorder({ pause: () => pause.promise })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [worker()], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    expect(calls).toEqual([{ action: "pause", input: {} }])
    const pending = within(pauseRow(view)).getByText(PAUSE_PENDING)
    expect(pending.getAttribute("role")).toBe("status")
    expect(outcomes(view)).toBeNull()

    pause.reject(new Error("Another action owns this station's admission. Retry after it settles."))
    await waitFor(() => expect(within(pauseRow(view)).getByRole("alert").textContent).toBe("Another action owns this station's admission. Retry after it settles."))
    expect(view.getAllByRole("alert")).toHaveLength(1)
    expect(within(pauseRow(view)).queryByText(PAUSE_PENDING)).toBeNull()
    expect(outcomes(view)).toBeNull()
    expect(admissionLine(view).textContent).toContain("admission running · generation 1")

    /* Resume refuses the same way, beside its own press. */
    const resume = deferred<object>()
    const second = recorder({ resume: () => resume.promise })
    view.rerender(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [worker()], dispatch: second.dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Resume admission" }))
    expect(within(resumeRow(view)).getByText(RESUME_PENDING).getAttribute("role")).toBe("status")
    resume.reject(new Error("Admission is not paused."))
    await waitFor(() => expect(within(resumeRow(view)).getByRole("alert").textContent).toBe("Admission is not paused."))
    expect(view.getAllByRole("alert")).toHaveLength(2)
    expect(admissionLine(view).textContent).toContain("admission running · generation 1")
  })

  test("Resume dispatches only resume with {} and says nothing was prompted, revived or restarted", async () => {
    const { calls, dispatch } = recorder({ resume: () => Promise.resolve({ admission: admission("running", 2) }) })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw({ admission: admission("paused", 1) }), sessions: [worker()], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Resume admission" }))
    expect(calls).toEqual([{ action: "resume", input: {} }])
    await waitFor(() => expect(within(resumeRow(view)).getByRole("status").textContent).toContain("Admission reopened · running · generation 2"))
    expect(within(resumeRow(view)).getByRole("status").textContent).toContain(RESUME_TAIL)
    expect(within(resumeRow(view)).getAllByRole("status")).toHaveLength(1)
    expect(within(pauseRow(view)).queryByRole("status")).toBeNull()
    expect(admissionLine(view).textContent).toContain("admission running · generation 2 · newer than the loop's draw, which still reports paused · generation 1")
    expect(calls).toHaveLength(1)
    /* The tail denies a restart in so many words; what it must never do is
       say a worker resumed. */
    expect(resumeRow(view).textContent).not.toMatch(/\bresumed\b/i)
    expect(within(view.getByRole("button", { name: /Extract/ })).getByText("working")).toBeDefined()
  })

  test("concurrent answers keep their own requests: a late older Pause answer keeps its per-target facts as history and does not overwrite the newer admission; an older draw does not regress it", async () => {
    const extract = worker()
    const pause = deferred<object>()
    const resume = deferred<object>()
    const { calls, dispatch } = recorder({ pause: () => pause.promise, resume: () => resume.promise })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [extract], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    fireEvent.click(view.getByRole("button", { name: "Resume admission" }))
    expect(calls).toEqual([
      { action: "pause", input: {} },
      { action: "resume", input: {} },
    ])
    expect(within(pauseRow(view)).getByText(PAUSE_PENDING)).toBeDefined()
    expect(within(resumeRow(view)).getByText(RESUME_PENDING)).toBeDefined()

    /* The Resume, sequenced after the Pause, opened generation 3. */
    resume.resolve({ admission: admission("running", 3) })
    await waitFor(() => expect(admissionLine(view).textContent).toContain("admission running · generation 3"))
    expect(within(pauseRow(view)).getByText(PAUSE_PENDING)).toBeDefined()

    pause.resolve({
      requestedGeneration: 2,
      admission: admission("paused", 2),
      sessions: [{ id: extract.id, abort: { accepted: true }, observed: { status: "idle", held: false, epoch: 1, revision: 6 } }],
    })
    await waitFor(() => expect(outcomes(view)).not.toBeNull())
    const list = outcomes(view) as HTMLElement
    expect(admissionLine(view).textContent).toContain("admission running · generation 3")
    expect(admissionLine(view).getAttribute("data-generation")).toBe("3")
    expect(list.querySelector('[data-pause-request="1"]')).not.toBeNull()
    expect(list.querySelector("[data-standing]")?.getAttribute("data-standing")).toBe("history")
    expect(list.textContent).toContain("history · admission now running · generation 3")
    expect(list.textContent).toContain("requested generation 2")
    expect(target(view, extract.id).textContent).toContain(ABORT_WORD.accepted)
    expect(target(view, extract.id).textContent).toContain("transcript observed · idle · epoch 1 · revision 6")
    expect(within(resumeRow(view)).getByRole("status").textContent).toContain("generation 3")

    /* The loop's draw is a pass behind: it does not pull the line back. */
    view.rerender(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [extract], dispatch })} />)
    expect(admissionLine(view).textContent).toContain("admission running · generation 3 · newer than the loop's draw, which still reports running · generation 1")
    expect(list.querySelector("[data-standing]")?.getAttribute("data-standing")).toBe("history")

    /* A newer draw is taken as it is. */
    view.rerender(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw({ admission: admission("paused", 4) }), sessions: [extract], dispatch })} />)
    expect(admissionLine(view).textContent).toContain("admission paused · generation 4")
    expect(admissionLine(view).textContent).not.toContain("newer than the loop's draw")
  })

  test("the newer of two readings is the higher generation; the same generation is the same reading and keeps what was held", () => {
    const running1 = admission("running", 1)
    const paused2 = admission("paused", 2)
    const running3 = admission("running", 3)
    expect(newerAdmission(null, running1)).toBe(running1)
    expect(newerAdmission(running1, null)).toBe(running1)
    expect(newerAdmission(running1, paused2)).toBe(paused2)
    expect(newerAdmission(paused2, running1)).toBe(paused2)
    expect(newerAdmission(paused2, running3)).toBe(running3)
    expect(newerAdmission(running3, paused2)).toBe(running3)
    expect(newerAdmission(running1, admission("running", 1))).toBe(running1)
    /* No transition is invented inside a generation: a reading that
       disagrees on mode at the same number is not taken over the held one. */
    expect(newerAdmission(running1, admission("paused", 1))).toBe(running1)
  })

  test("outcomes and the admission line survive switching Map and List", async () => {
    const extract = worker()
    const { dispatch } = recorder({
      pause: () => Promise.resolve({ requestedGeneration: 2, admission: admission("paused", 2), sessions: [{ id: extract.id, abort: { accepted: true }, observed: { status: "running", held: true, epoch: 2, revision: 9 } }] }),
    })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [extract], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    await waitFor(() => expect(outcomes(view)).not.toBeNull())
    const before = (outcomes(view) as HTMLElement).textContent

    fireEvent.click(view.getByRole("radio", { name: "List" }))
    expect(view.getByRole("list", { name: "Delivery facts" })).toBeDefined()
    expect((outcomes(view) as HTMLElement).textContent).toBe(before)
    expect(target(view, extract.id).textContent).toContain("held")
    expect(admissionLine(view).textContent).toContain("admission paused · generation 2")

    fireEvent.click(view.getByRole("radio", { name: "Map" }))
    expect(view.getByRole("group", { name: "Station map" })).toBeDefined()
    expect((outcomes(view) as HTMLElement).textContent).toBe(before)
    expect(within(pauseRow(view)).getAllByRole("status")).toHaveLength(1)
  })

  test("an answer the view cannot read invents no success: no acceptance, no admission change, and a later readable answer stands on its own", async () => {
    const answers: Array<() => Promise<object>> = [
      () => Promise.resolve({ ok: true }),
      () => Promise.resolve({ requestedGeneration: 2, admission: admission("paused", 2), sessions: [{ nonsense: true }, { id: "sess-x-9" }] }),
    ]
    const { dispatch } = recorder({ pause: () => answers.shift()!(), resume: () => Promise.resolve({}) })
    const view = render(<Harness actions={BOTH} props={propsOf({ draw: admittedDraw(), sessions: [worker()], dispatch })} />)
    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    await waitFor(() => expect(outcomes(view)).not.toBeNull())
    const first = (outcomes(view) as HTMLElement).querySelector('[data-pause-request="1"]') as HTMLElement
    expect(first.textContent).toContain(PAUSE_UNREADABLE)
    expect(first.textContent).toContain("requested generation not reported")
    expect(first.textContent).toContain("admission after the request not reported")
    expect(first.textContent).not.toContain(ABORT_WORD.accepted)
    expect(first.textContent).not.toContain(CURRENT_ADMISSION)
    expect(first.querySelector("[data-standing]")?.getAttribute("data-standing")).toBe("history")
    expect(first.querySelector("[data-pause-target]")).toBeNull()
    expect(admissionLine(view).textContent).toContain("admission running · generation 1")
    expect(view.queryByRole("alert")).toBeNull()

    fireEvent.click(view.getByRole("button", { name: "Pause admission" }))
    await waitFor(() => expect((outcomes(view) as HTMLElement).querySelector('[data-pause-request="2"]')).not.toBeNull())
    const list = outcomes(view) as HTMLElement
    expect(list.firstElementChild?.getAttribute("data-pause-request")).toBe("2")
    const second = list.querySelector('[data-pause-request="2"]') as HTMLElement
    expect(within(second).getByRole("status").textContent).toContain("1 target · 0 abort accepted · 1 abort acceptance not reported · 0 transcript observed · 1 not observed · 1 target entry unreadable")
    expect(second.textContent).toContain(CURRENT_ADMISSION)
    const bare = target(view, "sess-x-9")
    expect(bare.getAttribute("data-abort")).toBe("unknown")
    expect(bare.textContent).toContain(ABORT_WORD.unknown)
    expect(bare.textContent).toContain(TRANSCRIPT_NOT_REPORTED)
    expect(bare.textContent).toContain("not among the current sessions here")
    expect(admissionLine(view).textContent).toContain("admission paused · generation 2")
    /* The earlier unreadable answer is still listed, still not current. */
    expect((list.querySelector('[data-pause-request="1"]') as HTMLElement).textContent).toContain(PAUSE_UNREADABLE)
    expect(within(list).getAllByRole("status")).toHaveLength(1)

    fireEvent.click(view.getByRole("button", { name: "Resume admission" }))
    await waitFor(() => expect(within(resumeRow(view)).getByRole("status").textContent).toBe(RESUME_UNREADABLE))
    expect(admissionLine(view).textContent).toContain("admission paused · generation 2")
    /* The truthful message denies a reopening ("not assumed reopened");
       what must be absent is the affirmative answer's wording. */
    expect(resumeRow(view).textContent).not.toContain("Admission reopened")
  })

  test("decodePause reads only what is there", () => {
    expect(decodePause("nope")).toEqual({ readable: false, requestedGeneration: null, admission: null, targets: [], unreadableTargets: 0, claimObservationError: null })
    const facts = decodePause({
      requestedGeneration: 4,
      admission: { mode: "paused", generation: "4" },
      sessions: [{ id: "a", abort: { accepted: false }, observed: { status: "exited" } }, { id: "", abort: { accepted: true } }, { id: "b", abort: {}, observed: { held: true } }],
      claimObservationError: "",
    })
    expect(facts.readable).toBe(true)
    expect(facts.requestedGeneration).toBe(4)
    expect(facts.admission).toBeNull()
    expect(facts.unreadableTargets).toBe(1)
    expect(facts.claimObservationError).toBeNull()
    expect(facts.targets).toEqual([
      { id: "a", abort: { accepted: false, error: "refused without a reason" }, observed: { status: "exited", held: null, epoch: null, revision: null }, observationError: null },
      { id: "b", abort: { accepted: null }, observed: null, observationError: null },
    ])
  })
})

describe("the region's + (spawn)", () => {
  test("takes the schema's two fields, dispatches once, clears and closes; a refusal prints in the card", async () => {
    const answers: Array<() => Promise<object>> = [() => Promise.reject(new Error("This chunk key already belongs to a different brief or caller.")), () => Promise.resolve({ id: "sess-new" })]
    const { calls, dispatch } = recorder({ spawn: () => answers.shift()!() })
    const view = render(<Harness props={propsOf({ draw: aDraw(), dispatch })} />)
    const press = view.getByRole("button", { name: "Spawn child" })
    expect(press.closest("[data-title-actions-for]")).not.toBeNull()
    fireEvent.click(press)
    const submit = view.getByRole("button", { name: "Spawn" })
    expect((submit as HTMLButtonElement).disabled).toBe(true)
    fireEvent.input(view.getByRole("textbox", { name: "Chunk key" }), { target: { value: " chunk-a " } })
    expect((view.getByRole("button", { name: "Spawn" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.input(view.getByRole("textbox", { name: "Brief" }), { target: { value: "Implement chunk A and report evidence" } })
    expect((view.getByRole("button", { name: "Spawn" }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(view.getByRole("button", { name: "Spawn" }))
    await waitFor(() => expect(view.getByText("This chunk key already belongs to a different brief or caller.")).toBeDefined())
    expect(calls).toEqual([{ action: "spawn", input: { key: "chunk-a", brief: "Implement chunk A and report evidence" } }])

    fireEvent.click(view.getByRole("button", { name: "Spawn" }))
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull())
    expect(calls).toHaveLength(2)
    fireEvent.click(view.getByRole("button", { name: "Spawn child" }))
    expect((view.getByRole("textbox", { name: "Chunk key" }) as HTMLInputElement).value).toBe("")
  })

  test("renders no + where the shell lends no title slot — the kit's rule, not a missing action", () => {
    const view = render(<Harness props={propsOf()} slot={false} />)
    expect(view.queryByRole("button", { name: "Spawn child" })).toBeNull()
    expect(view.getByRole("button", { name: "Inspect" })).toBeDefined()
  })
})

describe("the shell's frame", () => {
  test("stays the shell's: with an unavailable-station frame the view adds no alert and still lists its rows", () => {
    const view = render(<Harness props={propsOf({ frame: { kind: "station-unavailable", detail: "source removed" }, sessions: [aSession("sess-1", { displayName: "Extract" })] })} />)
    expect(view.queryByRole("alert")).toBeNull()
    expect(view.getByRole("button", { name: /Extract/ })).toBeDefined()
  })
})

/* ————— the desk ————— */

describe("the desk", () => {
  const Conversation = ({ sessionId }: { readonly sessionId: string }) => <div data-conversation={sessionId} />
  const Boards = () => <div data-boards="" />

  test("a session here: its facts, its claim with the unreviewed report labelled, and the shell's conversation; Close folds, Open as tab uses the opener", () => {
    const board = aBoard()
    const opened: Array<{ readonly id: string; readonly how: string }> = []
    const stage = aStage({ key: sessionKey(board.child.id), openSession: (id, how) => opened.push({ id, how }) })
    const props = propsOf({ draw: aDraw({ children: board.children }), sessions: board.sessions, stage })
    const view = render(
      <TendViewProvider runtime={{ station: aStation(props), titleId: "t", now: AT }}>
        <Desk {...props} staged={sessionKey(board.child.id)} Conversation={Conversation} Boards={Boards} />
      </TendViewProvider>,
    )
    expect(view.container.querySelector(`[data-conversation="${board.child.id}"]`)).not.toBeNull()
    expect(view.getByText("Chunk a", { selector: "span.text-pane-title" })).toBeDefined()
    const claim = view.container.querySelector('[data-desk-claim="a"]') as HTMLElement
    expect(claim.textContent).toContain("from Extract")
    expect(claim.textContent).toContain(CLAIM_WORD.spawned)
    expect(claim.textContent).toContain(PLACE_WORD.here)
    expect(claim.textContent).toContain("Brief: Implement chunk a and report evidence")
    /* The report's own words may say anything ("ready", here); the desk
       prints them only behind the unreviewed label. */
    expect(claim.textContent).toContain(`${REPORT_IS_UNREVIEWED}: Chunk A implementation ready for independent review`)
    fireEvent.click(view.getByRole("button", { name: "Open as tab" }))
    expect(opened).toEqual([{ id: board.child.id, how: "tab" }])
    fireEvent.click(view.getByRole("button", { name: "Close" }))
    expect(stage.closed).toHaveLength(1)
  })

  test("a staged id that is not on this board renders no conversation and says where it opens", () => {
    const props = propsOf({ draw: aDraw({ children: [aClaim("b", { sessionId: "sess-gone-4444" })] }), sessions: [] })
    const view = render(
      <TendViewProvider runtime={{ station: aStation(props), titleId: "t", now: AT }}>
        <Desk {...props} staged={sessionKey("sess-gone-4444")} Conversation={Conversation} Boards={Boards} />
      </TendViewProvider>,
    )
    expect(view.container.querySelector("[data-conversation]")).toBeNull()
    expect(view.getByText("This session is not on this station's board; its conversation opens from the station it is in now.")).toBeDefined()
    expect(view.container.textContent).toContain("Chunk b")
    expect(view.container.textContent).toContain(PLACE_WORD.elsewhere)
    expect(view.queryByRole("button", { name: "Open as tab" })).toBeNull()
  })
})

/* ————— the presenter ————— */

describe("present", () => {
  test("hands the shell child rows only for a child whose recorded session AND caller are both here; nothing without a draw", () => {
    const board = aBoard()
    const draw = aDraw({ children: [...board.children, aClaim("e", { originSessionId: board.resting.id, sessionId: "sess-away-5555" })] })
    const presentation = present({ draw, sessions: boardSessions(board.sessions), now: AT })
    expect(presentation.relatedSessions).toEqual([
      { id: board.child.id, parent: board.worker.id, sessionId: board.child.id, title: "Chunk a", state: "settled", live: true, at: board.child.createdAt },
    ])
    expect(present({ draw: null, sessions: boardSessions(board.sessions), now: AT })).toEqual({})
    expect(present({ draw: aDraw(), sessions: boardSessions(board.sessions), now: AT })).toEqual({})
  })
})
