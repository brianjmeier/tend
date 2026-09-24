/**
 * Builds the contexts' views the way the daemon does (`buildContextViewModule`:
 * the bundle with its compiled utility sheet in front) and writes them under
 * `ui/public/fixture-views/<id>.js`, so the harness (`visual.html?state=shell…`)
 * renders the real Workers / Pull requests / … pages instead of the default
 * interior. Throwaway output — never committed; run again after a view changes.
 *
 *   bun run tooling/visual/fixture-views.ts [contextsDirectory]
 *
 * Two sources: Brian's contexts directory (the five ids the Stage 2 states
 * name, overridable by the argument) and his Workers view under
 * `examples/contexts/brian` (for `state=desk-workers`). The shipped examples
 * carry no view of their own since DK-07. A source that is not checked out is
 * skipped with a word, never a failure.
 */

import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

import { buildContextViewModule } from "../../apps/daemon/src/contexts/context-view"

const contextsDirectory =
  process.argv[2] ?? join(homedir(), "dev", "ai-sharing", "brian-setup", "tend", "contexts")
const examplesDirectory = join(import.meta.dir, "../../examples/contexts")
const outDirectory = join(import.meta.dir, "../../packages/renderer/public/fixture-views")
mkdirSync(outDirectory, { recursive: true })

const ids = ["workers", "prs", "planner", "shells", "toolwrights"]
const builds: readonly { readonly id: string; readonly viewPath: string; readonly optional: boolean }[] = [
  ...ids.map((id) => ({ id, viewPath: join(contextsDirectory, id, "tend.view.tsx"), optional: false })),
  /* Brian's Workers view from the setup snapshot (state=desk-workers): its
     `./lib` and `./profile` links resolve the way the daemon's compiler
     resolves them for his live setup. */
  { id: "brian-workers", viewPath: join(examplesDirectory, "brian", "contexts", "workers", "tend.view.tsx"), optional: true },
  /* Brian's Backlog view (state=backlog). */
  { id: "brian-backlog", viewPath: join(examplesDirectory, "brian", "contexts", "backlog", "tend.view.tsx"), optional: true },
  /* Brian's Day view (state=day, day-norths, day-crowded, day-noon, day-back, day-cut, day-empty, day-group, day-group-resized, day-late, day-gap, day-undo, day-undone, day-undo-refused, day-later, day-parked, day-planned, day-filing, day-repo, day-repo-attached, day-starting, day-start-refused, day-planned-worker, day-back-burner, day-back-burner-asks, day-wrap-up, day-wrapped, day-wrap-skipped, day-wrap-up-default, day-log, day-log-sunday, day-afk, day-afk-back, day-proposed, day-proposed-filing, day-proposed-agreed). */
  { id: "brian-day", viewPath: join(examplesDirectory, "brian", "contexts", "day", "tend.view.tsx"), optional: true },
]
for (const { id, viewPath, optional } of builds) {
  if (optional && !existsSync(viewPath)) {
    console.log(`${id}: no example at ${viewPath}, skipped`)
    continue
  }
  try {
    const source = await buildContextViewModule(viewPath)
    writeFileSync(join(outDirectory, `${id}.js`), source)
    console.log(`${id}: ${source.length} bytes`)
  } catch (error) {
    console.error(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
