import { expect, test } from "bun:test"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Either } from "effect"
import {
  decodeContextDefinition,
  defineContext,
  describeContextDefinitionFailure,
  makeContextEnvironment,
  type ContextDefinition,
  type ContextDefinitionFactory,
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

/* The name rule, executed rather than described. Both prior attempts at a
   richer rule were wrong when actually run — one rejected every hyphenated
   context id, the corrected one still admitted ".." as a segment — so the two
   matrices below are the rule, run against every real name in the repo plus
   the shapes that broke the earlier drafts. */
test("every name a real context would ask for resolves directly under the state root", () => {
  const environment = makeContextEnvironment("/stub/state")

  for (const name of [
    "pr-medics",
    "pr-babysitters",
    "board-agent",
    "context-builder",
    "workers",
    "manifest.json",
    // Percent-encoding is not decoding: this is a weird but clean component.
    "..%2F..",
  ]) {
    expect(environment.stateDirectory(name)).toBe(`/stub/state/${name}`)
  }
})

test("a name that is not a single clean path component throws, naming the offender", () => {
  const environment = makeContextEnvironment("/stub/state")
  const refusal = (name: string): string => {
    try {
      environment.stateDirectory(name)
    } catch (error) {
      if (error instanceof Error) return error.message
      throw new Error("a bad name must throw a plain Error")
    }
    throw new Error(`expected ${JSON.stringify(name)} to be refused`)
  }

  for (const name of [
    "",
    ".",
    "..",
    "a/b",
    "a\\b",
    " lead",
    `nul${String.fromCharCode(0)}byte`,
    "n".repeat(129),
  ]) {
    // The sentence carries the offending value itself, JSON-escaped, so an
    // author sees *which* call was wrong and not just that one was.
    expect(refusal(name)).toContain(JSON.stringify(name))
  }
})

test("stateDirectory is path arithmetic: it reads nothing and creates nothing", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-state-environment-"))
  try {
    const environment = makeContextEnvironment(join(root, "state"))

    expect(environment.stateDirectory("workers")).toBe(
      join(root, "state", "workers"),
    )
    // Neither the state root nor the named directory came into being.
    expect(await readdir(root)).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("defineContext hands back the static form and the factory form unchanged", () => {
  const definition: ContextDefinition = { id: "workers", title: "Workers" }
  const factory: ContextDefinitionFactory = () => definition

  expect(defineContext(definition)).toBe(definition)
  expect(defineContext(factory)).toBe(factory)
})
