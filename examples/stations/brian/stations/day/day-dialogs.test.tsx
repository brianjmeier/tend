import "../../testing/test-dom"
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "../../../../../packages/renderer/test-support/render"
import { GoalDialog, BlockTimeDialog } from "./day-dialogs"
import type { DrawnBlock } from "./presentation"

afterEach(cleanup)
const pending = () => {
  const calls: { action: string; input: object; resolve: (value: object) => void; reject: (error: Error) => void }[] = []
  const dispatch = (action: string, input: object) => new Promise<object>((resolve, reject) => calls.push({ action, input, resolve, reject }))
  return { calls, dispatch }
}

test("Goal submit coalesces the unchanged generation without locking editing or Cancel", async () => {
  const { calls, dispatch } = pending()
  let closed = 0
  const view = render(<GoalDialog open goal={null} repositories={["tend"]} dispatch={dispatch} onClose={() => { closed++ }} />)
  const field = view.getByRole("textbox", { name: "New Goal" }) as HTMLInputElement
  fireEvent.input(field, { target: { value: "First Goal" } })
  const form = view.container.querySelector("form")!
  act(() => { fireEvent.submit(form); fireEvent.submit(form) })
  expect(calls).toHaveLength(1)
  expect(field.disabled).toBe(false)
  expect((view.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(view.getByRole("button", { name: "Cancel" }))
  expect(closed).toBe(1)
  await act(async () => calls[0]!.resolve({}))
  expect(closed).toBe(1)
})

test("an edited Goal can retry its refusal while an earlier generation remains pending", async () => {
  const { calls, dispatch } = pending()
  let closed = 0
  const view = render(<GoalDialog open goal={null} repositories={["tend"]} dispatch={dispatch} onClose={() => { closed++ }} />)
  const field = view.getByRole("textbox", { name: "New Goal" }) as HTMLInputElement
  const form = view.container.querySelector("form")!
  fireEvent.input(field, { target: { value: "Older" } })
  fireEvent.submit(form)
  fireEvent.input(field, { target: { value: "  Newer  " } })
  fireEvent.change(view.getByRole("combobox", { name: "Goal repository" }), { target: { value: "tend" } })
  fireEvent.submit(form)
  expect(calls).toHaveLength(2)
  await act(async () => calls[1]!.reject(new Error("Newer refused")))
  await view.findByText("Newer refused")
  expect(field.value).toBe("  Newer  ")
  fireEvent.submit(form)
  expect(calls).toHaveLength(3)
  await act(async () => calls[0]!.resolve({}))
  expect(closed).toBe(0)
  fireEvent.submit(form)
  expect(calls).toHaveLength(3)
  await act(async () => calls[2]!.resolve({}))
  expect(closed).toBe(1)
})

test("changing Goal subject fences a late answer and native Escape remains available", async () => {
  const { calls, dispatch } = pending()
  let closed = 0
  const props = { repositories: [], dispatch, onClose: () => { closed++ } }
  const view = render(<GoalDialog {...props} open goal={null} />)
  fireEvent.input(view.getByRole("textbox", { name: "New Goal" }), { target: { value: "Older" } })
  fireEvent.submit(view.container.querySelector("form")!)
  view.rerender(<GoalDialog {...props} open goal={{ id: "other", line: "Other Goal", agreedLabel: "today", revision: 1 }} />)
  await act(async () => calls[0]!.resolve({}))
  expect(closed).toBe(0)
  expect((view.getByRole("textbox", { name: "Goal" }) as HTMLInputElement).value).toBe("Other Goal")
  fireEvent.input(view.getByRole("textbox", { name: "Goal" }), { target: { value: "Other changed" } })
  fireEvent.submit(view.container.querySelector("form")!)
  fireEvent(view.getByRole("dialog"), new window.Event("cancel", { bubbles: true, cancelable: true }))
  expect(closed).toBe(1)
})

const aBlock = (id: string, hour: number): DrawnBlock => ({ id, title: id, span: { start: Date.UTC(2026,9,5,hour), end: Date.UTC(2026,9,5,hour+1) }, spanLabel: "", state: "resting", word: "", headline: "", headlineTone: "none", chips: [], age: "", press: null, menu: [], children: [] })

test("time commit coalesces synchronously and cannot close a different block", async () => {
  const { calls, dispatch } = pending()
  let closed = 0
  const props = { span: null, names: [], occupied: [], zone: "UTC", dispatch, onClose: () => { closed++ } }
  const view = render(<BlockTimeDialog {...props} block={aBlock("a", 9)} />)
  const form = view.container.querySelector("form")!
  act(() => { fireEvent.submit(form); fireEvent.submit(form) })
  expect(calls).toHaveLength(1)
  expect(calls[0]!.input).toMatchObject({ id: "a" })
  view.rerender(<BlockTimeDialog {...props} block={aBlock("b", 12)} />)
  await act(async () => calls[0]!.resolve({}))
  expect(closed).toBe(0)
  expect((view.getByLabelText("Starts") as HTMLInputElement).value).toBe("12:00")
  expect((view.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(false)
})
