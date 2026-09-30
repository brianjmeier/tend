/**
 * A station's settings file (`<station directory>/settings.json`) and the one
 * admission that turns it into the values the handle carries.
 */

import { readFile } from "node:fs/promises"
import { join } from "node:path"

import {
  resolveStationMachine,
  settingsOf,
  type StationConfig,
} from "../../../../packages/tend/src/index"
import { messageOf } from "../../../../packages/protocol/src/errors"

export const stationSettingsFilename = "settings.json"

const settingsRefusalPrefixes = [
  'The setting "',
  'The settings of "',
  'The settings file of "',
] as const

export const isSettingsRefusal = (message: string): boolean =>
  settingsRefusalPrefixes.some((prefix) => message.startsWith(prefix))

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
  try {
    return { values: JSON.parse(text), present: true }
  } catch (error) {
    throw new Error(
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
