import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { isAbsolute } from "node:path"

import { makeDirectoryFingerprinter } from "../stations/station-discovery"

const directory = Bun.argv.at(-2)
const iterations = Number(Bun.argv.at(-1))
if (
  directory === undefined ||
  !isAbsolute(directory) ||
  !Number.isSafeInteger(iterations) ||
  iterations < 1
) {
  throw new Error("The memory harness needs a station and iteration count.")
}

const runtime = createDaemonRuntime()
const fingerprint = makeDirectoryFingerprinter(runtime)
try {
await fingerprint(directory)
Bun.gc(true)
const baseline = process.memoryUsage().rss
for (let iteration = 0; iteration < iterations; iteration += 1) {
  await fingerprint(directory)
}
Bun.gc(true)
const final = process.memoryUsage().rss
console.log(JSON.stringify({ baseline, final, growth: final - baseline }))

} finally { await runtime.dispose() }
