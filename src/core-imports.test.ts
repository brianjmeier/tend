import { expect, test } from "bun:test"
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative, resolve, sep } from "node:path"

/**
 * The doctrine this file pins: **nothing Tend ships imports from `examples/`.**
 *
 * The directory is copyable material — one person's contexts, one person's
 * profile, one person's agent. A shipped file that imports from it turns
 * somebody's setup into a Tend feature, and the daemon carried exactly that
 * hole for months: `daemon-sidecar.ts` imported a pi profile out of the
 * examples tree and compiled it in as the Context Builder's program. Nothing
 * caught it, because a single import reads like an ordinary line.
 *
 * Tests are deliberately out of scope. `daemon.test.ts` reads the example wire
 * client to prove the two halves of the protocol agree, which is the whole
 * point of keeping a worked example, and a ratchet that banned it would be
 * traded away the first time it got in the way.
 */

const repositoryRoot = join(import.meta.dir, "..")
const examplesRoot = join(repositoryRoot, "examples")

const shippedRoots = ["src", join("ui", "src"), join("src-tauri", "src")]
const scannedExtensions = [".ts", ".tsx", ".mts", ".mjs", ".js", ".jsx", ".rs"]

/**
 * Every place a file can name another file: the TypeScript forms, and the two
 * Rust macros that pull a path into a binary. Deliberately dumb — it reads
 * specifiers out of text rather than parsing, so it is fast enough to run over
 * the tree on every test run and cannot be defeated by anything but a
 * deliberate indirection.
 */
const specifierPattern =
  /(?:\bfrom|\bimport|\brequire|\binclude_str!|\binclude_bytes!)\s*\(?\s*["']([^"'\n]+)["']/g

const examplesImportsIn = (
  filePath: string,
  source: string,
): readonly string[] =>
  Array.from(source.matchAll(specifierPattern), (match) => match[1]!).filter(
    (specifier) =>
      specifier.startsWith(".")
        ? resolve(dirname(filePath), specifier).startsWith(
            `${examplesRoot}${sep}`,
          )
        : specifier.includes("examples/"),
  )

const isTestFile = (name: string): boolean =>
  /\.test\.[^.]+$/.test(name) || name.endsWith("_test.rs")

const shippedFiles = async (directory: string): Promise<readonly string[]> => {
  const found: string[] = []
  const visit = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "target") {
          await visit(path)
        }
      } else if (
        entry.isFile() &&
        !isTestFile(entry.name) &&
        scannedExtensions.some((extension) => entry.name.endsWith(extension))
      ) {
        found.push(path)
      }
    }
  }
  await visit(directory)
  return found
}

test("nothing Tend ships imports from examples/", async () => {
  const files = (
    await Promise.all(
      shippedRoots.map((root) => shippedFiles(join(repositoryRoot, root))),
    )
  ).flat()

  const offenders: Array<{ file: string; imports: readonly string[] }> = []
  for (const file of files) {
    const imports = examplesImportsIn(file, await readFile(file, "utf8"))
    if (imports.length > 0) {
      offenders.push({ file: relative(repositoryRoot, file), imports })
    }
  }

  expect(offenders).toEqual([])

  // A scan that found nothing to scan passes for the wrong reason. These are
  // the three roots, and the file the doctrine was written about.
  expect(files.length).toBeGreaterThan(50)
  for (const root of shippedRoots) {
    expect(
      files.some((file) =>
        file.startsWith(`${join(repositoryRoot, root)}${sep}`),
      ),
    ).toBe(true)
  }
  expect(files).toContain(join(repositoryRoot, "src", "daemon-sidecar.ts"))
})

test("the scan catches the import it was written for", () => {
  // The line `daemon-sidecar.ts` carried until ticket 13, and the two other
  // shapes it could come back as. Without this, a regex that silently stopped
  // matching would leave the sweep above passing forever.
  const sidecar = join(repositoryRoot, "src", "daemon-sidecar.ts")
  const shapes = [
    `import { createPiPersonalSubscriptionContextBuilderAdapter } from "../examples/profiles/pi-personal-subscription/profile"`,
    `const profile = await import("../examples/profiles/pi-personal-subscription/profile")`,
    `const themes = require("../examples/profiles/pi-personal-subscription/tend-paper.json")`,
  ]
  for (const shape of shapes) {
    expect(examplesImportsIn(sidecar, shape)).toHaveLength(1)
  }

  // And that it does not flag the ordinary neighbours it sits beside.
  expect(
    examplesImportsIn(
      sidecar,
      `import { startTendDaemon } from "./daemon"\nimport { Effect } from "effect"`,
    ),
  ).toEqual([])
})
