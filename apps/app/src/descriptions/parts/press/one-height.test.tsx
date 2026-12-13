import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { KIT } from "../../../../../../packages/kit/src/kit"
import { TendyId } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import { Surface } from "../../description"
import { GARDEN_IN_VIEW } from "../../live"
import { IN_THE_BOX } from "../../../kit-page/box"
import { portsFor, pressPort, UNSCRIPTED } from "../../../../test-support/descriptions/ports"
import { Timed } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const WITH_PRESSES = ["Press", "Banner", "Overlay", "Sheet", "Confirm", "Toast", "File", "FolderField", "KeyField", "Comment", "Need", "Decision", "Hold"] as const

const NOT_PRESSES = '[role="radio"], [role="checkbox"], [role="tab"], [role="menuitem"], [role="option"]'

const pressesOf = (name: string): readonly { readonly part: string; readonly word: string; readonly look: string }[] => {
  const part = KIT.find((one) => one.name === name)!
  const { container } = render(
    <Surface text={part.sample.text} ports={{ ...portsFor({ data: fixture(), now: FIXTURE_NOW, here: TendyId.spelled("t-juniper"), inView: GARDEN_IN_VIEW }, pressPort({ sent: () => {}, answers: UNSCRIPTED }), () => {}), place: IN_THE_BOX }} />,
    { wrapper: Timed },
  )
  const presses = [...container.querySelectorAll("button")].filter((button) => button.querySelector("svg") !== null && !button.matches(NOT_PRESSES))
  const seen = presses.map((button) => ({ part: name, word: button.textContent ?? "", look: button.className }))
  cleanup()
  return seen
}

test("every press in the kit's parts is one height and one weight, the primary one included", () => {
  const presses = WITH_PRESSES.flatMap(pressesOf)
  expect(presses.length).toBeGreaterThan(WITH_PRESSES.length)
  expect(presses.filter((press) => !press.look.includes("min-h-8") || !press.look.includes("font-medium") || !press.look.includes("touch:min-h-11"))).toEqual([])
})

test("a plain OpenUI press uses the same soft surface as a labelled action in the app", () => {
  const [sample] = pressesOf("Press")
  expect(sample!.look.split(" ")).toEqual(expect.arrayContaining(["bg-control", "border-0", "rounded-press"]))
})
