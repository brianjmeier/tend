
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import {
  resolveStationMachine,
  settingsOf,
  type StationConfig,
} from "../../../../packages/tend/src/index"
import { SettingsRefusal, unreadableSettings } from "../../../../packages/tend/src/settings"
import { messageOf } from "../../../../packages/protocol/src/errors"

export const stationSettingsFilename = "settings.json"

export type FailureCause = "settings" | "code"

export const failureCauseOf = (error: unknown): FailureCause =>
  error instanceof SettingsRefusal ? "settings" : "code"

export const settingsFileOf = (directory: string): string =>
  join(directory, stationSettingsFilename)

export const readStationSettingsFile = async (
  directory: string,
  name: string,
): Promise<{ values: unknown; present: boolean }> => {
  let text: string
  try {
    text = await readFile(settingsFileOf(directory), "utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { values: {}, present: false }
    }
    throw error
  }
  return { values: parseStationSettings(text, name), present: true }
}

export const parseStationSettings = (text: string, name: string): unknown => {
  try {
    return JSON.parse(text) as unknown
  } catch (error) {
    return unreadableSettings(
      `The settings file of "${name}" is not valid JSON: ${messageOf(error)}.`,
    )
  }
}

export const admitStationSettings = (
  config: StationConfig,
  values: unknown,
  name: string,
): { config: StationConfig; settings: Readonly<Record<string, unknown>> } => {
  const settings = settingsOf(config.settings ?? {}, values, name)
  return {
    config: { ...config, machine: resolveStationMachine(config, settings) },
    settings,
  }
}
