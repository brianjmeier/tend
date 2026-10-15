import { expect, test } from "bun:test"
import { cutoverFloorRefusal, RUST_FLOOR_ANCHOR_PATH, WIRE_VOCABULARY_PATH } from "./cutover-floor"

const vocabulary = (floor: string) => `export const TEND_BUILD_VERSION = "0.0.1-alpha.120"\n\nexport const TEND_CUTOVER_FLOOR = "${floor}"\n`
const anchor = (floor: string) => `    fn the_cutover_floor_is_the_build_that_moved_phones_to_the_new_relay() {\n        assert_eq!(super::tend_cutover_floor(), "${floor}");\n    }\n`

test("a release whose floor is declared once, pinned the same by the Rust anchor, and not above the release itself, is cut", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.115"), anchor: anchor("0.0.1-alpha.115"), version: "0.0.1-alpha.120" })).toBeUndefined()
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.120"), anchor: anchor("0.0.1-alpha.120"), version: "0.0.1-alpha.120" })).toBeUndefined()
})

test("a release whose floor and Rust anchor disagree is refused, so the floor is set in one place and the anchor follows it", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.115"), anchor: anchor("0.0.1-alpha.110"), version: "0.0.1-alpha.120" }))
    .toBe(`TEND_CUTOVER_FLOOR is 0.0.1-alpha.115 but the Rust anchor tend_cutover_floor() in ${RUST_FLOOR_ANCHOR_PATH} pins 0.0.1-alpha.110; set the anchor to the floor`)
})

test("a release whose floor is above its own version is refused, since every updater and rollback would refuse the release itself", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.130"), anchor: anchor("0.0.1-alpha.130"), version: "0.0.1-alpha.120" }))
    .toBe("TEND_CUTOVER_FLOOR is 0.0.1-alpha.130, above the release 0.0.1-alpha.120 itself; lower it to a version this release reaches")
})

test("a release whose floor or anchor cannot be read is refused", () => {
  expect(cutoverFloorRefusal({ vocabulary: "export const TEND_BUILD_VERSION = \"x\"\n", anchor: anchor("0.0.1-alpha.115"), version: "0.0.1-alpha.120" }))
    .toBe(`${WIRE_VOCABULARY_PATH} declares no TEND_CUTOVER_FLOOR`)
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.115"), anchor: "", version: "0.0.1-alpha.120" }))
    .toBe(`${RUST_FLOOR_ANCHOR_PATH} pins no tend_cutover_floor()`)
})

test("this tree's floor and Rust anchor agree", async () => {
  const root = new URL("../../", import.meta.url).pathname
  const source = await Bun.file(`${root}${WIRE_VOCABULARY_PATH}`).text()
  const floor = /^export const TEND_CUTOVER_FLOOR = "([^"]+)"/m.exec(source)![1]!
  expect(cutoverFloorRefusal({ vocabulary: source, anchor: await Bun.file(`${root}${RUST_FLOOR_ANCHOR_PATH}`).text(), version: floor })).toBeUndefined()
})
