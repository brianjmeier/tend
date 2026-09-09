import { describe, expect, test } from "bun:test"

import { createLineFramer, WIRE_LINE_BOUND } from "./wire-lines"

const bytes = (text: string) => new TextEncoder().encode(text)
const refuse = (why: string): never => {
  throw new Error(why)
}

describe("the wire's lines", () => {
  test("a conversation snapshot larger than the former 4 MiB limit arrives whole", () => {
    const framer = createLineFramer({ refuse })
    const record = JSON.stringify({ messages: [{ text: "x".repeat(6 * 1024 * 1024) }] })
    const encoded = bytes(`${record}\n`)
    const split = 4 * 1024 * 1024 + 1
    expect(framer.push(encoded.subarray(0, split))).toEqual([])
    const lines = framer.push(encoded.subarray(split))
    expect(lines.length).toBe(1)
    expect(lines[0] === record).toBe(true)
    framer.finish()
  })

  test("the temporary default accepts exactly 64 MiB and still rejects larger lines", () => {
    expect(WIRE_LINE_BOUND).toBe(64 * 1024 * 1024)
    // Reuse one input chunk rather than allocating another full-size fixture.
    const chunk = new Uint8Array(4 * 1024 * 1024).fill(0x78)
    for (const terminated of [false, true]) {
      const framer = createLineFramer({ refuse })
      for (let size = 0; size < WIRE_LINE_BOUND; size += chunk.byteLength) {
        expect(framer.push(chunk)).toEqual([])
      }
      if (terminated) {
        const lines = framer.push(bytes("\n"))
        expect(lines.length).toBe(1)
        expect(lines[0]?.length).toBe(WIRE_LINE_BOUND)
        framer.finish()
      } else {
        expect(() => framer.push(bytes("x"))).toThrow("outgrew")
      }
    }
  })

  test("lines arrive whole whatever the chunking, and the end is clean", () => {
    const framer = createLineFramer({ refuse })
    expect(framer.push(bytes('{"a":1}\n{"b'))).toEqual(['{"a":1}'])
    expect(framer.push(bytes('":2}\n'))).toEqual(['{"b":2}'])
    expect(framer.push(bytes(""))).toEqual([])
    framer.finish()
  })

  test("a multibyte character split across chunks stays one character", () => {
    const framer = createLineFramer({ refuse })
    const encoded = bytes("é\n")
    expect(framer.push(encoded.slice(0, 1))).toEqual([])
    expect(framer.push(encoded.slice(1))).toEqual(["é"])
  })

  test("a stream that ends mid-line, or a line past the bound, refuses", () => {
    const unfinished = createLineFramer({ refuse })
    unfinished.push(bytes('{"a":1}'))
    expect(() => unfinished.finish()).toThrow("ended without a newline")
    const bounded = createLineFramer({ refuse, bound: 8 })
    expect(() => bounded.push(bytes("123456789"))).toThrow("outgrew")
  })

  test("the line bound counts UTF-8 bytes rather than JavaScript characters", () => {
    const bounded = createLineFramer({ refuse, bound: 8 })
    expect(() => bounded.push(bytes("€€€\n"))).toThrow("outgrew")
  })

  test("bytes that are not UTF-8 are the decoder's failure, not a line", () => {
    const framer = createLineFramer({ refuse })
    expect(() => framer.push(new Uint8Array([0xff, 0xfe, 0x0a]))).toThrow(TypeError)
  })
})
