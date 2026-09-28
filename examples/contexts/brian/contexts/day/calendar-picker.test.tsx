import "../../testing/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render } from "@testing-library/react"

import { CalendarPicker } from "./calendar-picker"

afterEach(cleanup)

test("the inline calendar picker keeps selected and newly available calendars distinct", () => {
  const toggled: Array<{ id: string; selected: boolean }> = []
  let syncs = 0
  const view = render(<CalendarPicker
    selected={["work", "missing"]}
    choices={[{ id: "work", label: "Team" }, { id: "personal", label: "Personal" }]}
    busy={false} error=""
    onToggle={(id, selected) => toggled.push({ id, selected })}
    onRefresh={() => {}} onSync={() => { syncs += 1 }} onSave={() => {}} onCancel={() => {}} onSettings={() => {}}
  />)
  expect((view.getByRole("checkbox", { name: "Team" }) as HTMLInputElement).checked).toBe(true)
  expect(view.getByText("missing · unavailable")).toBeTruthy()
  fireEvent.click(view.getByRole("checkbox", { name: "Personal" }))
  expect(toggled).toEqual([{ id: "personal", selected: true }])
  fireEvent.click(view.getByRole("button", { name: "Sync saved calendars" }))
  expect(syncs).toBe(1)
  expect(view.queryByRole("dialog")).toBeNull()
})

test("a disconnected picker explains the settings path without losing its selection", () => {
  let settings = 0
  const view = render(<CalendarPicker
    selected={["work"]} choices={[]} busy={false} error="Google Calendar is not connected."
    onToggle={() => {}} onRefresh={() => {}} onSync={() => {}} onSave={() => {}} onCancel={() => {}} onSettings={() => { settings += 1 }}
  />)
  expect(view.getByText("Google Calendar is not connected.")).toBeTruthy()
  expect((view.getByRole("checkbox", { name: "work · unavailable" }) as HTMLInputElement).checked).toBe(true)
  fireEvent.click(view.getByRole("button", { name: "Day settings" }))
  expect(settings).toBe(1)
})
