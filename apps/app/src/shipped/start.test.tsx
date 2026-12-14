import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered } from "../../../../packages/client/src/fake"
import { fixture } from "../../../../packages/view/src/fake"
import { bubbleOpened, glyphed, pageOn } from "../../test-support/page"

afterEach(cleanup)

const page = () => within(document.body)
const startPress = async (): Promise<HTMLElement> => within(await bubbleOpened()).getByRole("button", { name: "Start a Tendy" })
const dialog = (): HTMLElement => page().getByRole("region", { name: "Start a Tendy in Home" })

test("Start a Tendy opened from the bubble's row reads what the role may run on, says what each line holds, and Start sends one tendies.start with every field, while Cancel sends nothing", async () => {
  const { callsTo } = pageOn(fixture(), { "tendies.start": () => answered({ kind: "done", done: { started: "t-moss" } }) })
  await act(async () => void fireEvent.click(await startPress()))
  const start = await within(dialog()).findByRole("button", { name: "Runs on: The garden's fallbacks" })
  const shown = within(dialog())
  expect({
    heading: dialog().querySelector("[data-composer]") !== null,
    lines: ["Role", "Runs on", "Name", "What it is for"].map((line) => shown.getAllByText(line, { exact: true }).length),
    role: glyphed(shown.getByRole("button", { name: /Builder/ })),
    runsOn: start.textContent,
    boxes: [shown.getByRole("textbox", { name: "Name" }).getAttribute("placeholder"), shown.getByRole("textbox", { name: "What it is for" }).getAttribute("placeholder")],
    presses: [glyphed(shown.getByRole("button", { name: /^Start/ })), glyphed(shown.getByRole("button", { name: "Cancel" }))],
    held: shown.getByRole("button", { name: /^Start/ }).getAttribute("aria-disabled") === "true",
    picks: callsTo("tendies.picks"),
  }).toEqual({
    heading: true,
    lines: [1, 1, 1, 1],
    role: ["Builder", true],
    runsOn: "The garden's fallbacks",
    boxes: ["Left empty, Tend picks a name", "What should this Tendy work on?"],
    presses: [["Start", true], ["Cancel", true]],
    held: true,
    picks: [{ kind: "start", parent: "t-juniper", role: "builder", machine: "local" }],
  })

  await act(async () => void fireEvent.click(shown.getByRole("button", { name: "Cancel" })))
  expect([page().queryByRole("region", { name: "Start a Tendy in Home" }), callsTo("tendies.start")]).toEqual([null, []])

  await act(async () => void fireEvent.click(await startPress()))
  await within(dialog()).findByRole("button", { name: "Runs on: The garden's fallbacks" })
  fireEvent.input(within(dialog()).getByRole("textbox", { name: "Name" }), { target: { value: "Thistle" } })
  fireEvent.input(within(dialog()).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
  await act(async () => void fireEvent.click(within(dialog()).getByRole("button", { name: /^Start/ })))
  await waitFor(() => expect(callsTo("tendies.start")).toEqual([{ role: "builder", parent: "t-juniper", name: "Thistle", brief: "Add the products test", machine: "local", route: null, repository: null, once: null, reads: { kind: "tip" }, tells: "nobody" }]))
  expect([page().queryByRole("region", { name: "Start a Tendy in Home" }), page().getByText("Started Thistle in Home.").textContent]).toEqual([null, "Started Thistle in Home."])
})


test("a new top-level garden can be written before routes load, moved inline, put aside and resumed without sending", async () => {
  const { client, callsTo } = pageOn(fixture(), {})
  const add = await page().findByRole("button", { name: "New garden" })
  const release = client.holds()
  await act(async () => void fireEvent.click(add))
  expect(page().queryByRole("dialog", { name: /Start a Tendy/ })).toBeNull()
  const field = within(dialog()).getByRole("textbox", { name: "What it is for" })
  fireEvent.input(field, { target: { value: "Review invoices" } })
  fireEvent.input(within(dialog()).getByRole("textbox", { name: "Name" }), { target: { value: "Invoices" } })
  const location = within(dialog()).getByRole("combobox", { name: "Garden" })
  fireEvent.change(location, { target: { value: "t-moss" } })
  const moved = page().getByRole("region", { name: "Start a Tendy in Moss" })
  expect((within(moved).getByRole("textbox", { name: "What it is for" }) as HTMLTextAreaElement).value).toBe("Review invoices")
  await act(async () => void fireEvent.keyDown(field, { key: "Escape" }))
  expect(page().queryByRole("region", { name: "Start a Tendy in Moss" })).toBeNull()
  await act(async () => void fireEvent.click(page().getByRole("button", {name:"Resume Invoices"})))
  await act(async () => release())
  const resumed = page().getByRole("region", { name: "Start a Tendy in Moss" })
  expect((within(resumed).getByRole("textbox", { name: "What it is for" }) as HTMLTextAreaElement).value).toBe("Review invoices")
  expect(callsTo("tendies.start")).toEqual([])
  expect(callsTo("tendies.picks").at(-1)).toMatchObject({parent:"t-moss"})
})
