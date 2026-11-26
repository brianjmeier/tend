import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a SecretField says only whether a secret is kept, never the secret", () => {
  expect(said(inStack('SecretField("Key for Codex", true, @Do("codex-key"))'))).toEqual([])
  expect(said(inStack('SecretField("Key for Codex", "not-a-real-key", @Do("codex-key"))'))).toEqual([expect.stringMatching(/^In root, SecretField /)])
})
