import "../../../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { KIT } from "../../../../../../packages/kit/src/kit"
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake"
import { Description } from "../../description"
import { LiveData } from "../../live"
import { InBox } from "../overlay/covering"

afterEach(cleanup)

const WITH_PRESSES = ["Press", "Banner", "Overlay", "Sheet", "Confirm", "Toast", "File", "FolderField", "KeyField", "Comment", "Need", "Decision", "Hold"] as const

const NOT_PRESSES = '[role="radio"], [role="checkbox"], [role="tab"], [role="menuitem"], [role="option"]'

const pressesOf = (name: string): readonly { readonly part: string; readonly word: string; readonly look: string }[] => {
  const part = KIT.find((one) => one.name === name)!
  const { container } = render(
    <LiveData live={{ data: fixture(), now: FIXTURE_NOW, act: () => {} }}>
      <InBox value={true}>
        <Description text={part.sample.text} onDo={() => {}} />
      </InBox>
    </LiveData>,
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
