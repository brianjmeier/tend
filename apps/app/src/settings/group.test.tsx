import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render, within } from "@testing-library/react"

import { CardDivider, Eyebrow, Group, SettingsCard } from "./group"

afterEach(cleanup)

test("a group is named over its card, and its note sits on the heading's line outside the name", () => {
  const view = render(
    <Group level="h3" name="Home" note="every garden starts from these">
      <p>a row</p>
    </Group>,
  )
  const group = view.getByRole("region", { name: "Home" })
  const heading = within(group).getByRole("heading", { level: 3, name: "Home" })
  const note = within(group).getByText("every garden starts from these")
  expect([note.parentElement === heading.parentElement, heading.contains(note)]).toEqual([true, false])
})

test("an eyebrow and a sub-heading read in two voices, so a garden and a block inside it never look alike", () => {
  const view = render(
    <>
      <Eyebrow level="h3" voice="eyebrow" id="garden" name="Moss" note="3 more as Home" press={null} />
      <Eyebrow level="h4" voice="sub" id="block" name="Fallbacks" note="2 maps" press={null} />
    </>,
  )
  const voice = (level: number): readonly string[] => view.getByRole("heading", { level }).className.split(" ").filter((one) => one.startsWith("text-") || one === "uppercase")
  const note = (words: string): readonly string[] => view.getByText(words).className.split(" ").filter((one) => one.startsWith("text-") || one.startsWith("font-"))
  expect([voice(3), note("3 more as Home"), voice(4), note("2 maps")]).toEqual([
    ["text-eyebrow", "uppercase", "text-faint"],
    ["text-fact", "font-medium", "text-faint"],
    ["text-meta", "text-muted"],
    ["text-meta", "font-medium", "text-muted"],
  ])
})

test("a divider inside a card names what follows in the eyebrow voice, with no card break", () => {
  const view = render(
    <SettingsCard>
      <CardDivider name="devbox" />
      <p>a row</p>
    </SettingsCard>,
  )
  const divider = view.getByText("devbox")
  expect([divider.hasAttribute("data-card-divider"), divider.className.includes("text-eyebrow"), view.container.querySelectorAll("[data-settings-card]").length]).toEqual([true, true, 1])
})

test("a group with no note draws its eyebrow alone", () => {
  const view = render(
    <Group level="h3" name="Agents" note={null}>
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
