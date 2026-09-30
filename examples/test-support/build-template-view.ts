import { buildStationViewModule } from "../../apps/daemon/src/stations/station-view"

const viewPath = Bun.argv[2]
if (viewPath === undefined) throw new Error("A template view path is required.")
process.stdout.write(await buildStationViewModule(viewPath))
