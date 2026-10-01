/**
 * Optimistic by default (docs/design-system.md, backlog/optimistic-ui/audit.md):
 * a press never disables itself for its own wait, and Tend never answers
 * "try again" for a state it will reach by itself. This reads the sources
 * for the two shapes that break the rule — `disabled={…busy…}` and "try
 * again" copy — and holds each file to the ledger below. A file off the
 * ledger may have none; a file on it may have no more than it lists, and
 * a fix lowers its count here. The ledger is the audit's §1: must-wait
 * sites (pairing, sign-in, update, external consent) and the sweep still
 * owed (Settings, BoardComments, Day, Tunnels, Backlog, the lanes' refusals).
 */

import { describe, expect, test } from "bun:test"
import { fileURLToPath } from "node:url"

const ROOT = fileURLToPath(new URL("../../../", import.meta.url))
const SCANNED = ["packages", "apps", "examples"]

const DISABLED_ON_BUSY = /disabled=\{[^}]*[bB]usy/g
const TRY_AGAIN = /["'`][^"'`]*try again/gi
const IS_COMMENT = /^\s*(\*|\/\/|\/\*)/

const DISABLED_LEDGER: Readonly<Record<string, number>> = {
  "examples/stations/brian/lib/ask-answer.tsx": 12,
  "examples/stations/brian/stations/backlog/desk.tsx": 2,
  "examples/stations/brian/stations/backlog/region.tsx": 1,
  "examples/stations/brian/stations/day/calendar-picker.tsx": 7,
  "examples/stations/brian/stations/day/tend.view.tsx": 3,
  "examples/stations/brian/stations/retrospective/desk.tsx": 1,
  "examples/stations/brian/stations/tunnels/tend.view.tsx": 2,
  "examples/stations/shells/tend.view.tsx": 1,
  "examples/stations/station-builder/tend.view.tsx": 3,
  "packages/kit/src/KitSheet.tsx": 1,
  "packages/kit/src/request-list.tsx": 2,
  "packages/kit/src/secret-field.tsx": 1,
  "packages/renderer/src/boards/BoardComments.tsx": 9,
  "packages/renderer/src/sessions/provider-menu.tsx": 1,
  "packages/renderer/src/sessions/Transcript.tsx": 2,
  "packages/renderer/src/shell/ArchivePage.tsx": 3,
  "packages/renderer/src/shell/DefaultStationView.tsx": 1,
  "packages/renderer/src/shell/PhoneSettings.tsx": 7,
  "packages/renderer/src/shell/RenameSessionDialog.tsx": 3,
  "packages/renderer/src/shell/SettingsPage.tsx": 3,
}

const TRY_AGAIN_LEDGER: Readonly<Record<string, number>> = {
  "apps/daemon/src/sessions/board-comments.ts": 1,
  "apps/desktop/src/tauri-client.ts": 1,
  "apps/mobile/web/src/MobilePairingScreen.tsx": 2,
  "examples/stations/brian/lib/lanes/store.ts": 5,
  "examples/stations/brian/stations/backlog/store.ts": 2,
  "examples/stations/brian/stations/day/calendar-picker.tsx": 1,
  "examples/stations/brian/stations/prs/lanes.ts": 2,
  "examples/stations/brian/stations/prs/store.ts": 1,
  "examples/stations/brian/stations/workers/gcloud-auth.ts": 1,
  "packages/renderer/src/platform/terminal-attachment.ts": 1,
  "packages/renderer/src/sessions/SessionSurface.tsx": 1,
  "packages/renderer/src/shell/PhoneSettings.tsx": 1,
  "packages/tend/src/codex-transport.fixtures.ts": 1,
}

const isSource = (path: string): boolean =>
  !path.includes("node_modules/") && !path.includes("/dist/") && !/\.(test|spec|gate)\.[jt]sx?$/.test(path) && !/\.gate\.ts$/.test(path)

const sources = async (): Promise<readonly { readonly path: string; readonly lines: readonly string[] }[]> => {
  const glob = new Bun.Glob("**/*.{ts,tsx}")
  const found = await Promise.all(
    SCANNED.map(async (root) => {
      const paths = await Array.fromAsync(glob.scan({ cwd: `${ROOT}${root}`, onlyFiles: true }))
      return paths.map((path) => `${root}/${path}`).filter(isSource)
    }),
  )
  return Promise.all(found.flat().map(async (path) => ({ path, lines: (await Bun.file(`${ROOT}${path}`).text()).split("\n") })))
}

const countsOf = (files: Awaited<ReturnType<typeof sources>>, pattern: RegExp): Record<string, number> =>
  Object.fromEntries(
    files.flatMap(({ path, lines }) => {
      const count = lines.filter((line) => !IS_COMMENT.test(line)).reduce((sum, line) => sum + (line.match(pattern)?.length ?? 0), 0)
      return count === 0 ? [] : [[path, count] as const]
    }),
  )

const overLedger = (found: Record<string, number>, ledger: Readonly<Record<string, number>>): string[] =>
  Object.entries(found).flatMap(([path, count]) => (count > (ledger[path] ?? 0) ? [`${path}: ${count}, ledger ${ledger[path] ?? 0}`] : []))

const files = await sources()

describe("optimistic by default", () => {
  test("a press never disables itself for its own wait: busy is paint, disabled is a fact about the world", () => {
    expect(overLedger(countsOf(files, DISABLED_ON_BUSY), DISABLED_LEDGER)).toEqual([])
  })

  test("Tend never answers 'try again' for a state it will reach by itself: queue the ask, or say what is wrong", () => {
    expect(overLedger(countsOf(files, TRY_AGAIN), TRY_AGAIN_LEDGER)).toEqual([])
  })

  test("the ledgers name only files that still hold the shape, at the count they hold", () => {
    const disabled = countsOf(files, DISABLED_ON_BUSY)
    const tryAgain = countsOf(files, TRY_AGAIN)
    expect(Object.entries(DISABLED_LEDGER).filter(([path, count]) => disabled[path] !== count)).toEqual([])
    expect(Object.entries(TRY_AGAIN_LEDGER).filter(([path, count]) => tryAgain[path] !== count)).toEqual([])
  })
})
