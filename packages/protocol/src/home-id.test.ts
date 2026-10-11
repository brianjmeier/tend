import { expect, test } from "bun:test"
import { HOME_ID_PATTERN } from "./frames"
import { isHomeId, isMachineRouteId, mintInstallationId } from "./home-id"

const filled = (byte: number) => (count: number) => new Uint8Array(count).fill(byte)

test("a minted installation id proves 32 random bytes in the h2 shape, never a machine route", async () => {
  const a = await mintInstallationId(filled(0))
  const b = await mintInstallationId(filled(0xab))
  expect(a).toMatch(/^h2-[a-z2-7]{51}[aq]$/)
  expect(b).not.toBe(a)
  expect(await mintInstallationId(filled(0))).toBe(a)
  expect(isHomeId(a)).toBe(true)
  expect(HOME_ID_PATTERN.test(a)).toBe(true)
  expect(isMachineRouteId(a)).toBe(false)
  expect(isHomeId("a".repeat(26))).toBe(true)
  expect(isMachineRouteId("a".repeat(26))).toBe(true)
})

test("the kept id guard refuses malformed padding, aliases and versions", () => {
  for (const id of ["h2-" + "a".repeat(51), "h2-" + "a".repeat(53), "h2-" + "a".repeat(51) + "b", "h3-" + "a".repeat(52), "H2-" + "a".repeat(52), "h2%2d" + "a".repeat(52), "h2-" + "a".repeat(51) + "/", "a".repeat(25), "a".repeat(27), "a".repeat(25) + "1", "A".repeat(26)]) expect(isHomeId(id)).toBe(false)
})
