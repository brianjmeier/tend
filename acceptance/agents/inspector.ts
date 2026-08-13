/** The peer inspection A8 asks for, from inside a Worker's own credential. */

import { goal, guard, instruction, log, ok, restAfter } from "./wire"

guard()
log("start", { goal })

const input = instruction<Record<string, unknown>>("inspect", {})
log("inspected", { input, answer: await ok("actions.workers.inspect", input, 30_000) })

await restAfter(40_000)
