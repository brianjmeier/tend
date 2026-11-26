import { describe, expect, test } from "bun:test"

import { problemsIn } from "./check"
import { KIT } from "./kit"
import { signatureProblems } from "./signature"
import { KIT_VERSION } from "./version"

describe("the part list", () => {
  test("each part has its own name and a line saying what it is", () => {
    const names = KIT.map((part) => part.name)
    expect(new Set(names).size).toBe(names.length)
    expect(KIT.filter((part) => part.description.length === 0).map((part) => part.name)).toEqual([])
  })

  test("a part that holds only some parts names parts the kit has", () => {
    const names = new Set(KIT.map((part) => part.name))
    const held = KIT.flatMap((part) => (Array.isArray(part.holds) ? part.holds : []))
    expect(held.filter((name) => !names.has(name))).toEqual([])
  })

  test("each part's sample is a description of that part with no problems", () => {
    expect(KIT.filter((part) => !part.sample.text.includes(`${part.name}(`)).map((part) => part.name)).toEqual([])
    expect(KIT.flatMap((part) => problemsIn(part.sample.text).map((problem) => `${part.name}'s sample: ${problem.part} ${problem.message}`))).toEqual([])
  })
})

describe("the kit's signatures", () => {
  test("every part's props match its signature record, and KIT_VERSION is the latest version recorded", () => {
    expect(signatureProblems(KIT.map((part) => ({ name: part.name, folder: part.name.toLowerCase(), signed: part.signed, now: Object.keys(part.props.shape) })), KIT_VERSION)).toEqual([])
  })
})
