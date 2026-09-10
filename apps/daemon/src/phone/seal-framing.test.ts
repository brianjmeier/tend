/** The plain-frame and control vocabulary `seal.ts`/`frames.ts` share with
 *  `native/tend-shell/src/connection/{seal,line}.rs`, pinned to one table
 *  both languages read (`packages/protocol/src/seal-framing-cases.json`). */
import { describe, expect, test } from "bun:test"

import cases from "../../../../packages/protocol/src/seal-framing-cases.json"
import { parseControl } from "../../../../packages/protocol/src/frames"
import { decodePlain, encodePlainChunk, encodePlainControl } from "./seal"

const bytesOf = (hex: string): Uint8Array => new Uint8Array(hex.match(/../g)?.map((pair) => parseInt(pair, 16)) ?? [])
const hexOf = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")

describe("seal framing vectors", () => {
  test("the table carries every shape", () => {
    expect(cases.plain.map((row) => row.kind)).toEqual(expect.arrayContaining(["control", "chunk", "invalid"]))
    expect(cases.controls.length).toBeGreaterThan(3)
  })

  test.each(cases.plain)("plain: $name", (row) => {
    const decoded = decodePlain(bytesOf(row.bytes))
    if (row.kind === "invalid") { expect(decoded).toBeUndefined(); return }
    if (row.kind === "control") {
      expect(decoded).toEqual({ kind: "control", text: row.text! })
      expect(hexOf(encodePlainControl(row.text!))).toBe(row.bytes)
      return
    }
    expect(decoded?.kind).toBe("chunk")
    expect(decoded?.kind === "chunk" && decoded.id).toBe(row.id!)
    expect(decoded?.kind === "chunk" && hexOf(decoded.data)).toBe(row.data!)
    expect(hexOf(encodePlainChunk(row.id!, bytesOf(row.data!)))).toBe(row.bytes)
  })

  test.each(cases.controls)("control: $name", (row) => {
    const control = parseControl(row.text) as { t?: string; id?: number; status?: number } | undefined
    expect(control?.t ?? null).toBe(row.t)
    expect(typeof control?.id === "number" ? control.id : null).toBe(row.id)
    if (row.status !== undefined) expect(control?.status).toBe(row.status)
  })
})
