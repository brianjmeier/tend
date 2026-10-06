import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { stationViewStylesSnippet } from "../../../apps/daemon/src/stations/station-view-styles"
import { splitFrameworkStylePrefix } from "./view-style-fixture"

test("the QA style port removes only the exact framework prefix and preserves authored JS bytes", () => {
  const css = ".flex { display: flex; }\n"
  const hash = createHash("sha256").update(css).digest("hex")
  const authored = 'export default function View(){return "owned author bytes"};\n'
  const prefix = stationViewStylesSnippet(css, hash) + "\n"
  const parsed = splitFrameworkStylePrefix(prefix + authored)
  expect(parsed.prefix).toBe(prefix)
  expect(parsed.authored).toBe(authored)
  expect(parsed.css).toBe(css)
  expect(() => splitFrameworkStylePrefix((prefix + authored).replace("globalThis[key] = true", "globalThis[key] = false"))).toThrow("bytes do not match")
  expect(() => splitFrameworkStylePrefix(authored)).toThrow("unknown framework")
})
