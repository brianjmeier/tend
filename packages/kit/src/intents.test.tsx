
import "../../renderer/test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render } from "../../renderer/test-support/render"
import { useState } from "react"

import { Press, createIntents, useControls, useIntents, type Projection } from "./index"
import { manualClock } from "../test-support/manual-timers"
import { TransientFailure } from "../../protocol/src/connection-state"

afterEach(cleanup)

type Item = { readonly id: string; readonly state: "idle" | "running" | "stopping"; readonly queued: readonly string[] }

const keyOf = (item: Item) => item.id

const deferred = () => {
  const answer = Promise.withResolvers<object>()
  return { ...answer, dispatch: () => answer.promise }
}

const stopping = (id: string): Projection<Item> => ({
  subject: id,
  project: (item) => ({ ...item, state: "stopping" }),
  isSettled: (item) => item === undefined || item.state !== "running",
})

const queued = (id: string, kind: string): Projection<Item> => ({
  subject: id,
  project: (item) => ({ ...item, queued: [...item.queued, kind] }),
  isSettled: (item) => item === undefined || item.queued.includes(kind),
})

const running: Item = { id: "a", state: "running", queued: [] }

describe("the intent ledger", () => {
  test("an intent that finishes after its last view leaves releases the retained row", async () => {
    const intents = createIntents<Item>(keyOf)
    const leave = intents.subscribe(() => {})
    intents.observe([running])
    const answer = deferred()
    const outcome = intents.run("stop:a", "stop", { id: "a" }, stopping("a"), answer.dispatch)
    leave()
    answer.resolve({})
    await outcome
    expect(intents.state("stop:a").busy).toBe(false)
  })

  test("one view leaving cannot clear a projection still observed by another view", async () => {
    const intents = createIntents<Item>(keyOf)
    const first = intents.subscribe(() => {})
    const second = intents.subscribe(() => {})
    intents.observe([running])
    const answer = deferred()
    const outcome = intents.run("stop:a", "stop", { id: "a" }, stopping("a"), answer.dispatch)
    first()
    answer.resolve({})
    await outcome
    expect(intents.state("stop:a").busy).toBe(true)
    intents.observe([{ ...running, state: "idle" }])
    expect(intents.state("stop:a").busy).toBe(false)
    second()
  })

  test("a press shows the asked-for state before the daemon answers, and the snapshot settles it", async () => {
    const intents = createIntents<Item>(keyOf)
    const answer = deferred()
    intents.observe([running])
    const outcome = intents.run("stop:a", "stop", { id: "a" }, stopping("a"), answer.dispatch)
    expect(intents.project([running])).toEqual([{ ...running, state: "stopping" }])
    expect(intents.state("stop:a")).toEqual({ busy: true, failure: null, holding: null })
    answer.resolve({})
    expect(await outcome).toEqual({ kind: "answered", answer: {} })
    expect(intents.project([running])).toEqual([{ ...running, state: "stopping" }])
    const stopped: Item = { ...running, state: "idle" }
    intents.observe([stopped])
    expect(intents.project([stopped])).toEqual([stopped])
    expect(intents.state("stop:a")).toEqual({ busy: false, failure: null, holding: null })
  })

  test("a refusal rolls the row back and says why beside the press", async () => {
    const intents = createIntents<Item>(keyOf)
    intents.observe([running])
    const outcome = intents.run("stop:a", "stop", { id: "a" }, stopping("a"), () => Promise.reject(new Error("The daemon is away.")))
    expect(await outcome).toEqual({ kind: "refused", reason: "The daemon is away." })
    expect(intents.project([running])).toEqual([running])
    expect(intents.state("stop:a")).toEqual({ busy: false, failure: "The daemon is away.", holding: null })
  })

  test("a press refused while its machine reconnects rolls back without a failure beside it", async () => {
    const intents = createIntents<Item>(keyOf)
    intents.observe([running])
    const away = 'The machine "dev-brian" is unreachable.'
    const outcome = intents.run("stop:a", "stop", { id: "a" }, stopping("a"), () => Promise.reject(new TransientFailure(away)))
    expect(await outcome).toEqual({ kind: "refused", reason: away })
    expect(intents.project([running])).toEqual([running])
    expect(intents.state("stop:a")).toEqual({ busy: false, failure: null, holding: null })
  })

  test("a second press on the same row composes over the first instead of refusing", async () => {
    const intents = createIntents<Item>(keyOf)
    intents.observe([running])
    const stop = deferred()
    const fix = deferred()
    void intents.run("stop:a", "stop", { id: "a" }, stopping("a"), stop.dispatch)
    void intents.run("fix:a", "fix", { id: "a" }, queued("a", "fix"), fix.dispatch)
    expect(intents.project([running])).toEqual([{ ...running, state: "stopping", queued: ["fix"] }])
    stop.resolve({})
    fix.resolve({})
    await Promise.resolve()
    const landed: Item = { ...running, state: "idle", queued: ["fix"] }
    intents.observe([landed])
    expect(intents.project([landed])).toEqual([landed])
  })

  test("a newer press on the same control replaces the older one, so the row ends where the last press asked", async () => {
    const intents = createIntents<Item>(keyOf)
    intents.observe([running])
    const setting = (state: Item["state"]): Projection<Item> => ({ subject: "a", project: (item) => ({ ...item, state }), isSettled: (item) => item === undefined || item.state === state })
    const first = intents.run("state:a", "set", { state: "stopping" }, setting("stopping"), async () => ({}))
    const second = intents.run("state:a", "set", { state: "running" }, setting("running"), async () => ({}))
    await Promise.all([first, second])
    intents.observe([running])
    expect(intents.project([running])).toEqual([running])
    expect(intents.state("state:a")).toEqual({ busy: false, failure: null, holding: null })
  })

  test("an older press refused after a newer one on the same control says nothing beside it", async () => {
    const intents = createIntents<Item>(keyOf)
    intents.observe([running])
    const older = deferred()
    const newer = deferred()
    const first = intents.run("stop:a", "stop", { id: "a" }, stopping("a"), older.dispatch)
    void intents.run("stop:a", "stop", { id: "a" }, stopping("a"), newer.dispatch)
    older.reject(new Error("Already stopping."))
    await first
    expect(intents.state("stop:a")).toEqual({ busy: true, failure: null, holding: null })
    expect(intents.project([running])).toEqual([{ ...running, state: "stopping" }])
  })

  test("a press about no row is busy until answered, and a new press clears the last failure", async () => {
    const intents = createIntents<Item>(keyOf)
    const refused = await intents.run("refresh", "refresh", {}, { subject: null, project: (item) => item, isSettled: (_item, isAnswered) => isAnswered }, () => Promise.reject(new Error("GitHub is resting.")))
    expect(refused).toEqual({ kind: "refused", reason: "GitHub is resting." })
    const answer = deferred()
    void intents.run("refresh", "refresh", {}, { subject: null, project: (item) => item, isSettled: (_item, isAnswered) => isAnswered }, answer.dispatch)
    expect(intents.state("refresh")).toEqual({ busy: true, failure: null, holding: null })
    answer.resolve({})
    await Promise.resolve()
    await Promise.resolve()
    expect(intents.state("refresh")).toEqual({ busy: false, failure: null, holding: null })
  })
})

describe("a held press", () => {
  const sent = () => {
    const calls: string[] = []
    return { calls, dispatch: async (action: string) => { calls.push(action); return {} } }
  }

  test("shows the asked-for row at once, counts its window down, and sends when the window ends", async () => {
    const intents = createIntents<Item>(keyOf)
    const clock = manualClock()
    const daemon = sent()
    intents.observe([running])
    intents.hold("stop:a", "stop", { id: "a" }, stopping("a"), daemon.dispatch, clock.timers, 5_000)
    expect(intents.project([running])).toEqual([{ ...running, state: "stopping" }])
    expect(intents.state("stop:a")).toEqual({ busy: false, failure: null, holding: { startedAt: clock.now(), ms: 5_000 } })
    clock.advance(4_999)
    expect(daemon.calls).toEqual([])
    clock.advance(1)
    await Promise.resolve()
    expect(daemon.calls).toEqual(["stop"])
    expect(intents.state("stop:a").holding).toBeNull()
    clock.advance(60_000)
    expect(daemon.calls).toEqual(["stop"])
  })

  test("a newer press on the held control takes its place: only the newer one is sent", async () => {
    const intents = createIntents<Item>(keyOf)
    const clock = manualClock()
    const daemon = sent()
    intents.observe([running])
    intents.hold("stop:a", "stop", { id: "a" }, stopping("a"), daemon.dispatch, clock.timers, 5_000)
    await intents.run("stop:a", "fix", { id: "a" }, queued("a", "fix"), daemon.dispatch)
    clock.advance(60_000)
    await Promise.resolve()
    expect(daemon.calls).toEqual(["fix"])
    expect(intents.project([running])).toEqual([{ ...running, queued: ["fix"] }])
  })

  test("undo lets the row go back and nothing is ever sent", async () => {
    const intents = createIntents<Item>(keyOf)
    const clock = manualClock()
    const daemon = sent()
    intents.observe([running])
    intents.hold("stop:a", "stop", { id: "a" }, stopping("a"), daemon.dispatch, clock.timers, 5_000)
    intents.undo("stop:a")
    expect(intents.project([running])).toEqual([running])
    expect(intents.state("stop:a")).toEqual({ busy: false, failure: null, holding: null })
    clock.advance(60_000)
    await Promise.resolve()
    expect(daemon.calls).toEqual([])
  })

  test("sending now skips the rest of the window, once, and a second hold on the same press meanwhile is ignored", async () => {
    const intents = createIntents<Item>(keyOf)
    const clock = manualClock()
    const daemon = sent()
    intents.observe([running])
    intents.hold("stop:a", "stop", { id: "a" }, stopping("a"), daemon.dispatch, clock.timers, 5_000)
    intents.hold("stop:a", "stop", { id: "a" }, stopping("a"), daemon.dispatch, clock.timers, 5_000)
    clock.advance(1_000)
    intents.send("stop:a")
    await Promise.resolve()
    expect(daemon.calls).toEqual(["stop"])
    expect(intents.project([running])).toEqual([{ ...running, state: "stopping" }])
    clock.advance(60_000)
    intents.send("stop:a")
    await Promise.resolve()
    expect(daemon.calls).toEqual(["stop"])
  })

  test("the row moving past what was asked sends the press at once, and the window then sends nothing more", async () => {
    const intents = createIntents<Item>(keyOf)
    const clock = manualClock()
    const daemon = sent()
    intents.observe([running])
    intents.hold("stop:a", "stop", { id: "a" }, stopping("a"), daemon.dispatch, clock.timers, 5_000)
    clock.advance(1_000)
    intents.observe([{ ...running, state: "idle" }])
    await Promise.resolve()
    expect(daemon.calls).toEqual(["stop"])
    expect(intents.state("stop:a").holding).toBeNull()
    clock.advance(60_000)
    await Promise.resolve()
    expect(daemon.calls).toEqual(["stop"])
  })
})

describe("useIntents", () => {
  function Rows({ items, dispatch }: { readonly items: readonly Item[]; readonly dispatch: (action: string, input: object) => Promise<object> }) {
    const intents = useIntents({ identity: "rows-test", rows: items, keyOf, dispatch, projectionOf: (action, input) => (action === "stop" ? stopping((input as { id: string }).id) : queued((input as { id: string }).id, action)) })
    return (
      <ul>
        {intents.rows.map((item) => (
          <li key={item.id}>
            {item.id} {item.state} {item.queued.join(",")}
            <Press kind="quiet" size="sm" icon="square" onClick={() => intents.controls.run(`stop:${item.id}`, "stop", { id: item.id })}>Stop</Press>
            <Press kind="quiet" size="sm" icon="bolt" onClick={() => intents.controls.run(`fix:${item.id}`, "fix", { id: item.id })}>Fix</Press>
            {intents.controls.state(`stop:${item.id}`).failure ?? ""}
          </li>
        ))}
      </ul>
    )
  }

  test("the row wears stopping from the press, Fix queues behind it, and neither press is ever disabled", async () => {
    const answers: Array<ReturnType<typeof deferred>> = []
    const dispatch = () => {
      const answer = deferred()
      answers.push(answer)
      return answer.promise
    }
    const view = render(<Rows items={[running]} dispatch={dispatch} />)
    fireEvent.click(view.getByRole("button", { name: "Stop" }))
    expect(view.getByText(/a stopping/)).toBeDefined()
    expect((view.getByRole("button", { name: "Fix" }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(view.getByRole("button", { name: "Fix" }))
    expect(view.getByText(/a stopping fix/)).toBeDefined()
    expect((view.getByRole("button", { name: "Stop" }) as HTMLButtonElement).disabled).toBe(false)
    await act(async () => { for (const answer of answers) answer.resolve({}) })
    view.rerender(<Rows items={[{ ...running, state: "idle", queued: ["fix"] }]} dispatch={dispatch} />)
    expect(view.getByText(/a idle fix/)).toBeDefined()
  })
})

describe("useControls", () => {
  function Refresh({ dispatch }: { readonly dispatch: (action: string, input: object) => Promise<object> }) {
    const controls = useControls(dispatch)
    const [presses, setPresses] = useState(0)
    const state = controls.state("refresh")
    return (
      <div>
        <Press kind="quiet" size="sm" icon="refresh" busy={state.busy === true} onClick={() => { setPresses((count) => count + 1); controls.run("refresh", "refresh", {}) }}>Refresh</Press>
        <span>{presses}</span>
        <span role="alert">{state.failure ?? ""}</span>
      </div>
    )
  }

  test("stays the thin keyed wrapper: busy is paint until answered, and a refusal is said", async () => {
    const answer = deferred()
    const view = render(<Refresh dispatch={answer.dispatch} />)
    fireEvent.click(view.getByRole("button", { name: "Refresh" }))
    expect(view.getByRole("button", { name: "Refresh" }).getAttribute("aria-busy")).toBe("true")
    await act(async () => { answer.reject(new Error("GitHub is resting.")) })
    expect(view.getByRole("alert").textContent).toBe("GitHub is resting.")
  })
})
