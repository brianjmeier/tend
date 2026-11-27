import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { KIT } from "../../../../../../packages/kit/src/kit"
import { TendyId } from "../../../../../../packages/protocol/src/index"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import { Description } from "../../description"
import { GARDEN_IN_VIEW, LiveData } from "../../live"
import { IN_THE_BOX } from "../../../kit-page/box"
import { OverlaysIn } from "../../place"
import { Timed } from "../../../../test-support/descriptions/seen"

afterEach(cleanup)

const WITH_PRESSES = ["Press", "Banner", "Overlay", "Sheet", "Confirm", "Toast", "File", "FolderField", "KeyField", "Comment", "Need", "Decision", "Hold"] as const

const NOT_PRESSES = '[role="radio"], [role="checkbox"], [role="tab"], [role="menuitem"], [role="option"]'

const pressesOf = (name: string): readonly { readonly part: string; readonly word: string; readonly look: string }[] => {
  const part = KIT.find((one) => one.name === name)!
  const { container } = render(
    <LiveData live={{ data: fixture(), now: FIXTURE_NOW, here: TendyId.spelled("t-juniper"), inView: GARDEN_IN_VIEW, act: () => {} }}>
      <OverlaysIn place={IN_THE_BOX}>
        <Description text={part.sample.text} onDo={() => {}} />
      </OverlaysIn>
    </LiveData>,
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
  expect(presses.filter((press) => !press.look.includes("h-7.5") || !press.look.includes("font-semibold"))).toEqual([])
})
