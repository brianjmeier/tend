import { createInterface } from "node:readline"

import { createDefaultTendWireClient } from "../profiles/pi-personal-subscription/wire-client"
import { runMinimalLineHarness } from "./minimal-line"

const lines = createInterface({ input: process.stdin })
const client = createDefaultTendWireClient()

await runMinimalLineHarness({
  client,
  lines,
  write: (text) => process.stdout.write(text),
})
