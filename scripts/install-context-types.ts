import { join } from "node:path"

import { installContextTypes } from "../src/install-context-types"

const configDirectory = Bun.argv[2]

if (configDirectory === undefined) {
  console.error(
    "Expected the config directory that holds contexts/, for example ~/.config/tend with ~/.config/tend/contexts/.",
  )
  process.exitCode = 1
} else {
  try {
    installContextTypes(configDirectory)
    console.log(
      `Wrote the Tend context type contract to ${join(configDirectory, "types")} and ${join(configDirectory, "tsconfig.json")}.`,
    )
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message
        : "The Tend context type contract could not be installed.",
    )
    process.exitCode = 1
  }
}
