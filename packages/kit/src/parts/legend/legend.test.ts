import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a Legend says what each tone means here", () => {
  expect(said(inStack('Legend([["good", "Ready to land"], ["warn", "Held by a failing check"], ["waits", "Waits on you"]])'))).toEqual([])
})

test("a Legend refuses a tone the kit does not have, a tone said twice, an entry written another way, and no entry", () => {
  expect(said(inStack('Legend([["blue", "Ready"]])'))).toEqual(['In root, Legend "tones": the tone blue is not one of the kit\'s: a tone is plain, good, warn or waits'])
  expect(said(inStack('Legend([["good", "Ready"], ["good", "Landed"]])'))).toEqual(['In root, Legend "tones": the tone good is said twice: say once what each tone means'])
  expect(said(inStack('Legend([["good"]])'))).toEqual(['In root, Legend "tones": an entry is written ["tone", "what it means here"], and this one is ["good"]'])
  expect(said(inStack("Legend([])"))).toEqual(['In root, Legend "tones": a Legend says what at least one tone means'])
})
