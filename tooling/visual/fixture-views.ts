/**
 * Builds the contexts' views the way the daemon does (`buildContextViewModule`:
 * the bundle with its compiled utility sheet in front) and writes them under
 * `ui/public/fixture-views/<id>.js`, so the harness (`visual.html?state=shell…`)
 * renders the real Workers / Pull requests / … pages instead of the default
 * interior. Throwaway output — never committed; run again after a view changes.
 *
 *   bun run tooling/visual/fixture-views.ts [contextsDirectory]
 */

import { mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import { buildContextViewModule } from "../../apps/daemon/src/contexts/context-view"

const contextsDirectory =
  process.argv[2] ?? join(homedir(), "dev", "ai-sharing", "brian-setup", "tend", "contexts")
const outDirectory = join(import.meta.dir, "../../packages/renderer/public/fixture-views")
mkdirSync(outDirectory, { recursive: true })

const ids = ["workers", "prs", "planner", "shells", "toolwrights"]
for (const id of ids) {
  const viewPath = join(contextsDirectory, id, "tend.view.tsx")
  try {
    const source = await buildContextViewModule(viewPath)
    writeFileSync(join(outDirectory, `${id}.js`), source)
    console.log(`${id}: ${source.length} bytes`)
  } catch (error) {
    console.error(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
