import { homedir } from "node:os"
import { join } from "node:path"
import { realStationIo } from "./lib/station-io";
import values from "tend/settings"
import { createWorkersProfile } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"
import { createWorkersStation } from "./station"

// Ogimap (github.com/brianjmeier/ogidoc labs/ogimap) runs from ~/dev/ogimap on the
// machine Workers runs on, unless the daemon was started with TEND_OGIMAP set.
const environment = { ...process.env, TEND_OGIMAP: process.env.TEND_OGIMAP ?? join(homedir(), "dev", "ogimap", "labs", "ogimap", "ogimap.ts") };
const io = realStationIo(environment);

export default createWorkersStation(createWorkersProfile(workersSettingsOf(values), io), {
  clock: io.clock,
  wait: io.wait,
  processes: io.processes,
  newId: io.newId,
  fetch: io.fetch,
  environment,
})
