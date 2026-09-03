/**
 * The §9 deal, mechanized: the defaults reach the user as full source they
 * own. This module is the copying — a named default's source written into a
 * directory the caller names. Copying is the act: no scaffolds, no
 * generated wrappers, and Tend never writes unprompted — the caller's
 * target directory is the prompt, and an existing file is never
 * overwritten.
 *
 * One transformation rides the copy, and it is fidelity, not scaffolding:
 * inside the repo these files import their neighbors by private relative
 * paths ("./index", "./client"), but the module a user was served knows
 * those names as "tend" and "tend/ui". A copy that kept the private paths
 * would be broken in every possible destination, so the catalog pins each
 * specifier's public name and the copy speaks it. A pinned rewrite that no
 * longer matches the source is a drifted catalog and refuses loudly.
 */

import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

import { readRepositorySource } from "./read-source.macro" with { type: "macro" }

const tendUiSource = readRepositorySource("ui/src/tend-ui.tsx")
const terminalsSource = readRepositorySource("src/tend/terminals.ts")

interface DroppableSource {
  /** The source file inside the repo. */
  readonly file: string
  /** Source text expanded into this module by Bun's build-time macro. */
  readonly source: string
  /** The filename the copy is written as. */
  readonly target: string
  /** Private specifier → the public module name the user's copy imports. */
  readonly rewrites: ReadonlyArray<readonly [specifier: string, publicName: string]>
}

/**
 * Every default a user may ask for, by the name they know it under. The
 * design system is one file and each terminal adapter pair is one file, so
 * a name is a file — a catalog entry per component arrives if the library
 * ever splits.
 */
export const DROPPABLE_SOURCES: Readonly<Record<string, DroppableSource>> =
  Object.freeze({
    "tend/ui": Object.freeze({
      ...tendUiSource,
      target: "tend-ui.tsx",
      rewrites: Object.freeze([
        Object.freeze(["./controls", "tend/ui"] as const),
        Object.freeze(["./selection", "tend/ui"] as const),
        Object.freeze(["./client", "tend/ui"] as const),
        Object.freeze(["./kit", "tend/kit"] as const),
        Object.freeze(["../../src/wire-vocabulary", "tend/ui"] as const),
      ]),
    }),
    "tend/terminals": Object.freeze({
      ...terminalsSource,
      target: "terminals.ts",
      rewrites: Object.freeze([Object.freeze(["./index", "tend"] as const)]),
    }),
  })

/**
 * Copies the named default's source into `targetDirectory`, answering the
 * written path. What you copy, you own — an existing file at the target is
 * refused, never overwritten.
 */
export const copyDefaultSource = (
  name: string,
  targetDirectory: string,
): { writtenPath: string } => {
  const entry = DROPPABLE_SOURCES[name]
  if (entry === undefined) {
    throw new Error(
      `Tend has no droppable source named "${name}". The names are: ${Object.keys(
        DROPPABLE_SOURCES,
      ).join(", ")}.`,
    )
  }
  if (!existsSync(targetDirectory) || !statSync(targetDirectory).isDirectory()) {
    throw new Error(
      `The target directory ${targetDirectory} does not exist — copying writes into a directory you already own.`,
    )
  }
  const writtenPath = join(targetDirectory, entry.target)
  if (existsSync(writtenPath)) {
    throw new Error(
      `${writtenPath} already exists. The copy is yours — Tend will not overwrite it.`,
    )
  }
  let source = entry.source
  for (const [specifier, publicName] of entry.rewrites) {
    const quoted = `"${specifier}"`
    if (!source.includes(quoted)) {
      throw new Error(
        `The catalog expects ${entry.file} to import ${quoted} and it does not — the catalog drifted from the source. Fix the catalog before copying.`,
      )
    }
    source = source.replaceAll(quoted, `"${publicName}"`)
  }
  writeFileSync(writtenPath, source)
  return { writtenPath }
}

/**
 * Where a prompted copy lands (amendment, 2026-08-13): the shared ui
 * directory beside the contexts root — owned once, imported by every
 * context as `@ui/…`, instead of forked per context directory. Creating
 * the directory is part of the prompted act; the copy itself keeps
 * `copyDefaultSource`'s refusals.
 */
export const copyDefaultSourceToSharedUi = (
  name: string,
  contextsRoot: string,
): { writtenPath: string } => {
  const sharedUi = resolve(contextsRoot, "..", "ui")
  mkdirSync(sharedUi, { recursive: true })
  return copyDefaultSource(name, sharedUi)
}
