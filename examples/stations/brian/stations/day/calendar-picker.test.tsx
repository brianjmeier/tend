import "../../testing/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, renderOnIO, waitFor } from "../../../../../packages/renderer/test-support/render"
import { useState } from "react"

import { CalendarPicker } from "./calendar-picker"
import type { CalendarChoice } from "./calendar/port"

afterEach(cleanup)

test("Day's calendars keep selected and newly available calendars distinct; a box is the whole choice, no Save behind it (DAY-09)", () => {
  const toggled: Array<{ id: string; selected: boolean }> = []
  let reloads = 0
  const view = render(<CalendarPicker
    selected={["work", "missing"]}
    choices={[{ id: "work", label: "Team" }, { id: "personal", label: "Personal" }]}
    busy={false} error=""
    onToggle={(id, selected) => toggled.push({ id, selected })}
    onRefresh={() => { reloads += 1 }}
  />)
  expect((view.getByRole("checkbox", { name: "Team" }) as HTMLInputElement).checked).toBe(true)
  expect(view.getByText("missing · unavailable")).toBeTruthy()
  fireEvent.click(view.getByRole("checkbox", { name: "Personal" }))
  expect(toggled).toEqual([{ id: "personal", selected: true }])
  fireEvent.click(view.getByRole("button", { name: "Reload list" }))
  expect(reloads).toBe(1)
  expect(view.queryByRole("button", { name: /Save/ })).toBeNull()
  expect(view.queryByRole("dialog")).toBeNull()
})

test("a disconnected list says why without losing its selection", () => {
  const view = render(<CalendarPicker
    selected={["work"]} choices={[]} busy={false} error="Google Calendar is not connected."
    onToggle={() => {}} onRefresh={() => {}}
  />)
  expect(view.getByText("Google Calendar is not connected.")).toBeTruthy()
  expect((view.getByRole("checkbox", { name: "work · unavailable" }) as HTMLInputElement).checked).toBe(true)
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
     
      connection={{ label: "Google Calendar", completion: "paste", begin: async () => ({ url, completion: "paste" }), open: (value) => { opened.push(value) },
        complete: async (value) => { completed.push(value); await pending; return true } }} />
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
    onRefresh={() => { reloads += 1 }}
    connection={{ label: "Google Calendar", completion: "paste", begin: async () => ({ url: "", completion: "paste" }), open: () => {},
      complete: async () => { throw new Error("Could not finish the calendar connection. Begin again.") } }} />)
  fireEvent.change(view.getByRole("textbox", { name: "Complete browser redirect URL" }), { target: { value: "http://localhost:1/?state=s&code=private-code" } })
  fireEvent.click(view.getByRole("button", { name: "Finish connection" }))
  await waitFor(() => expect(view.getByRole("status").textContent).toContain("Could not finish"))
  expect(reloads).toBe(0)
  expect(view.container.textContent).not.toContain("private-code")
})


test("Zapier consent polls without a pasted redirect", async () => {
  const opened: string[] = []
  const checked: string[] = []
  let reloads = 0
  const { view, advance } = renderOnIO(<CalendarPicker selected={[]} choices={[]} busy={false} error="" onToggle={() => {}}
    onRefresh={() => { reloads += 1 }} connection={{ label: "Google Calendar with Zapier", completion: "poll",
      begin: async () => ({ url: "https://zapier.com/connections/start/temporary", attempt: "opaque-attempt", completion: "poll" }),
      open: (url) => { opened.push(url) }, complete: async (attempt) => { checked.push(attempt); return true } }} />)
  fireEvent.click(view.getByRole("button", { name: "Connect Google Calendar" }))
  await waitFor(() => expect(view.getByRole("status").textContent).toContain("Day will notice"))
  await advance(1000)
  await waitFor(() => expect(opened).toEqual(["https://zapier.com/connections/start/temporary"]))
  expect(view.queryByRole("textbox", { name: "Complete browser redirect URL" })).toBeNull()
  await waitFor(() => expect(checked).toEqual(["opaque-attempt"]), { timeout: 3000 })
  await waitFor(() => expect(view.getByRole("status").textContent).toContain("connected"))
  expect(reloads).toBe(1)
})

test("closing the picker before connection start resolves does not open its stale URL", async () => {
  let finish: ((value: { url: string; attempt: string; completion: "poll" }) => void) | undefined
  const pending = new Promise<{ url: string; attempt: string; completion: "poll" }>((resolve) => { finish = resolve })
  const opened: string[] = []
  const view = render(<CalendarPicker selected={[]} choices={[]} busy={false} error="" onToggle={() => {}} onRefresh={() => {}}
    connection={{ label: "Google Calendar with Zapier", completion: "poll", begin: () => pending,
      open: (url) => { opened.push(url) }, complete: async () => true }} />)
  fireEvent.click(view.getByRole("button", { name: "Connect Google Calendar" }))
  view.unmount()
  finish!({ url: "https://zapier.com/connections/start/old", attempt: "old", completion: "poll" })
  await Promise.resolve(); await Promise.resolve()
  expect(opened).toEqual([])
})

test("a Zapier sign-in error stops polling and stays actionable", async () => {
  const { view, advance } = renderOnIO(<CalendarPicker selected={[]} choices={[]} busy={false} error="" onToggle={() => {}} onRefresh={() => {}}
    connection={{ label: "Google Calendar with Zapier", completion: "poll",
      begin: async () => ({ url: "https://zapier.com/connections/start/temporary", attempt: "attempt", completion: "poll" }),
      open: () => {}, complete: async () => { throw new Error("Sign in to Zapier on Day's machine first.") } }} />)
  fireEvent.click(view.getByRole("button", { name: "Connect Google Calendar" }))
  await waitFor(() => expect(view.getByRole("status").textContent).toContain("Day will notice"))
  await advance(1000)
  await waitFor(() => expect(view.getByRole("status").textContent).toContain("Sign in to Zapier"), { timeout: 3000 })
  expect(view.getByRole("status").textContent).not.toContain("Waiting")
})

test("duplicate consent starts coalesce and a closed picker cannot refresh after a late poll", async () => {
  let starts = 0
  let refreshes = 0
  const completion = Promise.withResolvers<boolean>()
  const { view, advance } = renderOnIO(<CalendarPicker selected={[]} choices={[]} busy={false} error="" onToggle={() => {}} onRefresh={() => { refreshes += 1 }}
    connection={{ label: "Google Calendar with Zapier", completion: "poll",
      begin: async () => { starts += 1; return { url: "https://zapier.com/connect", attempt: "pending", completion: "poll" } },
      open: () => {}, complete: () => completion.promise }} />)
  const button = view.getByRole("button", { name: "Connect Google Calendar" })
  fireEvent.click(button)
  fireEvent.click(button)
  expect(starts).toBe(1)
  await waitFor(() => expect(view.getByRole("status").textContent).toContain("Day will notice"))
  await advance(1000)
  view.unmount()
  completion.resolve(true)
  await Promise.resolve()
  await Promise.resolve()
  expect(refreshes).toBe(0)
})
