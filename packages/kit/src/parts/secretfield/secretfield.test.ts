import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("a SecretField says only whether a secret is kept, never the secret", () => {
  expect(problemsIn('root = SecretField("Key for Codex", true, @Do("codex-key"))')).toEqual([])
  expect(problemsIn('root = SecretField("Key for Codex", "not-a-real-key", @Do("codex-key"))').map((problem) => problem.part)).toEqual(["SecretField"])
})
