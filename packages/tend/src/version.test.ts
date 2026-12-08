import { describe, expect, test } from "bun:test"

import { signatureProblems, type Numbered } from "../../kit/src/signature"
import * as sdk from "./index"
import { GONE, SIGNED } from "./sdk.signature"

const inRecordedOrder = (now: readonly string[]): readonly string[] => [...SIGNED.map(([name]) => name).filter((name) => now.includes(name)), ...now.filter((name) => !SIGNED.some(([signed]) => signed === name))]

const SDK_NUMBERED: Numbered = {
  number: "SDK_INTERFACE",
  file: "packages/tend/src/version.ts",
  item: "export",
  grow: "A toolkit written for an older version of the SDK still imports what it imported: put it back, and add a new export last.",
  record: () => "packages/tend/src/sdk.signature.ts",
}

const problems = (now: readonly string[], version: number) => signatureProblems([{ name: "The SDK", folder: "tend", signed: SIGNED, gone: GONE, now: inRecordedOrder(now) }], version, SDK_NUMBERED)

describe("the SDK's exports, held against the record beside its interface number", () => {
  test("what a toolkit can import from the SDK is what the record holds, and SDK_INTERFACE is the latest version recorded", () => {
    expect(problems(Object.keys(sdk), sdk.SDK_INTERFACE)).toEqual([])
  })

  test("an export added without raising the number fails, saying to record it and raise SDK_INTERFACE", () => {
    const next = sdk.SDK_INTERFACE + 1
    expect(problems([...Object.keys(sdk), "brewTea"], sdk.SDK_INTERFACE)).toEqual([`The SDK grew "brewTea". Add ["brewTea", ${next}] at the end of packages/tend/src/sdk.signature.ts and raise SDK_INTERFACE in packages/tend/src/version.ts to ${next}.`])
  })

  test("an export taken away fails, saying to put it back", () => {
    expect(problems(Object.keys(sdk).filter((name) => name !== "defineToolkit"), sdk.SDK_INTERFACE)).toEqual(['The SDK: "defineToolkit" was removed. A toolkit written for an older version of the SDK still imports what it imported: put it back, and add a new export last.'])
  })

  test("an export recorded as gone that is still exported fails, saying it is still there", () => {
    expect(problems([...Object.keys(sdk), "voiceOf"], sdk.SDK_INTERFACE)).toEqual(['The SDK: "voiceOf" is recorded as gone at 23, but it is still there: take it away, or take it out of the gone record'])
  })

  test("an export recorded as gone at a version above SDK_INTERFACE fails, saying to raise it", () => {
    expect(problems(Object.keys(sdk), 22)).toContain('The SDK: "fill" is recorded as gone at 23, so raise SDK_INTERFACE in packages/tend/src/version.ts to 23.')
  })
})
