/**
 * The harness mounts the app once. Vite knows a module by its resolved id,
 * and React Refresh's footer imports the module's own exports by that id
 * (`/@fs/…/visual.tsx`): an HTML page that loads the entry under another
 * URL — a path alias such as `/tooling/visual/src/visual.tsx` — has it run
 * twice, as two modules. Two `TendApp`s then mount on one root; the first is
 * orphaned with its effects alive, so a failed view's cue it reported never
 * leaves the rail, and the fake client's counted fetches are spent twice
 * (UX-09's evidence was wrong for exactly this). Each harness page reaches
 * the entry by a relative import, and no config offers the alias again.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, test } from "bun:test"

const root = join(import.meta.dir, "../../..")
const read = (path: string) => readFileSync(join(root, path), "utf8")

const entryReferences = (html: string): string[] =>
  [...html.matchAll(/["']([^"']*tooling\/visual\/src\/visual\.tsx)["']/g)].map((match) => match[1]!)

describe("the visual harness entry", () => {
  test.each(["apps/desktop/visual.html", "apps/mobile/web/visual.html"])(
    "%s reaches visual.tsx by a relative import, so Vite serves it as one module",
    (page) => {
      const references = entryReferences(read(page))
      expect(references.length).toBe(1)
      expect(references[0]!.startsWith("../")).toBe(true)
    },
  )

  test("no Vite config aliases the harness directory to a URL prefix", () => {
    for (const config of ["apps/desktop/vite.config.ts", "apps/mobile/web/vite.config.ts"]) {
      expect(read(config)).not.toContain('"/tooling/visual"')
    }
  })
})
