/** The plain visible session: it announces itself, then rests in a bounded
 *  park. It burns nothing and does nothing until it is spoken to. */

import { goal, guard, log, restAfter, supervisor } from "./wire"

guard()
log("start", { goal, supervisor: supervisor ?? null })
await restAfter(45_000)
