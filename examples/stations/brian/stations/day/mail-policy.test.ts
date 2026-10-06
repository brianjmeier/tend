import { expect, test } from "bun:test"

import { ASSISTANT_REF_KIND } from "./assistant"
import { DOUBLE_REF_KIND } from "./doubles/dispatch"
import { REVIEW_REF_KIND } from "./doubles/review-run"
import { dayMailPolicy } from "./mail-policy"
import { DAY_REVIEW_REF_KIND } from "./review-scopes"

test.each([ASSISTANT_REF_KIND, DOUBLE_REF_KIND, REVIEW_REF_KIND])("the existing Day role %s keeps granted-only mail", kind => {
  expect(dayMailPolicy({ refs: [{ kind, id: "opaque-subject" }] })).toBe("granted")
})

test("a title, unrelated ref, or missing ref does not receive the Day role mail policy", () => {
  expect(dayMailPolicy({ refs: [{ kind: "worker", id: "subject" }] })).toBe("base")
  expect(dayMailPolicy({ refs: [] })).toBe("base")
  expect(dayMailPolicy({})).toBe("base")
})

test("foreground subject reviews retain their existing base mail reach", () => {
  expect(dayMailPolicy({ refs: [{ kind: DAY_REVIEW_REF_KIND, id: "planning" }] })).toBe("base")
})
