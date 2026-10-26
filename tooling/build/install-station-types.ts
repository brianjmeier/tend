import {
  installStationTypes,
  installedStationTypesSentence,
} from "../../apps/daemon/src/stations/install-station-types"
import { SERVED_SURFACE } from "../../apps/daemon/src/stations/install-station-types-plan"

const configDirectory = Bun.argv[2]

if (configDirectory === undefined) {
  console.error(
    "Expected the config directory that holds stations/, for example ~/.config/tend with ~/.config/tend/stations/.",
  )
  process.exit(1)
}

try {
  installStationTypes(configDirectory, SERVED_SURFACE)
  console.log(installedStationTypesSentence(configDirectory))
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
}
