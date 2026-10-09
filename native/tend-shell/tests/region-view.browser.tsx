/** Trusted test entry loaded into the native phone shell. The authored bundle
 * reaches this component only as API text; RegionView owns the opaque frame. */
import { createRoot } from "react-dom/client"

import { TimersContext } from "../../../packages/kit/src/clock"
import { TendViewProvider } from "../../../packages/kit/src/index"
import type { TendBoardStation } from "../../../packages/protocol/src/client"
import { realClock } from "../../../packages/protocol/src/timers"
import { createPageTendClient } from "../../../packages/renderer/src/client/page-client"
import { randomLeaseId } from "../../../packages/renderer/src/client/page-attachments"
import { ClockContext, makeMinuteClock, MINUTE_MS } from "../../../packages/renderer/src/shell/clock"
import { fetchFromMountedDestination } from "../../../apps/mobile/web/src/machine-destinations"
import { RegionView } from "../../../packages/renderer/src/stations/RegionView"
import { postIsolatedViewPort } from "../../../packages/renderer/src/stations/isolated-view-bridge"
import { sameBuild } from "../../../packages/protocol/src/build-version"

const href = "/v1/views/Workers/ABC123"
const station: TendBoardStation = {
  id: "Workers",
  title: "Workers",
  updatedRevision: 1,
  draw: null,
  view: { href, fingerprint: "ABC123" },
  pendingVersion: null,
  sessions: [],
  frame: null,
}

export const mountMachineRegion = (baseUrl: string): (() => Promise<void>) => {
  const marker = document.querySelector('meta[name="tend-isolated-machine-views"][content="required"]')
  if (marker === null) throw new Error("The trusted native machine-view marker is missing.")
  const client = createPageTendClient({ buildRule: sameBuild,
    fetch: fetchFromMountedDestination((input, init) => fetch(input, init), baseUrl, location.origin),
    isolatedViews: { frameUrl: "/isolated-view.html", postFrame: postIsolatedViewPort },
    timers: realClock, now: realClock.now, leaseId: randomLeaseId,
  })
  const clock = makeMinuteClock({ timers: realClock, read: realClock.now, period: MINUTE_MS })
  const host = document.createElement("div")
  host.id = "production-machine-region"
  document.body.append(host)
  const root = createRoot(host)
  root.render(<TimersContext.Provider value={realClock}><ClockContext.Provider value={clock}>
    <TendViewProvider runtime={{ station, titleId: "fixture-region-title", now: realClock.now() }}>
      <RegionView station={station} client={client} revision={1}
        onPresentationSettled={fingerprint => window.dispatchEvent(new CustomEvent("tend-region-settled", { detail: fingerprint }))} />
    </TendViewProvider>
  </ClockContext.Provider></TimersContext.Provider>)
  return async () => { root.unmount(); host.remove(); await client.stop() }
}
