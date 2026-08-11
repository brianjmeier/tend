import { describe, expect, test } from "bun:test"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runInNewContext } from "node:vm"

import type { ContextRecord } from "./state-document"
import { openStateWriter, type StateWriter } from "./state-writer"
import { makeTendHandle, toJsonPaint } from "./tend-handle"

const bareContext = (id: string): ContextRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  pendingVersion: null,
  conditions: [],
  sessions: [],
})

const openSeededWriter = async (): Promise<StateWriter> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-handle-"))
  const writer = await openStateWriter({ stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    contexts: [bareContext("pr-babysitters")],
  }))
  return writer
}

describe("tend.draw", () => {
  test("a draw lands in the context's region slot", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await tend.draw({ stacks: [["PR #15"]] })
    expect(writer.current().contexts[0].draw).toEqual({ stacks: [["PR #15"]] })
    await writer.close()
  })

  test("last write wins on the slot", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await tend.draw({ pass: 1 })
    await tend.draw({ pass: 2 })
    expect(writer.current().contexts[0].draw).toEqual({ pass: 2 })
    await writer.close()
  })

  test("drawing null clears the slot", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await tend.draw({ pass: 1 })
    await tend.draw(null)
    expect(writer.current().contexts[0].draw).toBeNull()
    await writer.close()
  })

  test("the document keeps its own copy — the author's object stays the author's", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    const mine = { count: 1 }
    await tend.draw(mine)
    mine.count = 2
    expect(writer.current().contexts[0].draw).toEqual({ count: 1 })
    // And the author's own object was not frozen by the writer.
    expect(Object.isFrozen(mine)).toBe(false)
    await writer.close()
  })

  test("a value JSON cannot carry is refused, naming the path", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await expect(
      tend.draw({ sessions: [{ onClick: () => {} }] }),
    ).rejects.toThrow(/sessions\[0\]\.onClick/)
    await writer.close()
  })

  test("a cycle is refused speakably, not with a stack overflow", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle
    await expect(tend.draw(cycle)).rejects.toThrow(
      "draw cannot be carried as JSON — it contains a cycle.",
    )
    await writer.close()
  })

  test("draw keeps its established JSON.stringify preflight refusal", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    const refusal = "draw cannot be carried as JSON — it contains a cycle."

    await expect(tend.draw({ value: 1n })).rejects.toThrow(refusal)
    await expect(
      tend.draw({
        toJSON() {
          throw new Error("toJSON exploded")
        },
      }),
    ).rejects.toThrow(refusal)
    await writer.close()
  })

  test("drawing to a context that is not on the canvas is a speakable error", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "gone", writer })
    await expect(tend.draw({ any: "thing" })).rejects.toThrow(/gone/)
    await writer.close()
  })

  test("a draw queued before revocation still checks its lease at commit", async () => {
    const writer = await openSeededWriter()
    let revoked = false
    const tend = makeTendHandle({
      contextId: "pr-babysitters",
      writer,
      revoked: () => revoked,
    })

    const drawing = tend.draw({ stale: true })
    revoked = true

    await expect(drawing).rejects.toThrow(/retired activation/)
    expect(writer.current().contexts[0].draw).toBeNull()
    await writer.close()
  })
})

describe("tend.manage", () => {
  test("starts synchronously and tears fulfilled work down exactly once", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    let started = false
    let teardowns = 0

    const managed = tend.manage(() => {
      started = true
      return {
        result: Promise.resolve("finished"),
        teardown: () => {
          teardowns += 1
        },
      }
    })

    expect(started).toBe(true)
    await expect(managed).resolves.toBe("finished")
    expect(teardowns).toBe(1)
    await writer.close()
  })
})

describe("the shared JSON carrying boundary", () => {
  test("boxed primitives serialize like native JSON at every depth", () => {
    const crossRealm = runInNewContext(`({
      number: new Number(7),
      boolean: new Boolean(false),
      string: new String("ab")
    })`) as Record<string, unknown>
    const overridden = new Number(8)
    Object.defineProperty(overridden, "valueOf", {
      value() {
        throw new Error("spoofed valueOf was called")
      },
    })
    const value = {
      rootNumber: new Number(3),
      nested: {
        boolean: new Boolean(false),
        string: new String("xy"),
        crossRealm,
      },
      list: [new Number(4), new Boolean(true), new String("z")],
    }

    expect(toJsonPaint(new Number(9), "the command result")).toBe(9)
    expect(toJsonPaint(new Boolean(false), "the command result")).toBe(false)
    expect(toJsonPaint(new String("root"), "the command result")).toBe(
      "root",
    )
    expect(toJsonPaint(value, "the command result")).toEqual(
      JSON.parse(JSON.stringify(value)),
    )
    expect(
      toJsonPaint({ overridden }, "the command result"),
    ).toEqual({ overridden: 8 })
  })

  test("boxed unsupported primitives keep the explicit refusal boundary", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        toJsonPaint(Object(value), "the command result"),
      ).toThrow(`the command result is ${value}, which JSON cannot carry.`)
    }
    expect(() =>
      toJsonPaint(Object(1n), "the command result"),
    ).toThrow("the command result is a bigint, which JSON cannot carry.")
    expect(() =>
      toJsonPaint({ nested: Object(2n) }, "the command result"),
    ).toThrow(
      "the command result.nested is a bigint, which JSON cannot carry.",
    )
    expect(toJsonPaint(Object(Symbol("kept native")), "the command result"))
      .toEqual(JSON.parse(JSON.stringify(Object(Symbol("kept native")))))
  })

  test("arrays walk native indices without consulting map, iterators, or species", () => {
    let mapReads = 0
    let iteratorReads = 0
    let speciesReads = 0
    class HostileArray extends Array<unknown> {
      static get [Symbol.species](): ArrayConstructor {
        speciesReads += 1
        throw new Error("species was read")
      }
    }
    const value = new HostileArray(2)
    value[0] = 1
    value[1] = 2
    Object.defineProperty(value, "map", {
      get() {
        mapReads += 1
        throw new Error("map was read")
      },
    })
    Object.defineProperty(value, Symbol.iterator, {
      get() {
        iteratorReads += 1
        throw new Error("iterator was read")
      },
    })
    const expected = JSON.parse(JSON.stringify(value))

    expect(toJsonPaint(value, "the command result")).toEqual(expected)
    expect({ mapReads, iteratorReads, speciesReads }).toEqual({
      mapReads: 0,
      iteratorReads: 0,
      speciesReads: 0,
    })

    let lengthReads = 0
    const changingLength = new Proxy([1, 2], {
      get(target, property, receiver) {
        if (property === "length") {
          lengthReads += 1
          return lengthReads === 1 ? 2 : 0
        }
        return Reflect.get(target, property, receiver)
      },
    })
    expect(toJsonPaint(changingLength, "the command result")).toEqual([1, 2])
    expect(lengthReads).toBe(1)
  })

  test("array proxies do not gain a non-JSON has trap for present values", () => {
    let hasReads = 0
    const value = new Proxy([1, 2], {
      has() {
        hasReads += 1
        throw new Error("array presence was inspected before its value")
      },
    })

    expect(JSON.parse(JSON.stringify(value))).toEqual([1, 2])
    expect(toJsonPaint(value, "the command result")).toEqual([1, 2])
    expect(hasReads).toBe(0)
  })

  test("arrays preserve inherited indices, sparse holes, and explicit refusals", () => {
    const prototype = Object.create(Array.prototype) as unknown[]
    Object.defineProperty(prototype, "0", {
      configurable: true,
      value: "inherited",
    })
    const sparse = new Array(3)
    Object.setPrototypeOf(sparse, prototype)
    sparse[1] = "own"

    const normalized = toJsonPaint(sparse, "the command result") as unknown[]
    expect(JSON.stringify(normalized)).toBe(JSON.stringify(sparse))
    expect(normalized[0]).toBe("inherited")
    expect(Object.hasOwn(normalized, 0)).toBe(true)
    expect(Object.hasOwn(normalized, 2)).toBe(false)
    expect(() =>
      toJsonPaint([undefined], "the command result"),
    ).toThrow(
      "the command result[0] is a undefined, which JSON cannot carry.",
    )
  })

  test("a cyclic command result gets the same speakable refusal as draw", () => {
    const cycle: Record<string, unknown> = {}
    cycle.self = cycle

    expect(() => toJsonPaint(cycle, "the command result")).toThrow(
      "the command result cannot be carried as JSON — it contains a cycle.",
    )
  })

  test("non-cycle command refusals keep their path and toJSON error", () => {
    expect(() =>
      toJsonPaint({ value: 1n }, "the command result"),
    ).toThrow(
      "the command result.value is a bigint, which JSON cannot carry.",
    )
    expect(() =>
      toJsonPaint({ nested: { run: () => {} } }, "the command result"),
    ).toThrow(
      "the command result.nested.run is a function, which JSON cannot carry.",
    )
    expect(() =>
      toJsonPaint(
        {
          toJSON() {
            throw new Error("toJSON exploded")
          },
        },
        "the command result",
      ),
    ).toThrow("toJSON exploded")
  })

  test("toJSON may return its receiver, while ordinary replacements stay faithful", () => {
    const selfReturning = {
      value: 1,
      toJSON() {
        return this
      },
    }

    expect(toJsonPaint(selfReturning, "the command result")).toEqual({
      value: 1,
    })
    expect(
      toJsonPaint(new Date("2026-08-04T12:00:00.000Z"), "the command result"),
    ).toBe("2026-08-04T12:00:00.000Z")
    expect(
      toJsonPaint(
        {
          ignored: true,
          toJSON() {
            return { carried: "yes" }
          },
        },
        "the command result",
      ),
    ).toEqual({ carried: "yes" })
    let replacementHookCalled = false
    const replacement = {
      value: 1,
      toJSON() {
        replacementHookCalled = true
        return { wrong: true }
      },
    }
    expect(
      toJsonPaint(
        {
          toJSON() {
            return replacement
          },
        },
        "the command result",
      ),
    ).toEqual({ value: 1 })
    expect(replacementHookCalled).toBe(false)

    const boxedWithHook = new Number(5) as Number & {
      toJSON(): { fromHook: boolean }
    }
    boxedWithHook.toJSON = () => ({ fromHook: true })
    expect(toJsonPaint(boxedWithHook, "the command result")).toEqual({
      fromHook: true,
    })

    const boxedReplacement = new Number(6) as Number & {
      toJSON(): never
    }
    boxedReplacement.toJSON = () => {
      throw new Error("replacement hook was called")
    }
    expect(
      toJsonPaint(
        {
          toJSON() {
            return boxedReplacement
          },
        },
        "the command result",
      ),
    ).toBe(6)
  })

  test("toJSON receives JSON's root, property, and array-index keys exactly once", () => {
    const makeResult = (calls: string[][]) => ({
      toJSON(rootKey: string) {
        calls.push(["root", rootKey])
        return {
          rootKey,
          nested: {
            toJSON(propertyKey: string) {
              calls.push(["nested", propertyKey])
              return { key: propertyKey }
            },
          },
          list: [
            {
              toJSON(indexKey: string) {
                calls.push(["array", indexKey])
                return { key: indexKey }
              },
            },
          ],
          calls,
          toJSON(replacementKey: string) {
            calls.push(["replacement", replacementKey])
            return { wrong: replacementKey }
          },
        }
      },
    })
    const expected = {
      rootKey: "",
      nested: { key: "nested" },
      list: [{ key: "0" }],
      calls: [
        ["root", ""],
        ["nested", "nested"],
        ["array", "0"],
      ],
    }
    const nativeCalls: string[][] = []
    const native = JSON.parse(JSON.stringify(makeResult(nativeCalls)))
    const normalizedCalls: string[][] = []

    expect(native).toEqual(expected)
    expect(
      toJsonPaint(makeResult(normalizedCalls), "the command result"),
    ).toEqual(expected)
    expect(normalizedCalls).toEqual(expected.calls)
  })

  test("property reads follow JSON's sequential hook order", () => {
    const result = () => {
      let phase = 0
      return {
        first: {
          toJSON() {
            phase = 1
            return "first"
          },
        },
        get second() {
          return phase
        },
      }
    }

    expect(toJsonPaint(result(), "the command result")).toEqual(
      JSON.parse(JSON.stringify(result())),
    )
  })

  test("a replacement root does not even read a suppressed toJSON hook", () => {
    let replacementHookReads = 0
    const replacement = { value: 1 }
    Object.defineProperty(replacement, "toJSON", {
      get() {
        replacementHookReads += 1
        throw new Error("the replacement hook was read")
      },
    })

    expect(
      toJsonPaint(
        {
          toJSON() {
            return replacement
          },
        },
        "the command result",
      ),
    ).toEqual({ value: 1 })
    expect(replacementHookReads).toBe(0)
  })

  test("a shared hook-bearing value is visited once per property, not mistaken for a cycle", () => {
    const keys: string[] = []
    const shared = {
      toJSON(key: string) {
        keys.push(key)
        return { key }
      },
    }

    expect(
      toJsonPaint({ first: shared, second: shared }, "the command result"),
    ).toEqual({
      first: { key: "first" },
      second: { key: "second" },
    })
    expect(keys).toEqual(["first", "second"])
  })
})

describe("session verbs before sessions land", () => {
  test("each answers honestly that it is not built", async () => {
    const writer = await openSeededWriter()
    const tend = makeTendHandle({ contextId: "pr-babysitters", writer })
    await expect(
      tend.sessions.spawn({ displayName: "PR #15", launch: { executable: "sh" } }),
    ).rejects.toThrow(/not built/)
    await expect(tend.sessions.kill("s")).rejects.toThrow(/not built/)
    await expect(tend.sessions.revive("s")).rejects.toThrow(/not built/)
    await expect(tend.sessions.move("s", "c")).rejects.toThrow(/not built/)
    await expect(tend.sessions.draw("s", {})).rejects.toThrow(/not built/)
    await writer.close()
  })
})
