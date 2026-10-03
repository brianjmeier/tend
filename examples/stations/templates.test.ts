import { testClock } from "../../packages/protocol/src/test-clock"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../../apps/daemon/src/runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { sharedUiProbeRootsFor } from "../../apps/daemon/src/stations/station-view-resolution"
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve, sep } from "node:path"

import { buildStationBundle } from "../../apps/daemon/src/stations/station-build"
import { listTemplates } from "./station-builder/templates"
import { sharedUiResolvePlugin } from "../../apps/daemon/src/stations/station-view"
import { bootTestHosting } from "../../apps/daemon/src/test-support/test-daemon"

const templates = [
  ["shells", "Shells"],
  ["workers", "Workers"],
  ["planner", "Planner"],
  ["pr-babysitters", "PR Babysitters"],
  ["pr-reviewers", "PR Reviewers"],
  ["station-builder", "Station builder"],
] as const

const withoutCommand: ReadonlySet<string> = new Set(["shells", "station-builder"])

const userOnlyActions: Readonly<Record<string, string>> = {
  planner: "plan",
  "pr-babysitters": "babysit",
  "pr-reviewers": "review",
}

const sharedUi = join(import.meta.dir, "../ui")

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

describe("the copied station templates", () => {
  test("the Station builder lists this directory under each template's declared title", async () => {
    const rows = await listTemplates(import.meta.dir)
    const titles = new Map(rows.map((row) => [row.id, row.title]))
    for (const [id, title] of templates) expect(titles.get(id)).toBe(title)
    for (const row of rows) expect(row.title).not.toBe(row.id)
  })

  test("template views are built from the design system, never the app's private classes", async () => {
    const privateClassPrefixes = [
      "artifact-",
      "session-card",
      "station-region",
      "icon-action",
      "compact-action",
      "empty-station",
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
    const stationsRoot = join(isolated, "stations")
    const stateDirectory = join(isolated, "state")
    await mkdir(stationsRoot, { recursive: true })
    for (const id of Object.keys(userOnlyActions)) {
      await cp(join(import.meta.dir, id), join(stationsRoot, id), {
        recursive: true,
      })
    }
    const { writer, sessions, host } = await bootTestHosting({
      runtime,
      stationsRoot,
      stateDirectory,
      socketPath: join(isolated, "tend.sock"),
    })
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
        host.actionTools({ kind: "agent", stationId: id }).map((tool) => tool.name),
      ).toEqual([])
    }
  }, 30_000)

  for (const [id, title] of templates) {
    test(`${id} builds as a complete station and browser view`, async () => {
      const isolated = await mkdtemp(
        join(tmpdir(), `tend-template-${id}-`),
      )
      try {
        const copiedDirectory = join(isolated, "stations", id)
        const stateDirectory = join(isolated, "state")
        await cp(join(import.meta.dir, id), copiedDirectory, { recursive: true })
        await cp(sharedUi, join(isolated, "ui"), { recursive: true })
        const station = (
          await buildStationBundle({ timers: testClock({ startsAt: 0 }).timers, runtime,
            entryPath: join(copiedDirectory, "tend.station.ts"),
            directoryName: id,
            stateDirectory,
          })
        ).config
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

        expect(station.id).toBe(id)
        expect(station.title).toBe(title)
        const userOnly = userOnlyActions[id]
        if (userOnly !== undefined) {
          expect(station.actions?.[userOnly]?.access).toBe("user")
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
    }, 30_000)
  }
})
