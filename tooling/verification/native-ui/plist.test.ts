import { expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { decodePlist, encodePlist } from "./plist"

test("property lists preserve nested Xcode values, Unicode, escaped strings, binary data and dates", () => {
  const value = { text: "<&>\"' ✓", count: 42, fraction: 0.5, yes: true, no: false,
    array: ["one", {}, []], data: Buffer.from([0, 1, 255]), date: new Date("2026-09-09T12:00:00Z") }
  expect(decodePlist(encodePlist(value))).toEqual(value)
  expect(decodePlist('<?xml version="1.0"?><plist version="1.0"><dict/></plist>')).toEqual({})
  expect(decodePlist('<plist version="1.0"><string>&#x2713;&#32;ok</string></plist>')).toBe("✓ ok")
})

test("malformed and ambiguous property lists refuse", () => {
  for (const xml of ['<plist><dict><key>a</key></dict></plist>', '<plist><dict><key>a</key><true/><key>a</key><false/></dict></plist>',
    '<plist><string>&secret;</string></plist>', '<plist><integer>wat</integer></plist>', '<plist><dict/></plist>extra',
    '<plist><array></dict></plist>']) expect(() => decodePlist(xml)).toThrow()
})

test.skipIf(process.platform !== "darwin")("Apple plutil accepts the emitted XML and binary plists decode", () => {
  const value = { CFBundleIdentifier: "dev.tend.qa.fixture", CFBundleSupportedPlatforms: ["iPhoneSimulator"], flag: false }
  const binary = execFileSync("/usr/bin/plutil", ["-convert", "binary1", "-o", "-", "--", "-"], { input: encodePlist(value) })
  expect(decodePlist(binary)).toEqual(value)
})
