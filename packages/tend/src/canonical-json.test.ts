import { expect, test } from "bun:test"

import { canonicalJson } from "./canonical-json"

test("the same answer input has one comparison value across object key orders", () => {
  expect(canonicalJson({ workerId: "w", answer: { kind: "choice", value: "keep" } })).toBe(canonicalJson({ answer: { value: "keep", kind: "choice" }, workerId: "w" }))
  expect(canonicalJson({ answer: ["keep", "replace"] })).not.toBe(canonicalJson({ answer: ["replace", "keep"] }))
})
