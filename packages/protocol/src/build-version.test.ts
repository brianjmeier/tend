import { describe, expect, test } from "bun:test"

import {
  compareBuildVersions,
  compareTendBuilds,
  describeBuildSkew,
  isBelowFloor,
  parseBuildVersion,
  relateBuilds,
  sameBuild,
  sameVersion,
} from "./build-version"
import cases from "./build-identity-cases.json"
import { isBuildIdentity } from "./wire-vocabulary"

describe("build-version", () => {
  test("imports only the vocabulary", async () => {
    const source = await Bun.file(
      new URL("./build-version.ts", import.meta.url),
    ).text()
    const imports = [...source.matchAll(/^\s*import\b[^\n]*from\s+"([^"]+)"/gm)]
      .map((match) => match[1])
    expect(imports).toEqual(["./wire-vocabulary"])
    expect(source).not.toMatch(/\bfetch\s*\(|\bBun\.|\bprocess\.|\bsetTimeout\b/)
  })

  test.each([
    ["0.0.1-alpha.15", "0.0.1-alpha.16", -1],
    ["0.0.1-alpha.16", "0.0.1-alpha.15", 1],
    ["0.0.1-alpha.16", "0.0.1-alpha.16", 0],
    ["0.0.1-alpha.9", "0.0.1-alpha.10", -1],
    ["0.0.1-alpha.16", "0.0.1", -1],
    ["0.0.1", "0.0.1-alpha.16", 1],
    ["0.0.1-alpha.16", "1.0.0", -1],
    ["0.0.1-alpha", "0.0.1-alpha.1", -1],
    ["0.0.1-alpha.1", "0.0.1-beta.1", -1],
    ["0.0.1-1", "0.0.1-alpha", -1],
    ["0.0.1-alpha.beta", "0.0.1-alpha.1", 1],
    ["0.1.96", "0.0.1-alpha.1", 1],
    ["0.1.8", "0.1.13", -1],
    ["1.2.3+build.7", "1.2.3+build.9", 0],
    ["1.2.3-rc.1+build.7", "1.2.3-rc.1", 0],
    ["2.0.0", "10.0.0", -1],
  ] as const)("compare %s to %s is %d", (left, right, expected) => {
    expect(compareBuildVersions(left, right)).toBe(expected)
    expect(compareBuildVersions(right, left)).toBe((expected === 0 ? 0 : -expected) as -1 | 0 | 1)
  })

  test.each([
    "",
    "alpha",
    "1.2",
    "1.2.3.4",
    "01.2.3",
    "1.2.3-",
    "1.2.3-alpha..1",
    "1.2.3-alpha.01",
    "v1.2.3",
    "1.2.3-α",
  ])("%j is not a build version", (value) => {
    expect(parseBuildVersion(value)).toBeUndefined()
    expect(compareBuildVersions(value, "1.2.3")).toBeUndefined()
    expect(relateBuilds("1.2.3", value)).toBe("incomparable")
  })

  test.each([
    ["0.1.96", "0.0.1-alpha.1", -1],
    ["0.1.0", "0.0.1-alpha.59", -1],
    ["0.1.96", "0.0.1-alpha.59", -1],
    ["0.1.8", "0.1.13", -1],
    ["0.0.1-alpha.58", "0.0.1-alpha.59", -1],
    ["0.0.1-alpha.59", "0.0.1-alpha.59+rebuilt", 0],
    ["0.0.1-alpha.60", "0.0.1", -1],
    ["0.0.2-alpha.1", "0.1.97", -1],
    ["0.1.97", "1.0.0", -1],
  ] as const)("in Tend's lineage %s against %s is %d", (left, right, expected) => {
    expect(compareTendBuilds(left, right)).toBe(expected)
    expect(compareTendBuilds(right, left)).toBe((expected === 0 ? 0 : -expected) as -1 | 0 | 1)
  })

  test("Tend's lineage refuses what is not a version", () => {
    expect(compareTendBuilds("alpha", "0.0.1-alpha.59")).toBeUndefined()
  })

  test("a build below the floor is below it; an incomparable build counts as below", () => {
    expect(isBelowFloor("0.0.1-alpha.92", "0.0.1-alpha.93")).toBe(true)
    expect(isBelowFloor("0.0.1-alpha.92+abcdef012345", "0.0.1-alpha.93")).toBe(true)
    expect(isBelowFloor("0.1.96", "0.0.1-alpha.93")).toBe(true)
    expect(isBelowFloor("nonsense", "0.0.1-alpha.93")).toBe(true)
    expect(isBelowFloor("0.0.1-alpha.93", "0.0.1-alpha.93")).toBe(false)
    expect(isBelowFloor("0.0.1-alpha.93+abcdef012345", "0.0.1-alpha.93")).toBe(false)
    expect(isBelowFloor("0.0.1-alpha.100", "0.0.1-alpha.93")).toBe(false)
  })

  test.each(cases.cutoverFloorCases.map(entry => [entry.build, entry.floor, entry.below] as const))(
    "TypeScript agrees with the shared floor table: %s below %s is %p",
    (build, floor, below) => {
      expect(isBelowFloor(build, floor)).toBe(below)
    },
  )

  test("relateBuilds names the remote's side of the order", () => {
    expect(relateBuilds("0.0.1-alpha.16", "0.0.1-alpha.16")).toBe("same")
    expect(relateBuilds("0.0.1-alpha.15", "0.0.1-alpha.16")).toBe("remote-newer")
    expect(relateBuilds("0.0.1-alpha.16", "0.0.1-alpha.15")).toBe("remote-older")
    expect(relateBuilds("0.0.1-alpha.1", "0.1.96")).toBe("remote-newer")
    expect(relateBuilds("0.0.1-alpha.16", "0.0.1-alpha.16+rebuilt")).toBe("same")
  })

  test("two builds of one version from different sources are one version and two builds", () => {
    expect(relateBuilds("0.0.1-alpha.86+ab12", "0.0.1-alpha.86+cd34")).toBe("same")
    expect(sameVersion("0.0.1-alpha.86+ab12", "0.0.1-alpha.86+cd34")).toBe(true)
    expect(sameBuild("0.0.1-alpha.86+ab12", "0.0.1-alpha.86+cd34")).toBe(false)
    expect(sameBuild("0.0.1-alpha.86+ab12", "0.0.1-alpha.86+ab12")).toBe(true)
    expect(sameBuild("0.0.1-alpha.86", "0.0.1-alpha.86+ab12")).toBe(false)
    expect(sameVersion("0.0.1-alpha.86+ab12", "0.0.1-alpha.87+ab12")).toBe(false)
    expect(sameVersion("0.0.1-alpha.86", "not a version")).toBe(false)
  })

  test("a relay's stamp rides after the source digest and orders with its version", () => {
    expect(parseBuildVersion("0.0.1-alpha.86+ab12.fc89ef849")).toEqual({ major: 0, minor: 0, patch: 1, prerelease: ["alpha", 86] })
    expect(relateBuilds("0.0.1-alpha.86+ab12", "0.0.1-alpha.86+ab12.fc89ef849")).toBe("same")
    expect(relateBuilds("0.0.1-alpha.86+ab12+fc89ef849", "0.0.1-alpha.86")).toBe("incomparable")
  })

  test("an identity longer than 64 characters is refused", () => {
    const stamped = `0.0.1-alpha.86+${"a".repeat(64 - "0.0.1-alpha.86+".length)}`
    expect(isBuildIdentity(stamped)).toBe(true)
    expect(isBuildIdentity(`${stamped}b`)).toBe(false)
    expect(parseBuildVersion(`${stamped}b`)).toBeUndefined()
  })

  test("the skew sentence names both versions, the machine and the choice", () => {
    expect(
      describeBuildSkew({
        machineLabel: "dev-brian",
        remoteBuildId: "0.0.1-alpha.17",
        localBuildId: "0.0.1-alpha.16",
      }),
    ).toBe(
      "dev-brian runs Tend 0.0.1-alpha.17; this Tend is 0.0.1-alpha.16 and did not downgrade it. Upgrade this Tend, or choose the downgrade explicitly.",
    )
    expect(
      describeBuildSkew({
        machineLabel: "dev-brian",
        remoteBuildId: "0.0.1-alpha.17",
        localBuildId: "0.0.1-alpha.16",
        choicePath: "/home/brian/.config/tend/state/machines/brian@dev.internal/downgrade",
      }),
    ).toBe(
      "dev-brian runs Tend 0.0.1-alpha.17; this Tend is 0.0.1-alpha.16 and did not downgrade it. Upgrade this Tend, or write 0.0.1-alpha.17 to /home/brian/.config/tend/state/machines/brian@dev.internal/downgrade to choose the downgrade.",
    )
  })
})
