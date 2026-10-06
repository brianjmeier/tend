import { existsSync } from "node:fs"
import { join } from "node:path"

export const isTendCheckout = (source: string): boolean =>
  existsSync(join(source, "package.json")) &&
  existsSync(join(source, "apps/daemon/src/bootstrap/sidecar-entry.ts"))
