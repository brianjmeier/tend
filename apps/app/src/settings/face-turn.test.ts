import { expect, test } from "bun:test"

import { faceTurnOn, type CrossFader } from "./face-turn"

type Seen = { readonly page: CrossFader; readonly said: string[]; readonly fade: () => void }

const crossFading = (): Seen => {
  const said: string[] = []
  let pending: () => void = () => {}
  return {
    said,
    page: {
      startViewTransition: (update) => {
        said.push("fade starts")
        pending = update
      },
    },
    fade: () => pending(),
  }
}

const settledBy = (said: string[]) => (change: () => void): void => {
  said.push("settled")
  change()
}

test("a turn of face cross-fades the window: the change runs inside the fade, settled at once", () => {
  const seen = crossFading()
  faceTurnOn(seen.page, () => false, settledBy(seen.said))(() => seen.said.push("painted"))
  const before = [...seen.said]
  seen.fade()
  expect([before, seen.said]).toEqual([["fade starts"], ["fade starts", "settled", "painted"]])
})

test("with reduced motion asked for, the face changes at once and nothing fades", () => {
  const seen = crossFading()
  faceTurnOn(seen.page, () => true, settledBy(seen.said))(() => seen.said.push("painted"))
  expect(seen.said).toEqual(["painted"])
})

test("where the window cannot cross-fade, the face changes at once", () => {
  const said: string[] = []
  faceTurnOn({ startViewTransition: undefined }, () => false, settledBy(said))(() => said.push("painted"))
  expect(said).toEqual(["painted"])
})
