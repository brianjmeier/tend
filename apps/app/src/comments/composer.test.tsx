import "../../test-support/dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { fakeClient } from "../../../../packages/client/src/fake"
import { PageId, TendyId } from "../../../../packages/protocol/src/index"
import { FIXTURE_NOW } from "../../../../packages/view/src/fake"
import { seqIds } from "../../../../packages/world/src/fake"
import { CommentsGiven } from "../../test-support/comments"
import { FOCUS_RING } from "../kit/primitives"
import { Composer } from "./composer"

afterEach(() => {
  cleanup()
  delete document.documentElement.dataset.phone
})

const ringOf = (phone: boolean): readonly string[] => {
  if (phone) document.documentElement.dataset.phone = ""
  const view = render(
    <CommentsGiven call={fakeClient({ live: [], reachable: true, script: {}, stream: [] }).call} ids={seqIds()} threads={[]} waiting={[]} named={[]} now={FIXTURE_NOW}>
      <Composer heading="On the page as a whole" spot="page" editing={null} unsent={{ key: "page", tendy: TendyId.spelled("t-reed"), about: { kind: "page", page: PageId.spelled("notes"), on: { kind: "page" } }, number: null }} onCommit={() => {}} onClose={() => {}} />
    </CommentsGiven>,
  )
  const field = view.getByRole("textbox", { name: "Comment" })
  const ring = FOCUS_RING.split(" ").filter((one) => field.classList.contains(one))
  cleanup()
  return ring
}

test("the comment field draws the app's one focus ring, on a wide screen and on a phone alike", () => {
  expect([ringOf(false), ringOf(true)]).toEqual([FOCUS_RING.split(" "), FOCUS_RING.split(" ")])
})
