import { TendApp } from "../../../../packages/renderer/src/app/App"
import { GardenApp, HOME_OPENING } from "../../../../packages/renderer/src/app/GardenApp"
import { OPENS_ON_HOME } from "../../../../packages/renderer/src/app/shell-switch"
import { browserRendererIO, createRendererRoot } from "../../../../packages/renderer/src/platform/renderer-io"
import { createPageTendClient } from "../../../../packages/renderer/src/client/page-client"
import { randomLeaseId } from "../../../../packages/renderer/src/client/page-attachments"
import { realTimers } from "../../../../packages/protocol/src/timers"
import { installScreenMark } from "../../../../packages/kit/src/screen"
import "../../../../packages/kit/src/design-system.css"
import { sameBuild } from "../../../../packages/protocol/src/build-version"

installScreenMark()
const client = createPageTendClient({ buildRule: sameBuild,
  fetch: (input, init) => fetch(input, init),
  timers: realTimers,
  now: Date.now,
  leaseId: randomLeaseId,
})
createRendererRoot(document.getElementById("root")!, browserRendererIO()).render(OPENS_ON_HOME ? <GardenApp client={client} opening={HOME_OPENING} /> : <TendApp client={client} />)
