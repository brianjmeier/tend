import { describe, expect, test } from "bun:test"

import { createLineFramer } from "./wire-lines"

const bytes = (text: string) => new TextEncoder().encode(text)
const refuse = (why: string): never => {
  throw new Error(why)
}

describe("the wire's lines", () => {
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
