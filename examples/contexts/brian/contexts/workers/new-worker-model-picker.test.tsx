import "../../testing/test-dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import type { ProgramMenuTimers, RegionStart } from "tend/kit"

import { NewWorkerModelPicker } from "./new-worker-model-picker"

afterEach(cleanup)

const listed = (program: string, value: string) => ({
  status: "ok", sourceProgram: program,
  models: [{ value, label: value }], selectable: true,
  catalog: { updatedAt: "2026-09-28T12:00:00.000Z", stale: false, selectable: true },
})

const manualRetryTimers = () => {
  const scheduled: Array<{ callback: () => void; ms: number; active: boolean }> = []
  const timers: ProgramMenuTimers = {
    setTimeout: (callback, ms) => {
      const timer = { callback, ms, active: true }
      scheduled.push(timer)
      return timer
    },
    clearTimeout: handle => { (handle as typeof scheduled[number]).active = false },
  }
  const fire = async (ms: number) => {
    const timer = scheduled.find(entry => entry.active && entry.ms === ms)
    if (timer === undefined) throw new Error(`No ${ms} ms retry was scheduled`)
    timer.active = false
    await act(async () => timer.callback())
  }
  return { timers, scheduled, fire }
}

const start: RegionStart = {
  agent: { program: "pi", label: "Pi" },
  programs: async () => ({ currentProgram: "pi", programs: [
    { id: "pi", label: "Pi", state: "ready", available: true },
    { id: "opencode", label: "OpenCode", state: "ready", available: true },
  ] }),
  run: (_program, submit) => submit(),
}

test("an open New Worker menu retries an unavailable cache and offers the recovered exact route", async () => {
  const retry = manualRetryTimers()
  const reads: string[] = []
  const chosen: string[] = []
  const view = render(<NewWorkerModelPicker contextId="workers" start={start} program={null} model="" blocked={false}
    dispatch={async (_action, input) => {
      const program = (input as { program: string }).program
      reads.push(program)
      return reads.length === 1 ? { status: "unavailable", sourceProgram: program } : listed(program, "pi/recovered")
    }} onChoose={(_program, model) => chosen.push(model)} retryTimers={retry.timers} />)
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  await waitFor(() => expect(view.getByText("Model catalog unavailable for this provider.")).toBeDefined())
  expect(reads).toEqual(["pi"])
  await retry.fire(1_000)
  fireEvent.click(await view.findByRole("button", { name: "pi/recovered, pi/recovered" }))
  expect(chosen).toEqual(["pi/recovered"])
  expect(reads).toEqual(["pi", "pi"])
  expect(retry.scheduled.filter(entry => entry.active)).toHaveLength(0)
})

test("New Worker keeps stale rows blocked until a retry returns a selectable catalog", async () => {
  const retry = manualRetryTimers()
  let reads = 0
  const chosen: string[] = []
  const view = render(<NewWorkerModelPicker contextId="workers" start={start} program={null} model="" blocked={false}
    dispatch={async (_action, input) => {
      const program = (input as { program: string }).program
      const answer = listed(program, "pi/current")
      return ++reads === 1 ? { ...answer, selectable: false, catalog: { ...answer.catalog, stale: true, selectable: false } } : answer
    }} onChoose={(_program, model) => chosen.push(model)} retryTimers={retry.timers} />)
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  const row = await view.findByRole("button", { name: "pi/current, pi/current" }) as HTMLButtonElement
  expect(row.disabled).toBe(true)
  await retry.fire(1_000)
  expect(row.disabled).toBe(false)
  fireEvent.click(row)
  expect(chosen).toEqual(["pi/current"])
  expect(reads).toBe(2)
})

test("New Worker observes a cold cache after 15 seconds and bounds retries per tab visit", async () => {
  const retry = manualRetryTimers()
  let reads = 0
  const view = render(<NewWorkerModelPicker contextId="workers" start={start} program={null} model="" blocked={false}
    dispatch={async (_action, input) => {
      const program = (input as { program: string }).program
      return ++reads === 7 && program === "pi" ? listed(program, "pi/cold") : { status: "unavailable", sourceProgram: program }
    }}
    onChoose={() => {}} retryTimers={retry.timers} />)
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  await waitFor(() => expect(reads).toBe(1))
  for (const delay of [1_000, 2_000, 4_000, 4_000, 4_000]) await retry.fire(delay)
  expect(reads).toBe(6)
  expect(view.queryByRole("button", { name: "pi/cold, pi/cold" })).toBeNull()
  await retry.fire(4_000)
  expect(await view.findByRole("button", { name: "pi/cold, pi/cold" })).toBeDefined()
  expect(reads).toBe(7)
  expect(retry.scheduled.filter(entry => entry.active)).toHaveLength(0)
  fireEvent.click(view.getByRole("tab", { name: "OpenCode" }))
  await waitFor(() => expect(reads).toBe(8))
  fireEvent.click(view.getByRole("tab", { name: "Pi" }))
  await waitFor(() => expect(reads).toBe(9))
  expect(retry.scheduled.some(entry => entry.active && entry.ms === 1_000)).toBe(true)
})

test("New Worker fences an old context's pending catalog when the context changes", async () => {
  const retry = manualRetryTimers()
  let oldRead = 0
  let newRead = 0
  let release!: (value: object) => void
  const oldAnswer = new Promise<object>(resolve => { release = resolve })
  const common = { start, program: null, model: "", blocked: false, onChoose: () => {}, retryTimers: retry.timers }
  const view = render(<NewWorkerModelPicker {...common} contextId="workers" dispatch={async () => { oldRead++; return oldAnswer }} />)
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  await waitFor(() => expect(oldRead).toBe(1))
  view.rerender(<NewWorkerModelPicker {...common} contextId="other" dispatch={async () => { newRead++; return listed("pi", "pi/new-context") }} />)
  expect(await view.findByRole("button", { name: "pi/new-context, pi/new-context" })).toBeDefined()
  await act(async () => release(listed("pi", "pi/old-context")))
  expect(view.queryByRole("button", { name: "pi/old-context, pi/old-context" })).toBeNull()
  expect(newRead).toBe(1)
  let releaseThird!: (value: object) => void
  const thirdAnswer = new Promise<object>(resolve => { releaseThird = resolve })
  view.rerender(<NewWorkerModelPicker {...common} contextId="third" dispatch={async () => thirdAnswer} />)
  expect(view.queryByRole("button", { name: "pi/new-context, pi/new-context" })).toBeNull()
  await act(async () => releaseThird(listed("pi", "pi/third-context")))
  expect(view.getByRole("button", { name: "pi/third-context, pi/third-context" })).toBeDefined()
})

test("New Worker drops a pending retry on tab change and clears its timer on close", async () => {
  const retry = manualRetryTimers()
  const reads: string[] = []
  let resolvePi!: (value: object) => void
  const heldPi = new Promise<object>(resolve => { resolvePi = resolve })
  const view = render(<NewWorkerModelPicker contextId="workers" start={start} program={null} model="" blocked={false}
    dispatch={async (_action, input) => {
      const program = (input as { program: string }).program
      reads.push(program)
      if (program === "pi" && reads.filter(id => id === "pi").length === 2) return heldPi
      return { status: "unavailable", sourceProgram: program }
    }} onChoose={() => {}} retryTimers={retry.timers} />)
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  await waitFor(() => expect(reads).toEqual(["pi"]))
  await waitFor(() => expect(retry.scheduled.some(entry => entry.active && entry.ms === 1_000)).toBe(true))
  await retry.fire(1_000)
  expect(reads).toEqual(["pi", "pi"])
  fireEvent.click(await view.findByRole("tab", { name: "OpenCode" }))
  await waitFor(() => expect(reads).toEqual(["pi", "pi", "opencode"]))
  await act(async () => resolvePi(listed("pi", "pi/late")))
  expect(view.queryByRole("button", { name: "pi/late, pi/late" })).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Provider and model: Pi, default" }))
  expect(retry.scheduled.filter(entry => entry.active)).toHaveLength(0)
})
