import { expect, test } from "bun:test"
import { Effect, Either } from "effect"
import {
  decodeContextDefinition,
  describeContextDefinitionFailure,
} from "./context"

const failureFor = async (input: unknown): Promise<string> => {
  const result = await Effect.runPromise(
    Effect.either(
      decodeContextDefinition(input, { onExcessProperty: "error" }),
    ),
  )
  if (Either.isRight(result)) throw new Error("expected the definition to be refused")
  return describeContextDefinitionFailure(result.left)
}

/* The raw `ParseError` for `{ id: 1, title: "X", bogus: 2 }` is 806 characters:
   the whole shape of `ContextDefinitionSchema`, every optional, the nested
   `sessionExecution` union — and the one fact an author needs on the last two
   lines. It was being discarded entirely for "context definition is invalid",
   which is why passing it through raw is not the fix either: that trades a
   message with no facts for a message whose fact cannot be found. */
test("a refused definition names the property and the reason, not the schema", async () => {
  const message = await failureFor({ id: 1, title: "X", bogus: 2 })

  expect(message).toContain("bogus")
  expect(message).toContain("unexpected")
  // The finding, not the shape it was buried in.
  expect(message).not.toContain("ReadonlyArray<ContextCommand>")
  expect(message).not.toContain("sessionExecution?")
  expect(message.length).toBeLessThan(200)
})

test("a missing property is reported by name", async () => {
  const message = await failureFor({ title: "Workers" })

  expect(message).toContain("id")
  expect(message).toContain("missing")
  expect(message.length).toBeLessThan(120)
})

test("a nested failure carries the path an author can navigate to", async () => {
  const message = await failureFor({
    id: "workers",
    title: "Workers",
    commands: [{ id: "a b", description: "Do a thing." }],
  })

  // `commands[0]`, not "commands" and not a bare index.
  expect(message).toContain("commands[0]")
  /* And not the second issue Effect emits for the same mistake: an optional
     field's union has an `undefined` arm, so every failure inside one is
     reported twice — once for the real shape and once as "Expected undefined,
     actual […]", which is an artifact of `Schema.optional` rather than anything
     the author did. */
  expect(message).not.toContain("Expected undefined")
})

test("a default export that is not a definition at all says so in a sentence", async () => {
  const message = await failureFor("not an object")

  // The root-level issue's own message *is* the 806-character dump, so it is
  // the one case the formatter must not quote.
  expect(message).not.toContain("readonly id:")
  expect(message.length).toBeLessThan(120)
  expect(message.toLowerCase()).toContain("context definition")
})

test("many mistakes stay readable, and the count is never a surprise", async () => {
  const message = await failureFor({
    id: 1,
    title: 2,
    commands: "no",
    onSessionCreate: "no",
    onSessionCleanup: "no",
    onSessionArrive: "no",
    setup: "no",
    sessionExecution: "no",
  })

  // Bounded, and honest about being bounded: a truncated list that does not say
  // it was truncated reads as a complete one.
  expect(message.length).toBeLessThan(600)
  expect(message.split("; ").length).toBeLessThanOrEqual(7)
  if (message.includes("more")) expect(message).toMatch(/\d+ more/)
})
