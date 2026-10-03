import { createRoot } from "react-dom/client"
import { TendApp } from "../../../../packages/renderer/src/app/App"
import { createPageTendClient } from "../../../../packages/renderer/src/client/page-client"
import { randomLeaseId } from "../../../../packages/renderer/src/client/page-attachments"
import { realTimers } from "../../../../packages/protocol/src/timers"
import { installScreenMark } from "../../../../packages/kit/src/screen"
import "../../../../packages/kit/src/design-system.css"

installScreenMark()
const client = createPageTendClient({
  fetch: (input, init) => fetch(input, init),
  timers: realTimers,
  now: Date.now,
  leaseId: randomLeaseId,
})
createRoot(document.getElementById("root")!).render(<TendApp client={client} />)
