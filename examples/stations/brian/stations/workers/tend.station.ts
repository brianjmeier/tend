import { realStationIo } from "./lib/station-io";
import values from "tend/settings"
import { createWorkersProfile } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"
import { createWorkersStation } from "./station"

const io = realStationIo(process.env);

export default createWorkersStation(createWorkersProfile(workersSettingsOf(values), io), {
  clock: io.clock,
  fetch: io.fetch,
  environment: process.env,
})
