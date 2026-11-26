import { describe, expect, test } from "bun:test"
import { z } from "zod/v4"

import { KIT } from "./kit"
import { part } from "./part"
import { said } from "./said"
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
    expect(KIT.flatMap((part) => said(part.sample.text).map((problem) => `${part.name}'s sample: ${problem}`))).toEqual([])
  })
})

describe("the kit's signatures", () => {
  test("every part's props match its signature record, and KIT_VERSION is the latest version recorded", () => {
    expect(signatureProblems(KIT.map((part) => ({ name: part.name, folder: part.name.toLowerCase(), signed: part.signed, now: Object.keys(part.props.shape) })), KIT_VERSION)).toEqual([])
  })
})

describe("what a part holds", () => {
  test("is read from its children prop, so it is written once", () => {
    expect(Object.fromEntries(KIT.map((one) => [one.name, one.holds]))).toEqual({
      Stack: "any",
      Section: "any",
      Card: "any",
      Title: "none",
      Label: "none",
      Text: "none",
      Press: "none",
      Badge: "none",
      Board: ["Column"],
      Column: "any",
      Overlay: "any",
      Sheet: "any",
      Confirm: "none",
      Menu: ["Press"],
      Combobox: ["Press"],
      Toast: "none",
      Meter: "none",
      Banner: ["Press"],
      Busy: "none",
      Empty: "none",
      Record: "none",
      Reading: "none",
      Tabs: ["Tab"],
      Tab: "any",
      Tip: "none",
      TextField: "none",
      SecretField: "none",
      NumberField: "none",
      Switch: "none",
      Choice: "none",
      Picker: "none",
      ListField: "none",
      FolderField: "none",
      KeyField: "none",
      ReadField: "none",
      File: "none",
      Terminal: "none",
      Sketch: ["Comment"],
      Comment: "none",
      Says: "none",
      Need: "none",
      Plot: ["Tie"],
      Decision: "none",
      Machines: "none",
      Tie: "none",
      Piece: ["Tie", "Hold"],
      Hold: "none",
    })
  })

  test("a children prop not made with holdsAny or holdsOnly is refused when the part is defined", () => {
    const loose = () => part({ name: "Loose", description: "Holds things.", props: z.object({ children: z.array(z.any()) }), sample: { text: "", narrow: false }, signed: [["children", 1]] })
    expect(loose).toThrow("Loose's children prop is made with holdsAny or holdsOnly")
  })
})
