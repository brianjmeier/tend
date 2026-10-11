import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"

const recipe = await readFile(resolve(import.meta.dir, "../../examples/stations/brian/lib/rules-engine/README.md"), "utf8")

test("the authoring recipe identifies the closure refusal as a shape rule", () => {
  expect(recipe).toContain("The closure-level if/switch refusal is a shape rule; helpers may branch by design.")
})

test("the authoring recipe describes deeply immutable module bindings", () => {
  expect(recipe).toContain("deeply immutable")
  expect(recipe).toContain("must be one expression over its subject")
  expect(recipe).toContain("must not read mutable module-level binding")
})
