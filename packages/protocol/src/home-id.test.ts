import { expect, test } from "bun:test"
import { HOME_ID_PATTERN } from "./frames"
import { homeIdFromSecret, isHomeId, isLegacyHomeId, isMachineRouteId } from "./home-id"

test("fresh HOME ids prove a canonical secret in a namespace distinct from legacy and machine routes", async () => {
  const a = await homeIdFromSecret("00".repeat(32))
  const b = await homeIdFromSecret("ab".repeat(32))
  expect(a).toMatch(/^h2-[a-z2-7]{51}[aq]$/)
  expect(b).not.toBe(a)
  expect(await homeIdFromSecret("00".repeat(32))).toBe(a)
  expect(isHomeId(a)).toBe(true)
  expect(HOME_ID_PATTERN.test(a)).toBe(true)
  expect(isLegacyHomeId(a)).toBe(false)
  expect(isMachineRouteId(a)).toBe(false)
  expect(isHomeId("a".repeat(26))).toBe(true)
  expect(isLegacyHomeId("a".repeat(26))).toBe(true)
  expect(isMachineRouteId("a".repeat(26))).toBe(true)
})

test("fresh ids refuse malformed padding, aliases, versions and noncanonical actual secrets", async () => {
  for (const id of ["h2-" + "a".repeat(51), "h2-" + "a".repeat(53), "h2-" + "a".repeat(51) + "b", "h3-" + "a".repeat(52), "H2-" + "a".repeat(52), "h2%2d" + "a".repeat(52), "h2-" + "a".repeat(51) + "/", "a".repeat(25)]) expect(isHomeId(id)).toBe(false)
  for (const secret of ["", "a".repeat(63), "a".repeat(65), "A".repeat(64), "z".repeat(64), " " + "a".repeat(64)]) await expect(homeIdFromSecret(secret)).rejects.toThrow(/secret/i)
})
