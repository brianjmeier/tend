import { mkdir } from "node:fs/promises"
import { join } from "node:path"

import { installStationTypes } from "../../apps/daemon/src/stations/install-station-types"
import { packagedStationTypesDirectory, SERVED_SURFACE } from "../../apps/daemon/src/stations/install-station-types-plan"

export const writePackagedStationTypes = async (stationSources: string, build: string): Promise<void> => {
  const packaged = packagedStationTypesDirectory(join(stationSources, "native"))
  await mkdir(packaged, { recursive: true })
  installStationTypes(packaged, SERVED_SURFACE, build)
}
