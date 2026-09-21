import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../../apps/daemon/src/runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { sharedUiProbeRootsFor } from "../../apps/daemon/src/contexts/context-view-resolution"
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve, sep } from "node:path"

import { buildContextBundle } from "../../apps/daemon/src/contexts/context-build"
import { listTemplates } from "./context-builder/templates"
import { sharedUiResolvePlugin } from "../../apps/daemon/src/contexts/context-view"
import { startContextHosting } from "../../apps/daemon/src/contexts/context-hosting"
import { createSessionHost } from "../../apps/daemon/src/sessions/session-host"
import { openStateWriter } from "../../apps/daemon/src/state/state-writer"

const templates = [
  ["shells", "Shells"],
  ["workers", "Workers"],
  ["planner", "Planner"],
  ["pr-babysitters", "PR Babysitters"],
  ["pr-reviewers", "PR Reviewers"],
  ["context-builder", "Context builder"],
] as const

/* The two templates that run no external command: Shells opens a terminal,
   the Context builder's only child is the bundler in `compile.ts`. */
const withoutCommand: ReadonlySet<string> = new Set(["shells", "context-builder"])

/* The reactive templates' one call to action each (§13). `access: "user"` is
   the same declaration the hosting projection reads to keep an action out of
   every agent's tools and to refuse a session credential at the boundary. */
const userOnlyActions: Readonly<Record<string, string>> = {
  planner: "plan",
  "pr-babysitters": "babysit",
  "pr-reviewers": "review",
}

/* The shared component layer these templates import as `@ui/…`: the `ui`
   directory beside this contexts root, the same derivation the view build
   makes (`apps/daemon/src/contexts/context-view.ts`). */
const sharedUi = join(import.meta.dir, "../ui")

/* Browser tests import CSS as an asset. Bun caches that value even when the
   daemon compiler later asks for text. A child preserves the real separation
   between those runtimes, including the compiler's actual stylesheet output. */
const buildTemplateView = async (viewPath: string): Promise<string> => {
  const child = Bun.spawn({
    cmd: [process.execPath, join(import.meta.dir, "../test-support/build-template-view.ts"), viewPath],
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  try {
    const [exitCode, output, errors] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    if (exitCode !== 0) throw new Error(`Template view compilation exited ${exitCode}: ${errors}`)
    return output
  } finally {
    if (child.exitCode === null) child.kill()
    await child.exited
  }
}

const hosted: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of hosted.splice(0)) await close()
})

describe("the copied context templates", () => {
  test("the Context builder lists this directory under each template's declared title", async () => {
    /* The builder reads titles from source, not from a build: the title it
       shows for a shipped template must be the one `defineContext` declares
       — never a card word an entry happens to spell first. */
    const rows = await listTemplates(import.meta.dir)
    const titles = new Map(rows.map((row) => [row.id, row.title]))
    for (const [id, title] of templates) expect(titles.get(id)).toBe(title)
    for (const row of rows) expect(row.title).not.toBe(row.id)
  })

  test("template views are built from the design system, never the app's private classes", async () => {
    /* The app stylesheet's class names are not authored surface: a view that
       reaches for one is depending on pixels the design system never
       promised, and it drifts the day the app changes. Everything a template
       looks like must come through tend/ui — that is what makes the shipped
       contexts one coherent board and the kit worth copying. */
    const privateClassPrefixes = [
      "artifact-",
      "session-card",
      "context-region",
      "icon-action",
      "compact-action",
      "empty-context",
      "tend-chip",
      "tend-stack",
      "disclosure",
      "session-row",
      "region-section",
      "section-label",
      "tend-section",
      "fold-badge",
      "card-stack",
      "tree-stack",
      "chip-row",
      "quiet-link",
      "action-button",
    ]
    /* The shipped shared layer is swept with them (2026-08-13): a workflow
       policy that moved out of the kit into `@ui/…` is still source we hand
       the user, so it composes tend/ui exactly as a template does — it draws
       through the kit's components and names no class of its own. */
    const swept = [...templates.map(([id]) => join(import.meta.dir, id)), sharedUi]
    for (const directory of swept) {
      const sources = await Array.fromAsync(
        new Bun.Glob("**/*.tsx").scan({
          cwd: directory,
          absolute: true,
        }),
      )
      for (const file of sources) {
        const source = await readFile(file, "utf8")
        for (const prefix of privateClassPrefixes) {
          expect(
            source.includes(`className="${prefix}`),
            `${file} reaches for the private class "${prefix}…" — compose tend/ui instead`,
          ).toBe(false)
        }
      }
    }
  })

  test("keeps every call to action out of an agent's tools", async () => {
    const isolated = await mkdtemp(join(tmpdir(), "tend-template-access-"))
    const contextsRoot = join(isolated, "contexts")
    const stateDirectory = join(isolated, "state")
    await mkdir(contextsRoot, { recursive: true })
    for (const id of Object.keys(userOnlyActions)) {
      await cp(join(import.meta.dir, id), join(contextsRoot, id), {
        recursive: true,
      })
    }
    const writer = await openStateWriter({ scope: runtime.scope("writer"), stateDirectory })
    const sessions = createSessionHost({ scope: runtime.scope("services"),
      writer,
      socketPath: join(isolated, "tend.sock"),
    })
    /* The loops declare seconds-long cadences and defer their first run, so
       hosting these real templates activates them without letting a loop
       reach GitHub or Linear inside this test. */
    const host = startContextHosting({ runtime,
      contextsRoot,
      stateDirectory,
      writer,
      pollIntervalMs: 0,
      sessions,
    })
    sessions.wireHosting(host)
    hosted.push(async () => {
      await host.stop()
      await sessions.stop()
      await writer.close()
      await rm(isolated, { recursive: true, force: true })
    })
    await host.tick()

    const forUser = host.actionTools({ kind: "user" }).map((tool) => tool.name)
    for (const [id, action] of Object.entries(userOnlyActions)) {
      expect(forUser).toContain(`actions.${id}.${action}`)
      expect(
        host.actionTools({ kind: "agent", contextId: id }).map((tool) => tool.name),
      ).toEqual([])
    }
    /* Every template is built and hosted for real: four seconds alone,
       past the default five beside the rest of the tree. */
  }, 30_000)

  for (const [id, title] of templates) {
    test(`${id} builds as a complete context and browser view`, async () => {
      const isolated = await mkdtemp(
        join(tmpdir(), `tend-template-${id}-`),
      )
      try {
        /* The copy stands in the layout a user's own contexts have — the
           context one level under a contexts root, the shared components in
           `ui` beside that root — because `@ui/…` resolves off exactly that
           shape, and a template that imports the shared layer has to build
           where it really lands. */
        const copiedDirectory = join(isolated, "contexts", id)
        const stateDirectory = join(isolated, "state")
        await cp(join(import.meta.dir, id), copiedDirectory, { recursive: true })
        await cp(sharedUi, join(isolated, "ui"), { recursive: true })
        const context = (
          await buildContextBundle({ runtime,
            entryPath: join(copiedDirectory, "tend.context.ts"),
            directoryName: id,
            stateDirectory,
          })
        ).config
        /* A view is optional (§8): a template that draws the default region
           shape ships none, and the default view is its face. When one
           exists it must build through the real pipeline. */
        const viewPath = join(copiedDirectory, "tend.view.tsx")
        const view = existsSync(viewPath)
          ? await buildTemplateView(viewPath)
          : null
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
          /* A template's own tests reach the shared layer through the same
             alias its view does, so they compile against the real files
             beside the contexts root — never a stub. */
          plugins: [sharedUiResolvePlugin(sharedUiProbeRootsFor(copiedDirectory))],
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
        const userOnly = userOnlyActions[id]
        if (userOnly !== undefined) {
          expect(context.actions?.[userOnly]?.access).toBe("user")
        }
        if (view !== null) {
          expect(view.length).toBeGreaterThan(0)
          if (id === "pr-babysitters") expect(view).toContain(".gap-1")
        }
        expect(testFiles.length).toBeGreaterThan(0)
        expect(tests.success).toBe(true)
        if (!withoutCommand.has(id)) {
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
