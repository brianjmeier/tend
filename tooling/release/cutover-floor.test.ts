import { expect, test } from "bun:test"
import { cutoverFloorRefusal, FIRST_ROUTE_RELAY_BUILD, WIRE_VOCABULARY_PATH } from "./cutover-floor"

const vocabulary = (floor: string) => `export const TEND_BUILD_VERSION = "0.0.1-alpha.120"\n\nexport const TEND_CUTOVER_FLOOR = "${floor}"\n`

test("a release whose floor is the first route-relay build or later, and not above the release itself, is cut", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary(FIRST_ROUTE_RELAY_BUILD), version: "0.0.1-alpha.120" })).toBeUndefined()
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.115"), version: "0.0.1-alpha.115" })).toBeUndefined()
})

test("a release whose floor is below the first route-relay build is refused, so no rollback, update or devbox can reach the old relay", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.93"), version: "0.0.1-alpha.120" }))
    .toBe(`TEND_CUTOVER_FLOOR is 0.0.1-alpha.93, below ${FIRST_ROUTE_RELAY_BUILD}, the first build on the route relay; raise it before releasing`)
})

test("a release whose floor is above its own version is refused, since every updater and rollback would refuse the release itself", () => {
  expect(cutoverFloorRefusal({ vocabulary: vocabulary("0.0.1-alpha.130"), version: "0.0.1-alpha.120" }))
    .toBe("TEND_CUTOVER_FLOOR is 0.0.1-alpha.130, above the release 0.0.1-alpha.120 itself; lower it to a version this release reaches")
})

test("a release whose floor cannot be read is refused", () => {
  expect(cutoverFloorRefusal({ vocabulary: "export const TEND_BUILD_VERSION = \"x\"\n", version: "0.0.1-alpha.120" }))
    .toBe("packages/protocol/src/wire-vocabulary.ts declares no TEND_CUTOVER_FLOOR")
})

test("this tree's floor reaches the route relay and lets the first route-relay release be cut", async () => {
  const root = new URL("../../", import.meta.url).pathname
  const source = await Bun.file(`${root}${WIRE_VOCABULARY_PATH}`).text()
  expect(cutoverFloorRefusal({ vocabulary: source, version: FIRST_ROUTE_RELAY_BUILD })).toBeUndefined()
})
