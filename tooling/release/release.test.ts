import { expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expectedAssets, releaseVersion, requiresMobileValidation, validateMobileVersions, verifyAssets } from "./release"
import { verifyIosProfile } from "./mobile-signing"

test("release tags must name the committed app identity", () => {
  expect(releaseVersion("v0.0.1-alpha.13", "0.0.1-alpha.13")).toBe("0.0.1-alpha.13")
  expect(releaseVersion("1.2.3", "1.2.3")).toBe("1.2.3")
  for (const tag of ["nightly", "../1.2.3", "v1.2.4", "--help", "v01.2.3", "1.2.3-alpha.01"]) {
    expect(() => releaseVersion(tag, "1.2.3")).toThrow()
  }
})

test("desktop identity is independent of mobile counters, while mobile builds still reject them", () => {
  for (const command of ["check", "prepare", "publish"]) {
    expect(requiresMobileValidation(command, "macos-arm64")).toBe(false)
  }
  expect(requiresMobileValidation("build", "linux-arm64")).toBe(false)
  expect(requiresMobileValidation("build", "android")).toBe(true)
  expect(requiresMobileValidation("build", "ios")).toBe(true)
  expect(releaseVersion("v1.2.3", "1.2.3")).toBe("1.2.3")
  expect(() => validateMobileVersions(
    "1.2.3",
    { version: "1.2.2", bundle: { android: { versionCode: 4 } } },
    { version: "broken", bundle: { iOS: { bundleVersion: "wrong" } } },
  )).toThrow("Mobile numeric versions")
  expect(() => validateMobileVersions(
    "1.2.3-alpha.1",
    { version: "1.2.3", bundle: { android: { versionCode: 1097 } } },
    { version: "1.2.3", bundle: { iOS: { bundleVersion: "1097" } } },
  )).not.toThrow()
})

test("TestFlight requires an App Store profile, never development or device-limited signing", () => {
  const profile = { devices: [], allDevices: false, betaReports: true, development: false, teams: ["TEAM"], expiration: "2030-01-01T00:00:00Z" }
  const now = Date.parse("2026-01-01T00:00:00Z")
  expect(() => verifyIosProfile(profile, "TEAM", now)).not.toThrow()
  expect(() => verifyIosProfile({ ...profile, devices: ["udid"] }, "TEAM", now)).toThrow("App Store Connect")
  expect(() => verifyIosProfile({ ...profile, allDevices: true }, "TEAM", now)).toThrow("App Store Connect")
  expect(() => verifyIosProfile({ ...profile, betaReports: false }, "TEAM", now)).toThrow("App Store Connect")
  expect(() => verifyIosProfile({ ...profile, development: true }, "TEAM", now)).toThrow("Development")
  expect(() => verifyIosProfile(profile, "OTHER", now)).toThrow("team")
  expect(() => verifyIosProfile({ ...profile, expiration: "2020-01-01T00:00:00Z" }, "TEAM", now)).toThrow("Expired")
})

test("publication refuses missing or empty platforms and checksums the complete set", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tend-release-test-"))
  try {
    const names = expectedAssets("1.2.3")
    for (const name of names.slice(1)) await writeFile(join(dir, name), "artifact")
    await expect(verifyAssets(dir, "1.2.3")).rejects.toThrow()
    await writeFile(join(dir, names[0]!), "")
    await expect(verifyAssets(dir, "1.2.3")).rejects.toThrow("empty")
    await writeFile(join(dir, names[0]!), "artifact")
    const sums = await verifyAssets(dir, "1.2.3")
    expect(sums.trim().split("\n")).toHaveLength(10)
    expect(sums).toContain("c7c5c1d70c5dec4416ab6158afd0b223ef40c29b1dc1f97ed9428b94d4cadb1c")
    expect(sums).toContain("TESTFLIGHT.txt")
    expect(sums).not.toContain(".ipa")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
