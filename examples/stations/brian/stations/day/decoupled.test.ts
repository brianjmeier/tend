/**
 * Day knows no tracker. Whatever it shows of a source — a project's chip, the
 * crumb's label — comes from the items another station published, so the
 * tracker behind Backlog could change tomorrow and not one file of Day's
 * would. This reads every file Day owns (the shared lib and the example
 * settings are links, not Day's) and refuses the tracker's name, and in
 * Day's code any pattern that reads a ticket's id out of words.
 */

import { expect, test } from "bun:test"
import { lstatSync, readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"

const HERE = import.meta.dir
const ME = basename(import.meta.path)

const ownFilesUnder = (directory: string): string[] =>
  readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) return []
    if (stat.isDirectory()) return ownFilesUnder(path)
    return name === ME ? [] : [path]
  })

const OWN = ownFilesUnder(HERE)
const isCode = (path: string): boolean => /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path)
const holding = (pattern: RegExp, paths: readonly string[]): string[] => paths.filter((path) => pattern.test(readFileSync(path, "utf8"))).map((path) => path.slice(HERE.length + 1))

test("Day reads its own files, and there are some", () => {
  expect(OWN.some((path) => path.endsWith("station.ts"))).toBe(true)
  expect(OWN.some((path) => path.endsWith("tend.view.test.tsx"))).toBe(true)
})

test("no file of Day's own — code, types, store, tests or strings — names the tracker behind Backlog", () => {
  expect(holding(/linear/i, OWN)).toEqual([])
})

test("no code of Day's reads a ticket's id out of words: no key-dash-digits pattern", () => {
  expect(holding(/[A-Z][A-Z0-9]+-\\d/, OWN.filter(isCode))).toEqual([])
})
