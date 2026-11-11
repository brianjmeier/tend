import { describe, expect, test } from "bun:test"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import {
  admitStationSettings,
  readStationSettingsFile,
} from "./station-settings"
import {
  local,
  ssh,
  setting,
  SettingsRefusal,
  type StationConfig,
  type Terminal,
} from "../../../../packages/tend/src/index"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const terminal: Terminal = {
  id: "fake",
  spawn: () => ({ result: Promise.resolve("t-1"), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}

const config = (extra: Partial<StationConfig> = {}): StationConfig => ({
  id: "alpha",
  title: "Alpha",
  machine: local({ terminal }),
  starterBoard: "blank",
  childRoles: [],
  ...extra,
})

const refusalOf = (work: () => unknown): unknown => {
  try { work() } catch (error) { return error }
  throw new Error("expected a refusal")
}

const withDirectory = async (
  run: (directory: string) => Promise<void>,
): Promise<void> => {
  const directory = await temporary.create("tend-settings-")
  try {
    await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

describe("reading a station's settings file", () => {
  test("an absent file admits nothing and says so", async () => {
    await withDirectory(async (directory) => {
      await expect(readStationSettingsFile(directory, "alpha")).resolves.toEqual({
        values: {},
        present: false,
      })
    })
  })

  test("a present file is parsed as the JSON object it holds", async () => {
    await withDirectory(async (directory) => {
      await writeFile(join(directory, "settings.json"), '{"login":"me"}')
      await expect(readStationSettingsFile(directory, "alpha")).resolves.toEqual({
        values: { login: "me" },
        present: true,
      })
    })
  })

  test("an unreadable file is admitted against the station's settings as a refusal in the station's own sentence", async () => {
    await withDirectory(async (directory) => {
      await writeFile(join(directory, "settings.json"), "{ nope")
      const file = await readStationSettingsFile(directory, "alpha")
      const settings = { login: setting.text({ title: "Login" }) }
      expect(() => admitStationSettings(config({ settings }), file.values, "alpha")).toThrow(
        /^The settings file of "alpha" is not valid JSON: .+\.$/,
      )
      expect((refusalOf(() => admitStationSettings(config({ settings }), file.values, "alpha")) as SettingsRefusal).settings).toBe(settings)
    })
  })
})

describe("admitting a station's settings", () => {
  test("fills defaults and leaves an optional key absent", () => {
    const admitted = admitStationSettings(
      config({
        settings: {
          login: setting.text({ title: "Login" }),
          namingModel: setting.text({ title: "Naming model", optional: true }),
          cadence: setting.text({ title: "Cadence", default: "30s" }),
        },
      }),
      { login: "me" },
      "alpha",
    )
    expect(admitted.settings).toEqual({ login: "me", cadence: "30s" })
  })

  test("refuses a missing required key with the enter-it sentence", () => {
    expect(() =>
      admitStationSettings(
        config({ settings: { login: setting.text({ title: "Login" }) } }),
        {},
        "alpha",
      ),
    ).toThrow(
      'The setting "login" of "alpha" is not set — enter it in Settings › Stations or in alpha/settings.json.',
    )
  })

  test("a station with no schema refuses a non-empty file", () => {
    expect(() => admitStationSettings(config(), { login: "me" }, "alpha")).toThrow(
      'The setting "login" is not one "alpha" declares.',
    )
  })

  test("machineOf chooses from the admitted values", () => {
    const admitted = admitStationSettings(
      config({
        settings: { machine: setting.machine({ title: "Where" }) },
        machineOf: (settings) =>
          settings.machine === "local" ? local({ terminal }) : ssh({ host: String(settings.machine), terminal }),
      }),
      { machine: "devbox" },
      "alpha",
    )
    expect(admitted.config.machine.transport).toBe("ssh")
  })
})

describe("a settings refusal", () => {
  test("carries the settings the station declares, whatever the settings got wrong", () => {
    const settings = { login: setting.text({ title: "Login" }) }
    for (const values of [{}, [], { login: 3 }]) {
      const refusal = refusalOf(() => admitStationSettings(config({ settings }), values, "alpha"))
      expect(refusal).toBeInstanceOf(SettingsRefusal)
      expect((refusal as SettingsRefusal).settings).toBe(settings)
    }
  })
})
