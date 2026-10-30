import { expect, test } from "bun:test"

import { rememberedDeclarations } from "./remembered-declarations"

const counting = <Session extends object, Props extends object, Answer>(declare: (session: Session, props: Props) => Answer) => {
  let runs = 0
  return { runs: () => runs, declare: (session: Session, props: Props) => { runs += 1; return declare(session, props) } }
}

test("a declaration that enumerates the session's fields runs again when a field appears", async () => {
  const declarations = rememberedDeclarations()
  const version = {}
  const declaration = counting((session: Record<string, unknown>) => Object.keys(session).length)
  const bare = { id: "s-1", displayName: "One", alive: true }
  expect(await declarations.ask(version, "s-1", bare, () => ({}), declaration.declare)).toBe(3)
  expect(await declarations.ask(version, "s-1", { ...bare }, () => ({}), declaration.declare)).toBe(3)
  expect(await declarations.ask(version, "s-1", { ...bare, subtitle: "Busy" }, () => ({}), declaration.declare)).toBe(4)
  expect(declaration.runs()).toBe(2)
})

test("a declaration that reads a value plain data cannot compare, like the props' signal, runs every time", async () => {
  const declarations = rememberedDeclarations()
  const version = {}
  const abort = new AbortController()
  const declaration = counting((_session: object, props: { signal: AbortSignal }) => props.signal.aborted ? "granted" : "base")
  const props = () => ({ signal: abort.signal })
  expect(await declarations.ask(version, "s-1", { id: "s-1" }, props, declaration.declare)).toBe("base")
  abort.abort()
  expect(await declarations.ask(version, "s-1", { id: "s-1" }, props, declaration.declare)).toBe("granted")
  expect(declaration.runs()).toBe(2)
})

test("a declaration that reads nothing is kept per version, and a new version asks again", async () => {
  const declarations = rememberedDeclarations()
  const declaration = counting(() => ["constant"])
  const first = {}
  await declarations.ask(first, "s-1", { id: "s-1" }, () => ({}), declaration.declare)
  await declarations.ask(first, "s-1", { id: "s-1", subtitle: "x" }, () => ({}), declaration.declare)
  await declarations.ask({}, "s-1", { id: "s-1" }, () => ({}), declaration.declare)
  expect(declaration.runs()).toBe(2)
})
