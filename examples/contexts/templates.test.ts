import { describe, expect, test } from "bun:test"
import { cp, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve, sep } from "node:path"

import { buildAndLoadContext } from "../../src/context-build"
import { buildContextViewModule } from "../../src/context-view"

const templates = [
  ["shells", "Shells"],
  ["workers", "Workers"],
  ["planner", "Planner"],
  ["pr-babysitters", "PR Babysitters"],
  ["pr-reviewers", "PR Reviewers"],
] as const

describe("the copied context templates", () => {
  for (const [id, title] of templates) {
    test(`${id} builds as a complete context and browser view`, async () => {
      const isolated = await mkdtemp(
        join(tmpdir(), `tend-template-${id}-`),
      )
      try {
        const copiedDirectory = join(isolated, id)
        const stateDirectory = join(isolated, "state")
        await cp(join(import.meta.dir, id), copiedDirectory, { recursive: true })
        const context = await buildAndLoadContext({
          entryPath: join(copiedDirectory, "tend.context.ts"),
          directoryName: id,
          stateDirectory,
        })
        const view = await buildContextViewModule(
          join(copiedDirectory, "tend.view.tsx"),
        )
        const sourceFiles = await Array.fromAsync(
          new Bun.Glob("**/*.{ts,tsx}").scan({
            cwd: copiedDirectory,
            absolute: true,
          }),
        )
        const testFiles = sourceFiles.filter((file) => /\.test\.tsx?$/.test(file))
        const tests = await Bun.build({
          entrypoints: testFiles,
          outdir: join(isolated, "test-build"),
          target: "bun",
          external: [
            "bun:test",
            "happy-dom",
            "react",
            "react/jsx-runtime",
            "@testing-library/react",
            "tend",
            "tend/terminals",
            "tend/ui",
          ],
        })

        expect(context.id).toBe(id)
        expect(context.title).toBe(title)
        expect(view.length).toBeGreaterThan(0)
        expect(testFiles.length).toBeGreaterThan(0)
        expect(tests.success).toBe(true)
        if (id !== "shells") {
          const commandSource = await readFile(
            join(copiedDirectory, "command.ts"),
            "utf8",
          )
          expect(commandSource).toContain("tend.manage")
          expect(commandSource).not.toContain("processRunner")
          expect(commandSource).not.toContain("AbortSignal")
        }
        for (const file of sourceFiles) {
          const source = await readFile(file, "utf8")
          expect(source).not.toContain(import.meta.dir)
          expect(source).not.toContain("../../../ui/")
          for (const match of source.matchAll(
            /(?:from\s+|import\s*)["']([^"']+)["']/g,
          )) {
            const specifier = match[1]!
            if (!specifier.startsWith(".")) continue
            const target = resolve(dirname(file), specifier)
            expect(
              target === copiedDirectory ||
                target.startsWith(`${copiedDirectory}${sep}`),
            ).toBe(true)
          }
        }
      } finally {
        await rm(isolated, { recursive: true, force: true })
      }
    })
  }
})
