import "../../testing/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { useState } from "react"

import { CalendarPicker } from "./calendar-picker"
import type { CalendarChoice } from "./calendar/port"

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

test("calendar consent opens transiently and clears a pasted redirect before completion", async () => {
  const opened: string[] = []
  const completed: string[] = []
  let reloads = 0
  let finish: (() => void) | undefined
  const pending = new Promise<void>((resolve) => { finish = resolve })
  const url = "https://accounts.google.com/o/oauth2/v2/auth?state=transient"
  const redirect = "http://localhost:1/?state=transient&code=private-code"
  const Picker = () => {
    const [choices, setChoices] = useState<CalendarChoice[]>([])
    return <CalendarPicker selected={[]} choices={choices} busy={false} error="" onToggle={() => {}}
      onRefresh={() => { reloads += 1; setChoices([{ id: "work", label: "Work" }]) }}
      onSync={() => {}} onSave={() => {}} onCancel={() => {}} onSettings={() => {}}
      connection={{ label: "Google Calendar", begin: async () => url, open: (value) => { opened.push(value) },
        complete: async (value) => { completed.push(value); await pending } }} />
  }
  const view = render(<Picker />)
  fireEvent.click(view.getByRole("button", { name: "Open consent" }))
  await waitFor(() => expect(opened).toEqual([url]))
  expect(view.getByRole("link", { name: "Open consent link" }).getAttribute("href")).toBe(url)
  fireEvent.change(view.getByRole("textbox", { name: "Complete browser redirect URL" }), { target: { value: redirect } })
  fireEvent.click(view.getByRole("button", { name: "Finish connection" }))
  await waitFor(() => expect(completed).toEqual([redirect]))
  expect((view.getByRole("textbox", { name: "Complete browser redirect URL" }) as HTMLTextAreaElement).value).toBe("")
  expect(view.container.textContent).not.toContain("private-code")
  finish!()
  await waitFor(() => expect(view.getByRole("status").textContent).toContain("connected"))
  expect(reloads).toBe(1)
  expect(view.getByRole("checkbox", { name: "Work" })).toBeTruthy()
})

test("a refused redirect does not refresh choices or show the code", async () => {
  let reloads = 0
  const view = render(<CalendarPicker selected={[]} choices={[]} busy={false} error="" onToggle={() => {}}
    onRefresh={() => { reloads += 1 }} onSync={() => {}} onSave={() => {}} onCancel={() => {}} onSettings={() => {}}
    connection={{ label: "Google Calendar", begin: async () => "", open: () => {},
      complete: async (redirect) => { throw new Error(`rejected ${redirect}`) } }} />)
  fireEvent.change(view.getByRole("textbox", { name: "Complete browser redirect URL" }), { target: { value: "http://localhost:1/?state=s&code=private-code" } })
  fireEvent.click(view.getByRole("button", { name: "Finish connection" }))
  await waitFor(() => expect(view.getByRole("status").textContent).toContain("Could not finish"))
  expect(reloads).toBe(0)
  expect(view.container.textContent).not.toContain("private-code")
})
