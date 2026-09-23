import { expect, test } from "bun:test"
import { join } from "node:path"

import { daySettingsOf } from "./settings"

test("Day keeps its own zone, an IANA name, and its store under the state root", () => {
  const settings = daySettingsOf({ zone: "America/Argentina/Buenos_Aires" }, { XDG_STATE_HOME: "/state" })
  expect(settings).toEqual({ zone: "America/Argentina/Buenos_Aires", statePath: join("/state", "tend", "day", "day.json") })
})

test("Day without a zone does not stand: the zone is never guessed from the device", () => {
  expect(() => daySettingsOf({}, {})).toThrow('The setting "zone" of "day" is not set')
})

test("a zone written as an offset is refused at load", () => {
  expect(() => daySettingsOf({ zone: "-03:00" }, {})).toThrow("Day's zone must be an IANA name like America/Argentina/Buenos_Aires — got \"-03:00\".")
})
