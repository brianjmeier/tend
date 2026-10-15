import { expect, test } from "bun:test"
import { cutoverFloorRefusal, FIRST_ROUTE_RELAY_BUILD, RUST_FLOOR_ANCHOR_PATH, WIRE_VOCABULARY_PATH } from "./cutover-floor"

const vocabulary = (floor: string) => `export const TEND_BUILD_VERSION = "0.0.1-alpha.120"\n\nexport const TEND_CUTOVER_FLOOR = "${floor}"\n`
const anchor = (floor: string) => `    fn the_cutover_floor_is_the_build_that_moved_phones_to_the_new_relay() {\n        assert_eq!(super::tend_cutover_floor(), "${floor}");\n    }\n`

test("a release whose floor is the first route-relay build, or later, and whose Rust anchor names it too, is cut", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary(FIRST_ROUTE_RELAY_BUILD), anchor: anchor(FIRST_ROUTE_RELAY_BUILD) })).toBeUndefined()
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.115"), anchor: anchor("0.0.1-alpha.115") })).toBeUndefined()
})

test("a release whose floor is below the first route-relay build is refused, so no rollback, update or devbox can reach the old relay", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.93"), anchor: anchor("0.0.1-alpha.93") }))
    .toBe(`TEND_CUTOVER_FLOOR is 0.0.1-alpha.93, below ${FIRST_ROUTE_RELAY_BUILD}, the first build on the route relay; raise it before releasing`)
})

test("a release whose TypeScript and Rust floors differ is refused", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.110"), anchor: anchor(FIRST_ROUTE_RELAY_BUILD) }))
    .toBe(`TEND_CUTOVER_FLOOR is 0.0.1-alpha.110 but the Rust anchor tend_cutover_floor() pins ${FIRST_ROUTE_RELAY_BUILD}; set both to the same version`)
})

test("a release whose floor cannot be read is refused", () => {
  expect(cutoverFloorRefusal({ vocabulary: "export const TEND_BUILD_VERSION = \"x\"\n", anchor: anchor(FIRST_ROUTE_RELAY_BUILD) }))
    .toBe("packages/protocol/src/wire-vocabulary.ts declares no TEND_CUTOVER_FLOOR")
  expect(cutoverFloorRefusal({ vocabulary: vocabulary(FIRST_ROUTE_RELAY_BUILD), anchor: "" }))
    .toBe("native/tend-shell/src/desktop/wire_vocabulary.rs pins no tend_cutover_floor()")
})

test("this tree's TypeScript floor and Rust anchor agree and reach the route relay", async () => {
  const root = new URL("../../", import.meta.url).pathname
  expect(cutoverFloorRefusal({
    vocabulary: await Bun.file(`${root}${WIRE_VOCABULARY_PATH}`).text(),
    anchor: await Bun.file(`${root}${RUST_FLOOR_ANCHOR_PATH}`).text(),
  })).toBeUndefined()
})
