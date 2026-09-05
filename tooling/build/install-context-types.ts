import {
  installContextTypes,
  installedContextTypesSentence,
} from "../../apps/daemon/src/contexts/install-context-types"

const configDirectory = Bun.argv[2]

if (configDirectory === undefined) {
  console.error(
    "Expected the config directory that holds contexts/, for example ~/.config/tend with ~/.config/tend/contexts/.",
  )
  process.exit(1)
}

try {
  installContextTypes(configDirectory)
  console.log(installedContextTypesSentence(configDirectory))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
