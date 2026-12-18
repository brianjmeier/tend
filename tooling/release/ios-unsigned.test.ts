import { expect, test } from "bun:test"
import { checkDeviceInfo, checkExportCompliance, checkPrivacyManifest, requestOf } from "./ios-unsigned"

const request = requestOf("0.1.78", "1078", "0.1.78")
const device = { CFBundleIdentifier: "dev.tend.window", CFBundleShortVersionString: "0.1.78", CFBundleVersion: "1078", CFBundleSupportedPlatforms: ["iPhoneOS"], UIDeviceFamily: [1, 2], CFBundleExecutable: "Tend" }

test("the unsigned device build requires pinned source and a positive decimal build number", () => {
  for (const number of ["", "0", "1.0", "012", "../1", "2100000001"]) expect(() => requestOf("0.1.78", number, "0.1.78")).toThrow()
  expect(() => requestOf("0.1.78", "1078", "0.1.77")).toThrow()
})

test("a simulator, wrong app, altered marketing or build version, missing iPad, or an invalid executable cannot ship", () => {
  expect(checkDeviceInfo(device, "dev.tend.window", request)).toBe("Tend")
  for (const patch of [{ CFBundleSupportedPlatforms: ["iPhoneSimulator"] }, { CFBundleVersion: "1077" }, { CFBundleShortVersionString: "0.1.77" }, { CFBundleIdentifier: "dev.other" }, { UIDeviceFamily: [1] }, { CFBundleExecutable: "../other" }]) {
    expect(() => checkDeviceInfo({ ...device, ...patch }, "dev.tend.window", request)).toThrow()
  }
})

test("the app declares encryption beyond what iOS provides, since it seals with ML-KEM-768 and X25519 itself", () => {
  expect(() => checkExportCompliance({ ITSAppUsesNonExemptEncryption: true })).not.toThrow()
  for (const info of [{}, { ITSAppUsesNonExemptEncryption: false }, { ITSAppUsesNonExemptEncryption: "YES" }]) expect(() => checkExportCompliance(info)).toThrow()
})

test("every bundle carries a privacy manifest that tracks nothing and gives the reason for reading file dates", () => {
  const fileDates = { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp", NSPrivacyAccessedAPITypeReasons: ["C617.1"] }
  expect(() => checkPrivacyManifest({ NSPrivacyTracking: false, NSPrivacyAccessedAPITypes: [fileDates] })).not.toThrow()
  for (const manifest of [{}, { NSPrivacyTracking: true, NSPrivacyAccessedAPITypes: [fileDates] }, { NSPrivacyTracking: false }, { NSPrivacyTracking: false, NSPrivacyAccessedAPITypes: [{ ...fileDates, NSPrivacyAccessedAPITypeReasons: ["DDA9.1"] }] }]) expect(() => checkPrivacyManifest(manifest)).toThrow()
})
