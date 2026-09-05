import "../../test-support/test-dom"

import { describe, expect, test } from "bun:test"

import { createTauriBoardStorePort, type BoardStoreInvoke } from "../../../../apps/desktop/src/adapters/board-store"

/** A shell whose file holds `held`, recording every write it is offered. */
const shell = (held: string | null, options: { refuse?: boolean } = {}) => {
  const writes: string[] = []
  const invoke = ((command: string, args?: { document: string }) => {
    if (command === "native_preferences_read") return Promise.resolve(held)
    if (options.refuse === true) return Promise.reject(new Error("read only"))
    writes.push(args?.document ?? "")
    return Promise.resolve()
  }) as BoardStoreInvoke
  return { invoke, writes }
}

describe("the board document on disk", () => {
  test("the file's document is the one read, and the browser's is not consulted", async () => {
    const { invoke, writes } = shell('{"collapsed":["a"],"orders":{}}')
    const port = await createTauriBoardStorePort(invoke, () => '{"collapsed":["legacy"]}')
    expect(port.read()).toBe('{"collapsed":["a"],"orders":{}}')
    await Promise.resolve()
    expect(writes).toEqual([])
  })

  test("an empty file takes the browser's document once, and writes it down", async () => {
    const { invoke, writes } = shell(null)
    const port = await createTauriBoardStorePort(invoke, () => '{"collapsed":["legacy"]}')
    expect(port.read()).toBe('{"collapsed":["legacy"]}')
    await Promise.resolve()
    await Promise.resolve()
    expect(writes).toEqual(['{"collapsed":["legacy"]}'])
  })

  test("nothing anywhere reads as nothing", async () => {
    const { invoke, writes } = shell(null)
    const port = await createTauriBoardStorePort(invoke, () => null)
    expect(port.read()).toBeNull()
    expect(writes).toEqual([])
  })

  test("a shell that cannot answer the read is an empty file", async () => {
    const invoke = (() => Promise.reject(new Error("no shell"))) as unknown as BoardStoreInvoke
    const port = await createTauriBoardStorePort(invoke, () => null)
    expect(port.read()).toBeNull()
  })

  test("writes land in the order they were made, and stand in memory at once", async () => {
    const { invoke, writes } = shell('{"a":0}')
    const port = await createTauriBoardStorePort(invoke)
    port.write('{"a":1}')
    port.write('{"a":2}')
    expect(port.read()).toBe('{"a":2}')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(writes).toEqual(['{"a":1}', '{"a":2}'])
  })

  test("a refused write is forgotten by the file, never by this run", async () => {
    const { invoke } = shell('{"a":0}', { refuse: true })
    const port = await createTauriBoardStorePort(invoke)
    port.write('{"a":1}')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(port.read()).toBe('{"a":1}')
    port.write('{"a":2}')
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(port.read()).toBe('{"a":2}')
  })
})
