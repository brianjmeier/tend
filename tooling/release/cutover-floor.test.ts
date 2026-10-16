import { expect, test } from "bun:test"
import { cutoverFloorRefusal, WIRE_VOCABULARY_PATH } from "./cutover-floor"

const vocabulary = (floor: string) => `export const TEND_BUILD_VERSION = "0.0.1-alpha.120"\n\nexport const TEND_CUTOVER_FLOOR = "${floor}"\n`

test("a release whose floor is declared and not above the release itself is cut", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.115"), version: "0.0.1-alpha.120" })).toBeUndefined()
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.120"), version: "0.0.1-alpha.120" })).toBeUndefined()
})

test("a release whose floor is above its own version is refused, since every updater and rollback would refuse the release itself", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.130"), version: "0.0.1-alpha.120" }))
    .toBe("TEND_CUTOVER_FLOOR is 0.0.1-alpha.130, above the release 0.0.1-alpha.120 itself; lower it to a version this release reaches")
})

test("a release whose floor cannot be read is refused", () => {
  expect(cutoverFloorRefusal({ vocabulary: "export const TEND_BUILD_VERSION = \"x\"\n", version: "0.0.1-alpha.120" }))
    .toBe(`${WIRE_VOCABULARY_PATH} declares no TEND_CUTOVER_FLOOR`)
})

test("this tree declares a floor a release at that version would cut", async () => {
  const root = new URL("../../", import.meta.url).pathname
  const source = await Bun.file(`${root}${WIRE_VOCABULARY_PATH}`).text()
  const floor = /^export const TEND_CUTOVER_FLOOR = "([^"]+)"/m.exec(source)![1]!
  expect(cutoverFloorRefusal({ vocabulary: source, version: floor })).toBeUndefined()
})
