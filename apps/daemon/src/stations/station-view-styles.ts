/// <reference path="./css-text.d.ts" />

import { createHash } from "node:crypto"
import { CARRIED_UI_DIRECTORY } from "../../../../packages/protocol/src/station-view-surface"
import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import { basename, extname, join, relative, resolve, sep } from "node:path"
import { compile } from "tailwindcss"
import themeCss from "tailwindcss/theme.css" with { type: "text" }
import utilitiesCss from "tailwindcss/utilities.css" with { type: "text" }

import designSystemCss from "../../../../packages/kit/src/design-system.css" with { type: "text" }

import { sharedUiRootFor } from "./station-view-resolution"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { UNWATCHED, type MainThreadWatch } from "../runtime/main-thread-watch"
import { compareSpecificity, rulesOf, specificityOf, type Specificity } from "./css-specificity"

const themeText = themeCss as unknown as string
const utilitiesText = utilitiesCss as unknown as string
const designSystemText = designSystemCss as unknown as string
const STYLE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx"])
const MAXIMUM_CACHED_STYLESHEETS = 32

export type StyleCandidateFile = {
  readonly content: string
  readonly extension: string
  readonly path: string
  readonly relativePath: string
}

export type StyleScanRoot = {
  readonly directory: string
  readonly base?: string
}

const scanRootOf = (root: string | StyleScanRoot): Required<StyleScanRoot> =>
  typeof root === "string"
    ? { base: root, directory: root }
    : { base: root.base ?? root.directory, directory: root.directory }

const compareText = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

const isSkippedDirectory = (name: string): boolean =>
  name === "node_modules" || (name.startsWith(".") && name !== CARRIED_UI_DIRECTORY)

const isMissingOrLinkCycle = (error: unknown): boolean => {
  const code = (error as NodeJS.ErrnoException)?.code
  return code === "ENOENT" || code === "ELOOP"
}

export const scanStyleCandidates = async (
  roots: readonly (string | StyleScanRoot)[],
  admits: (path: string) => boolean,
): Promise<readonly StyleCandidateFile[]> => {
  const files: Array<StyleCandidateFile & { readonly rootIndex: number }> = []
  const seen = new Set<string>()

  const visit = async (
    root: string,
    directory: string,
    rootIndex: number,
    ancestors: ReadonlySet<string>,
  ): Promise<void> => {
    let canonical: string
    try {
      canonical = await realpath(directory)
    } catch (error) {
      if (isMissingOrLinkCycle(error)) return
      throw error
    }
    if (ancestors.has(canonical)) return
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(canonical)
    const entries = await readdir(directory, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return []
        throw error
      },
    )
    entries.sort((left, right) => compareText(left.name, right.name))
    for (const entry of entries) {
      const path = resolve(directory, entry.name)
      let stats
      try {
        stats = await stat(path)
      } catch (error) {
        if (isMissingOrLinkCycle(error)) continue
        throw error
      }
      if (stats.isDirectory()) {
        if (!isSkippedDirectory(entry.name)) {
          await visit(root, path, rootIndex, nextAncestors)
        }
        continue
      }
      if (!stats.isFile() || !STYLE_EXTENSIONS.has(extname(entry.name))) {
        continue
      }
      if (seen.has(path) || !admits(path)) continue
      seen.add(path)
      const relativePath = relative(root, path).split(sep).join("/")
      files.push({
        content: await readFile(path, "utf8"),
        extension: extname(entry.name).slice(1),
        path,
        relativePath,
        rootIndex,
      })
    }
  }

  for (const [rootIndex, root] of roots.entries()) {
    const { base, directory } = scanRootOf(root)
    await visit(resolve(base), resolve(directory), rootIndex, new Set())
  }

  return files
    .sort(
      (left, right) =>
        compareText(left.relativePath, right.relativePath) ||
        left.rootIndex - right.rootIndex,
    )
    .map(({ rootIndex: _, ...file }) => file)
}

const fingerprintFor = (files: readonly StyleCandidateFile[]): string => {
  const fingerprint = createHash("sha256")
  fingerprint.update(designSystemText)
  for (const file of files) {
    fingerprint.update("\0")
    fingerprint.update(file.relativePath)
    fingerprint.update("\0")
    fingerprint.update(file.content)
  }
  return fingerprint.digest("hex")
}

type CompileStyles = typeof compile

const QUOTE_BEFORE_PROPERTY_COLON = /^\[[^:\]]*["'][^:\]]*:/
const isMisnamedArbitraryProperty = (token: string): boolean =>
  QUOTE_BEFORE_PROPERTY_COLON.test(token)

const isUrlFunctionAt = (token: string, open: number): boolean => {
  if (open < 3 || token.slice(open - 3, open).toLowerCase() !== "url") return false
  return open === 3 || !/[\w-]/.test(token[open - 4]!)
}

export const carriesDeclarationDelimiter = (token: string): boolean => {
  let quote: string | null = null
  let inUrl = false
  for (let index = 0; index < token.length; index += 1) {
    const character = token[index]
    if (character === "\\") {
      index += 1
    } else if (quote !== null) {
      if (character === quote) quote = null
    } else if (character === '"' || character === "'") {
      quote = character
    } else if (character === "(" && isUrlFunctionAt(token, index)) {
      inUrl = true
    } else if (character === ")") {
      inUrl = false
    } else if (character === "{" || character === "}" || (character === ";" && !inUrl)) {
      return true
    }
  }
  return false
}

type CandidateScan = {
  readonly candidates: Map<string, StyleCandidateFile>
  readonly refused: Set<string>
}

const openCandidateScan = (): CandidateScan => ({ candidates: new Map(), refused: new Set() })

const isTokenBoundary = (character: string): boolean =>
  character === '"' || character === "'" || character === "`" || /\s/.test(character)

const scanCandidatesOf = (scan: CandidateScan, file: StyleCandidateFile): void => {
  const { candidates, refused } = scan
  let token = ""
  let brackets = 0
  const flush = () => {
    if (token.length > 0 && !candidates.has(token) && !refused.has(token)) {
      if (carriesDeclarationDelimiter(token) || isMisnamedArbitraryProperty(token)) refused.add(token)
      else candidates.set(token, file)
    }
    token = ""
  }
  for (const character of file.content) {
    if (character === "\n") {
      flush()
      brackets = 0
      continue
    }
    if (character === "[") brackets += 1
    if (character === "]" && brackets > 0) brackets -= 1
    if (brackets === 0 && isTokenBoundary(character)) flush()
    else token += character
  }
  flush()
}

const sortedCandidatesOf = (scan: CandidateScan): ReadonlyMap<string, StyleCandidateFile> =>
  new Map([...scan.candidates].sort(([left], [right]) => compareText(left, right)))

export const tailwindCandidatesFrom = (
  files: readonly StyleCandidateFile[],
): ReadonlyMap<string, StyleCandidateFile> => {
  const scan = openCandidateScan()
  for (const file of files) scanCandidatesOf(scan, file)
  return sortedCandidatesOf(scan)
}

const reachedLibraryOf = async (stationDirectory: string, reached: ReadonlySet<string>): Promise<(path: string) => boolean> => {
  const library = resolve(stationDirectory, "lib")
  const real = await realpath(library).catch(() => library)
  return (path) => {
    const inside = relative(library, path)
    return inside.split(sep)[0] === ".." || reached.has(path) || reached.has(join(real, inside))
  }
}

export const withReachedLibrary = async (
  files: readonly StyleCandidateFile[],
  stationDirectory: string,
  reached: ReadonlySet<string>,
): Promise<readonly StyleCandidateFile[]> => {
  const admits = await reachedLibraryOf(stationDirectory, reached)
  return files.filter((file) => admits(file.path))
}

export type ViewSheet = { readonly css: string; readonly hash: string }

export type ViewSheets = {
  readonly build: (files: readonly StyleCandidateFile[], owner: string | undefined) => Promise<ViewSheet>
  readonly prune: () => Promise<void>
}

const SHEET_FILE_SUFFIX = ".json"

const diskKeyOf = (hash: string): string =>
  createHash("sha256").update(TEND_BUILD_ID).update("\0").update(hash).digest("hex")

const sheetFrom = (text: string, hash: string): ViewSheet | undefined => {
  const parsed: unknown = JSON.parse(text)
  if (typeof parsed !== "object" || parsed === null) return undefined
  const { css, hash: stored } = parsed as Record<string, unknown>
  return typeof css === "string" && stored === hash ? { css, hash } : undefined
}

const openSheetShelf = (directory: string | undefined) => {
  const used = new Set<string>()
  let staging = 0
  const pathOf = (key: string): string => join(directory ?? "", `${key}${SHEET_FILE_SUFFIX}`)
  return {
    read: async (hash: string): Promise<ViewSheet | undefined> => {
      if (directory === undefined) return undefined
      const key = diskKeyOf(hash)
      used.add(key)
      try {
        return sheetFrom(await readFile(pathOf(key), "utf8"), hash)
      } catch {
        return undefined
      }
    },
    write: async (sheet: ViewSheet): Promise<void> => {
      if (directory === undefined) return
      const key = diskKeyOf(sheet.hash)
      used.add(key)
      const path = pathOf(key)
      staging += 1
      const staged = `${path}.${String(staging)}.partial`
      try {
        await mkdir(directory, { recursive: true })
        await writeFile(staged, JSON.stringify(sheet), { mode: 0o600 })
        await rename(staged, path)
      } catch {
        await rm(staged, { force: true })
      }
    },
    prune: async (): Promise<void> => {
      if (directory === undefined) return
      const names = await readdir(directory).catch(() => [])
      await Promise.all(names
        .filter((name) => !used.has(name.slice(0, name.indexOf("."))))
        .map((name) => rm(join(directory, name), { force: true })))
    },
  }
}

const sheetLabelOf = (owner: string | undefined): string =>
  owner === undefined ? "the view sheet" : `the view sheet of "${basename(owner)}"`

export const openViewSheets = (options: {
  readonly directory: string | undefined
  readonly mainThread: MainThreadWatch
  readonly compileStyles: CompileStyles
}): ViewSheets => {
  const { mainThread, compileStyles } = options
  const remembered = new Map<string, ViewSheet>()
  const shelf = openSheetShelf(options.directory)
  const remember = (key: string, sheet: ViewSheet): void => {
    remembered.delete(key)
    if (remembered.size >= MAXIMUM_CACHED_STYLESHEETS) {
      const oldest = remembered.keys().next().value
      if (oldest !== undefined) remembered.delete(oldest)
    }
    remembered.set(key, sheet)
  }

  const rebuild = async (files: readonly StyleCandidateFile[], hash: string, label: string): Promise<ViewSheet> => {
    const compiler = await compileStyles(designSystemText, {
      base: ".",
      loadStylesheet: async (id: string, base: string) => {
        if (id === "tailwindcss/theme.css") return { path: id, content: themeText, base }
        if (id === "tailwindcss/utilities.css") return { path: id, content: utilitiesText, base }
        throw new Error(`A view sheet may import only Tailwind's theme and utilities; "${id}" is neither.`)
      },
    })
    const scan = openCandidateScan()
    let origins: ReadonlyMap<string, StyleCandidateFile> = new Map()
    let built = ""
    let fault: SheetFault | null = null
    const steps: Array<() => void> = [
      ...files.map((file) => () => { scanCandidatesOf(scan, file) }),
      () => { origins = sortedCandidatesOf(scan) },
      () => { built = compiler.build([...origins.keys()]) },
      () => { built = withoutRootTokens(built) },
      () => { fault = sheetFaultOf(built) },
    ]
    let next = 0
    await mainThread.sliced(label, () => {
      steps[next]!()
      next += 1
      return next >= steps.length
    })
    const found = fault as SheetFault | null
    if (found !== null) throw new Error(`the view's sheet ${describeSheetFault(found, origins)}`)
    return { css: built, hash }
  }

  return {
    build: async (files, owner) => {
      const hash = fingerprintFor(files)
      const key = owner ?? hash
      const cached = remembered.get(key)
      if (cached !== undefined && cached.hash === hash) {
        remember(key, cached)
        return cached
      }
      const label = sheetLabelOf(owner)
      return mainThread.phase(label, async () => {
        const stored = await shelf.read(hash)
        if (stored !== undefined) {
          remember(key, stored)
          return stored
        }
        const sheet = await rebuild(files, hash, label)
        remember(key, sheet)
        await shelf.write(sheet)
        return sheet
      })
    },
    prune: shelf.prune,
  }
}

export const openStationViewSheets = (stateDirectory: string, mainThread: MainThreadWatch): ViewSheets =>
  openViewSheets({ directory: join(stateDirectory, "view-sheets"), mainThread, compileStyles: compile })

const memoryViewSheets = openViewSheets({ directory: undefined, mainThread: UNWATCHED, compileStyles: compile })

export const buildStationViewStyles = async (
  stationDirectory: string,
  reached: ReadonlySet<string>,
  sheets: ViewSheets = memoryViewSheets,
): Promise<ViewSheet> => {
  const stationsRoot = resolve(stationDirectory, "..")
  const files = await scanStyleCandidates([
    { base: stationsRoot, directory: stationDirectory },
    { base: stationsRoot, directory: resolve(stationsRoot, "lib") },
    {
      base: resolve(stationsRoot, ".."),
      directory: sharedUiRootFor(stationDirectory),
    },
  ], await reachedLibraryOf(stationDirectory, reached))
  return sheets.build(files, stationDirectory)
}

export const buildStationViewStylesFromCandidates = (
  files: readonly StyleCandidateFile[],
  sheets: ViewSheets = memoryViewSheets,
): Promise<ViewSheet> => sheets.build(files, undefined)

const bracesBalance = (css: string): boolean => {
  let depth = 0
  let quote: string | null = null
  for (let index = 0; index < css.length; index += 1) {
    const character = css[index]!
    if (quote !== null) {
      if (character === "\\") index += 1
      else if (character === quote) quote = null
      continue
    }
    if (character === "\\") index += 1
    else if (character === '"' || character === "'") quote = character
    else if (character === "/" && css[index + 1] === "*") {
      const end = css.indexOf("*/", index + 2)
      if (end < 0) return false
      index = end + 1
    } else if (character === "{") depth += 1
    else if (character === "}") {
      depth -= 1
      if (depth < 0) return false
    }
  }
  return depth === 0
}

const WIDTH_MARK = /\[data-(phone|tablet)\]/
const VARIANT_WEIGHT: Specificity = [0, 3, 0]

const holdsBackslashBeforePseudo = (selector: string): boolean => {
  let afterEscapedBackslash = false
  for (let at = 0; at < selector.length; at += 1) {
    const character = selector[at]!
    if (character === "\\") {
      afterEscapedBackslash = selector[at + 1] === "\\"
      at += 1
      continue
    }
    if (character === ":" && afterEscapedBackslash) return true
    afterEscapedBackslash = false
  }
  return false
}

type SheetFault = {
  readonly reason: string
  readonly selector: string | null
}

const sheetFaultOf = (css: string): SheetFault | null => {
  if (/!important/.test(css)) {
    return {
      reason: "carries !important (a `!` utility is refused: it would outrank the shell)",
      selector: ruleHeadBefore(css, css.indexOf("!important")),
    }
  }
  if (!bracesBalance(css)) {
    return { reason: "carries unbalanced braces (the browser would cut the sheet short at the first)", selector: null }
  }
  for (const rule of rulesOf(css)) {
    if (rule.layer === null) return { reason: `carries an unlayered rule \`${rule.selector}\` (it would outrank every layered rule of the shell)`, selector: rule.selector }
    if (namesRoot(rule.selector)) return { reason: `carries a \`${rule.selector}\` token block (the shell's tokens are the shell's)`, selector: rule.selector }
    if (holdsBackslashBeforePseudo(rule.selector)) return { reason: `carries \`${rule.selector}\` — a class name ending in a backslash before \`:\` (a \`\\\\:\` written inside a JavaScript string escapes the backslash, not the variant)`, selector: rule.selector }
    if (!WIDTH_MARK.test(rule.selector) && compareSpecificity(specificityOf(rule.selector), VARIANT_WEIGHT) >= 0) {
      return { reason: `carries \`${rule.selector}\` at specificity (${specificityOf(rule.selector).join(",")}) — at or above the shell's width variants (0,3,0)`, selector: rule.selector }
    }
  }
  return null
}

export const viewSheetFault = (css: string): string | null =>
  sheetFaultOf(css)?.reason ?? null

const describeSheetFault = (
  fault: SheetFault,
  origins: ReadonlyMap<string, StyleCandidateFile>,
): string => {
  if (fault.selector === null) return fault.reason
  for (const name of classNamesOf(fault.selector)) {
    const file = origins.get(name)
    if (file !== undefined) {
      return `${fault.reason} — from \`${name}\` in ${file.relativePath}`
    }
  }
  return fault.reason
}

const classNamesOf = (selector: string): readonly string[] => {
  const names: string[] = []
  for (let at = 0; at < selector.length; at += 1) {
    if (selector[at] === "\\") {
      at += 1
      continue
    }
    if (selector[at] !== ".") continue
    let end = at + 1
    while (end < selector.length) {
      const character = selector[end]!
      if (character === "\\") {
        end += 2
        continue
      }
      if (!/[A-Za-z0-9_-]/.test(character)) break
      end += 1
    }
    names.push(selector.slice(at + 1, end).replaceAll(/\\([\s\S])/g, "$1"))
    at = end - 1
  }
  return names
}

const ruleHeadBefore = (css: string, at: number): string | null => {
  if (at < 0) return null
  const open = css.lastIndexOf("{", at)
  if (open < 0) return null
  const head = css
    .slice(
      Math.max(
        css.lastIndexOf("}", open),
        css.lastIndexOf("{", open - 1),
        css.lastIndexOf(";", open),
      ) + 1,
      open,
    )
    .trim()
  return head.length === 0 || head.startsWith("@") ? null : head
}

export const withoutRootTokens = (css: string): string => {
  let out = ""
  let index = 0
  while (index < css.length) {
    const open = nextBrace(css, index)
    if (open === -1) {
      out += css.slice(index)
      break
    }
    const run = withoutComments(css.slice(index, open))
    const close = matchingBrace(css, open)
    const head = run.slice(run.lastIndexOf("}") + 1)
    if (namesRoot(head)) {
      out += run.slice(0, run.lastIndexOf("}") + 1)
      index = close + 1
      continue
    }
    if (/^\s*@(layer\s+base\b|font-face\b)/.test(head)) {
      out += run.slice(0, run.lastIndexOf("}") + 1)
      index = close + 1
      continue
    }
    if (/^\s*@(layer|media|supports|container)\b/.test(head)) {
      out += run + "{"
      index = open + 1
      continue
    }
    out += run + css.slice(open, close + 1)
    index = close + 1
  }
  return out
}

const withoutComments = (css: string): string => css.replaceAll(/\/\*[\s\S]*?\*\//g, "")

const namesRoot = (selectorList: string): boolean => {
  const members: string[] = []
  let depth = 0
  let start = 0
  for (let at = 0; at < selectorList.length; at += 1) {
    const character = selectorList[at]
    if (character === "\\") {
      at += 1
      continue
    }
    if (character === "(" || character === "[") depth += 1
    else if (character === ")" || character === "]") depth -= 1
    else if (character === "," && depth === 0) {
      members.push(selectorList.slice(start, at))
      start = at + 1
    }
  }
  members.push(selectorList.slice(start))
  return members.some((member) => {
    const compound = member.trim()
    if (!/^:(root|host)\b/.test(compound)) return false
    let inner = 0
    for (const character of compound) {
      if (character === "(" || character === "[") inner += 1
      else if (character === ")" || character === "]") inner -= 1
      else if (inner === 0 && /[\s>+~]/.test(character)) return false
    }
    return true
  })
}

const nextBrace = (css: string, from: number): number => {
  for (let at = from; at < css.length; at += 1) {
    const character = css[at]
    if (character === "\\") {
      at += 1
      continue
    }
    if (character === '"' || character === "'") {
      at += 1
      while (at < css.length && css[at] !== character) at += css[at] === "\\" ? 2 : 1
      continue
    }
    if (character === "/" && css[at + 1] === "*") {
      const end = css.indexOf("*/", at + 2)
      if (end === -1) return -1
      at = end + 1
      continue
    }
    if (character === "{") return at
  }
  return -1
}

const matchingBrace = (css: string, open: number): number => {
  let depth = 0
  for (let at = open; at < css.length; at += 1) {
    const character = css[at]
    if (character === "\\") {
      at += 1
      continue
    }
    if (character === '"' || character === "'") {
      at += 1
      while (at < css.length && css[at] !== character) at += css[at] === "\\" ? 2 : 1
      continue
    }
    if (character === "/" && css[at + 1] === "*") {
      const end = css.indexOf("*/", at + 2)
      at = end === -1 ? css.length : end + 1
      continue
    }
    if (character === "{") depth += 1
    else if (character === "}") {
      depth -= 1
      if (depth === 0) return at
    }
  }
  return css.length - 1
}

const javascriptString = (value: string): string =>
  JSON.stringify(value)
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029")

export const stationViewStylesSnippet = (css: string, hash: string): string =>
  [
    "{",
    `  const key = Symbol.for(${javascriptString(`tend.view.styles.${hash}`)})`,
    "  if (globalThis[key] === undefined) {",
    "    const sheet = new globalThis.CSSStyleSheet()",
    `    sheet.replaceSync(${javascriptString(css)})`,
    "    globalThis.document.adoptedStyleSheets = [",
    "      ...globalThis.document.adoptedStyleSheets,",
    "      sheet,",
    "    ]",
    "    globalThis[key] = true",
    "  }",
    "}",
  ].join("\n")
