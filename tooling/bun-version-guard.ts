/* Preloaded before every `bun test` (both bunfigs), so a direct run of one
   file on an old Bun is refused by name instead of timing out. */
import { bunVersionRefusal } from "./bun-version"

const refusal = bunVersionRefusal(Bun.version)
if (refusal !== undefined) throw new Error(refusal)
