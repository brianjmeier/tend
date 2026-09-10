import { describe, expect, test } from "bun:test"

import type { Refuse } from "./decode"
import { createStreamEnvelopeReader, createStreamEnvelopeWriter } from "./stream-envelope"

class Refusal extends Error {}
const refuse: Refuse = (detail) => { throw new Refusal(detail) }

describe("stream envelope", () => {
  test("the writer stamps identity and a gapless sequence; the reader proves them", () => {
    const writer = createStreamEnvelopeWriter({ daemonInstanceId: "d1", streamId: "s1", buildId: "1.0.0" })
    const lines = [writer.hello(), writer.status("ready"), writer.wrap({ type: "snapshot", snapshot: {} })]
    expect(lines.map((line) => line.sequence)).toEqual([0, 1, 2])
    expect(lines[0]).toEqual({ protocolVersion: 1, daemonInstanceId: "d1", streamId: "s1", sequence: 0, type: "hello", buildId: "1.0.0" })
    const reader = createStreamEnvelopeReader(refuse)
    expect(reader.hello(reader.next(lines[0]), "1.0.0")).toEqual({ daemonInstanceId: "d1", buildId: "1.0.0" })
    expect(reader.status(reader.next(lines[1]))).toBe("ready")
    expect(reader.next(lines[2]).type).toBe("snapshot")
    expect(reader.identity).toEqual({ daemonInstanceId: "d1", streamId: "s1" })
  })

  test("a gap, a foreign stream, another build or a stray key refuse", () => {
    const writer = createStreamEnvelopeWriter({ daemonInstanceId: "d1", streamId: "s1", buildId: "1.0.0", artifactGeneration: "b".repeat(64) as never })
    const hello = writer.hello()
    expect(hello.artifactGeneration).toBe("b".repeat(64))
    const reader = createStreamEnvelopeReader(refuse)
    expect(() => reader.hello(reader.next(hello), "2.0.0")).toThrow("another build")
    const again = createStreamEnvelopeReader(refuse)
    again.next(hello)
    expect(() => again.next({ ...writer.status("ready"), sequence: 5 })).toThrow("sequence 5 arrived where 1 was due")
    expect(() => again.next({ ...writer.status("ready"), sequence: 1, streamId: "other" })).toThrow("another stream")
    const third = createStreamEnvelopeReader(refuse)
    expect(() => third.hello(third.next({ ...hello, extra: 1 }))).toThrow("malformed")
  })
})
