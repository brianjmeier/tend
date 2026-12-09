import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered } from "../../../../packages/client/src/fake"
import { fixture } from "../../../../packages/view/src/fake"
import { bubbleOpened, glyphed, pageOn } from "../../test-support/page"

afterEach(cleanup)

const page = () => within(document.body)
const startPress = async (): Promise<HTMLElement> => within(await bubbleOpened()).getByRole("button", { name: "Start a Tendy" })
const dialog = (): HTMLElement => page().getByRole("dialog", { name: "Start a Tendy in Home" })

test("Start a Tendy opened from the bubble's row reads what the role may run on, says what each line holds, and Start sends one tendies.start with every field, while Cancel sends nothing", async () => {
  const { callsTo } = pageOn(fixture(), { "tendies.start": () => answered({ kind: "done", done: { started: "t-moss" } }) })
  await act(async () => void fireEvent.click(await startPress()))
  const start = await within(dialog()).findByRole("button", { name: "Runs on: The garden's fallbacks" })
  const shown = within(dialog())
  expect({
    heading: dialog().textContent!.startsWith("Start a Tendy in Home"),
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
    boxes: ["Left empty, Tend picks a name", "Add the missing test on the products endpoint"],
    presses: [["Start", true], ["Cancel", true]],
    held: true,
    picks: [{ kind: "start", parent: "t-juniper", role: "builder", machine: "local" }],
  })

  await act(async () => void fireEvent.click(shown.getByRole("button", { name: "Cancel" })))
  expect([page().queryByRole("dialog", { name: "Start a Tendy in Home" }), callsTo("tendies.start")]).toEqual([null, []])

  await act(async () => void fireEvent.click(await startPress()))
  await within(dialog()).findByRole("button", { name: "Runs on: The garden's fallbacks" })
  fireEvent.input(within(dialog()).getByRole("textbox", { name: "Name" }), { target: { value: "Thistle" } })
  fireEvent.input(within(dialog()).getByRole("textbox", { name: "What it is for" }), { target: { value: "Add the products test" } })
  await act(async () => void fireEvent.click(within(dialog()).getByRole("button", { name: /^Start/ })))
  await waitFor(() => expect(callsTo("tendies.start")).toEqual([{ role: "builder", parent: "t-juniper", name: "Thistle", brief: "Add the products test", machine: "local", route: null, repository: null, once: null, reads: { kind: "tip" }, tells: "nobody" }]))
  expect([page().queryByRole("dialog", { name: "Start a Tendy in Home" }), page().getByText("Started Thistle in Home.").textContent]).toEqual([null, "Started Thistle in Home."])
})
