/** Trusted test entry loaded into the native phone shell. The authored bundle
 * reaches this component only as API text; RegionView owns the opaque frame. */
import { createRoot } from "react-dom/client"

import type { TendBoardStation } from "../../../packages/protocol/src/client"
import { createPageTendClient } from "../../../packages/renderer/src/client/page-client"
import { RegionView } from "../../../packages/renderer/src/contexts/RegionView"

const href = "/v1/views/Workers/ABC123"
const context: TendBoardStation = {
  id: "Workers",
  title: "Workers",
  updatedRevision: 1,
  draw: null,
  view: { href, fingerprint: "ABC123" },
  pendingVersion: null,
  sessions: [],
  frame: null,
}

/* The fixture has already opened a phone session. The native shell's marker
 * selects the same page-client isolation setting as the mobile React root;
 * this fixture need not subscribe to its deliberately small board stream. */
const marker = document.querySelector('meta[name="tend-isolated-machine-views"][content="required"]')
if (marker === null) throw new Error("The trusted native machine-view marker is missing.")
const client = createPageTendClient({ isolateMachineViews: true })

export const mountMachineRegion = (): (() => void) => {
  const host = document.createElement("div")
  host.id = "production-machine-region"
  document.body.append(host)
  const root = createRoot(host)
  root.render(<RegionView context={context} client={client} revision={1}
    onPresentationSettled={fingerprint => window.dispatchEvent(new CustomEvent("tend-region-settled", { detail: fingerprint }))} />)
  return () => { root.unmount(); host.remove() }
}
