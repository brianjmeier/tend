import { Profiler } from "react"
import { TendApp } from "../../../packages/renderer/src/app/App"
import { browserRendererIO, createRendererRoot } from "../../../packages/renderer/src/platform/renderer-io"
import { createPageTendClient } from "../../../packages/renderer/src/client/page-client"
import { randomLeaseId } from "../../../packages/renderer/src/client/page-attachments"
import { realTimers } from "../../../packages/protocol/src/timers"
import { installScreenMark } from "../../../packages/kit/src/screen"
import { installInteractionProbe } from "./browser-probe"
import "../../../packages/kit/src/design-system.css"
import { sameBuild } from "../../../packages/protocol/src/build-version"

installScreenMark()
const probe = installInteractionProbe()
const client = createPageTendClient({ buildRule: sameBuild, fetch, timers: realTimers, now: Date.now, leaseId: randomLeaseId })
createRendererRoot(document.getElementById("root")!, browserRendererIO()).render(
  <Profiler id="Tend" onRender={(_id, _phase, duration) => probe.commit(duration)}><TendApp client={client} /></Profiler>,
)
