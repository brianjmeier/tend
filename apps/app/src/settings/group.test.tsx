import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render, within } from "@testing-library/react"

import { Group, SettingsCard } from "./group"

afterEach(cleanup)

test("a group is named by an eyebrow over its card, and its note sits on the eyebrow's line outside the name", () => {
  const view = render(
    <Group name="Home" note="every garden starts from these">
      <p>a row</p>
    </Group>,
  )
  const group = view.getByRole("region", { name: "Home" })
  const heading = within(group).getByRole("heading", { level: 3, name: "Home" })
  const note = within(group).getByText("every garden starts from these")
  expect([heading.className.split(" ").filter((one) => one === "text-eyebrow" || one === "uppercase" || one === "text-faint"), note.parentElement === heading.parentElement, heading.contains(note)]).toEqual([["text-eyebrow", "uppercase", "text-faint"], true, false])
})

test("a group with no note draws its eyebrow alone", () => {
  const view = render(
    <Group name="Agents" note={null}>
      <p>a row</p>
    </Group>,
  )
  expect([view.getByRole("heading", { level: 3 }).textContent, view.container.querySelector("[data-heading-note]")]).toEqual(["Agents", null])
})

test("a settings card draws no shadow and no side padding: its rows carry the inset, so their dividers reach both edges", () => {
  const view = render(
    <SettingsCard>
      <p>a row</p>
    </SettingsCard>,
  )
  const card = view.container.querySelector<HTMLElement>("[data-settings-card]")!.className.split(" ")
  expect([card.includes("rows-inset"), card.filter((one) => one.startsWith("shadow") || /^p[xl]?-/.test(one))]).toEqual([true, []])
})
