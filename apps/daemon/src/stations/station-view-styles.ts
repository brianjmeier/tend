/// <reference path="./css-text.d.ts" />

import { createHash } from "node:crypto"
import { CARRIED_UI_DIRECTORY } from "../../../../packages/protocol/src/station-view-surface"
import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { extname, relative, resolve, sep } from "node:path"
import { compile } from "tailwindcss"
import themeCss from "tailwindcss/theme.css" with { type: "text" }
import utilitiesCss from "tailwindcss/utilities.css" with { type: "text" }

import designSystemCss from "../../../../packages/kit/src/design-system.css" with { type: "text" }

import { sharedUiRootFor } from "./station-view-resolution"
import { compareSpecificity, rulesOf, specificityOf, type Specificity } from "./css-specificity"

const themeText = themeCss as unknown as string
const utilitiesText = utilitiesCss as unknown as string
const designSystemText = designSystemCss as unknown as string
const STYLE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx"])
/** One sheet per station now (ledger 288), not one per stations root. */
const MAXIMUM_CACHED_STYLESHEETS = 32

export type StyleCandidateFile = {
  readonly content: string
  readonly extension: string
  readonly path: string
  readonly relativePath: string
}

/**
 * Where a scan starts, and the directory the files it finds are named
 * against. The two differ so a station's own files are named from the
 * stations root — `delivery-workflow/tend.view.test.tsx`, the name a fault
 * can speak — while the scan itself descends no further than that station.
 */
export type StyleScanRoot = {
  readonly directory: string
  /** Defaults to the directory itself. */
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

/** Reads every source file Tailwind may draw utility candidates from. */
export const scanStyleCandidates = async (
  roots: readonly (string | StyleScanRoot)[],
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
      if (seen.has(path)) continue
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

/** One entry per station (ledger 288), replaced when that station's own
 *  file-set fingerprint changes; a captured build keys by the fingerprint. */
const stylesheetCache = new Map<
  string,
  { readonly css: string; readonly hash: string }
>()

type CompileStyles = typeof compile

/** A bare `[property:value]` candidate names a CSS property before its
 *  first colon; one that opens a quote before it (`[moved(WIRE, "14:00")]`
 *  read out of a test) compiles to a declaration cut mid-string, and the
 *  reader then refuses the whole sheet. */
const QUOTE_BEFORE_PROPERTY_COLON = /^\[[^:\]]*["'][^:\]]*:/
const isMisnamedArbitraryProperty = (token: string): boolean =>
  QUOTE_BEFORE_PROPERTY_COLON.test(token)

const carriesDeclarationDelimiter = (token: string): boolean => {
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
    } else if (character === "(" && /(?:^|[^\w-])url$/i.test(token.slice(0, index))) {
      // A data URL's semicolon is URL data, not a declaration separator.
      inUrl = true
    } else if (character === ")") {
      inUrl = false
    } else if (character === "{" || character === "}" || (character === ";" && !inUrl)) {
      return true
    }
  }
  return false
}

/**
 * Every token Tailwind may read as a utility, with the file it was read
 * out of — so a sheet that breaks the contract names the file that carries
 * the class, not only the selector Tailwind compiled it into (ledger 288).
 * A token read from two files is credited to the first in scan order.
 */
export const tailwindCandidatesFrom = (
  files: readonly StyleCandidateFile[],
): ReadonlyMap<string, StyleCandidateFile> => {
  const candidates = new Map<string, StyleCandidateFile>()
  for (const file of files) {
    const { content } = file
    let token = ""
    let brackets = 0
    const flush = () => {
      /* Unquoted, unescaped braces and semicolons outside URLs can break a
         declaration; quoted content utilities remain valid. `[aClaim("x", { … })]` read
         out of a test beside the view compiled to a rule whose unbalanced `{` made Chromium drop
         every rule after it, `@container` included (the Worker desk stacked
         at any width). */
      if (
        token.length > 0 &&
        !carriesDeclarationDelimiter(token) &&
        !isMisnamedArbitraryProperty(token) &&
        !candidates.has(token)
      ) {
        candidates.set(token, file)
      }
      token = ""
    }
    for (const character of content) {
      /* A candidate never spans a line, so a line break both flushes and
         clears the bracket depth. Without the clear the depth was counted
         over the whole file, and ORDINARY CODE opened it: an array literal
         (`const everyRegion: readonly DeskRegion[] = [`) held it open for
         its whole body, so every class written inside was swallowed into
         one unflushed token and none of them reached the sheet. The desk's
         regions are written that way — 244 lines of them — which is why
         its `@min-[480px]/files:*` layout never compiled (DK-10). */
      if (character === "\n") {
        flush()
        brackets = 0
        continue
      }
      if (character === "[") brackets += 1
      if (character === "]" && brackets > 0) brackets -= 1
      /* Inside an arbitrary value the quotes and spaces are the value's, so
         the token runs on: `before:content-[';']` is one candidate, and a
         declaration delimiter smuggled into one is rejected whole. */
      if (
        brackets === 0 &&
        (character === '"' ||
          character === "'" ||
          character === "`" ||
          /\s/.test(character))
      ) {
        flush()
      } else {
        token += character
      }
    }
    flush()
  }
  return new Map(
    [...candidates].sort(([left], [right]) => compareText(left, right)),
  )
}

/**
 * A station's sheet is compiled from that station's own files (ledger 288),
 * never from the whole stations tree: a dead class in one view used to fail
 * EVERY station's reload, and the fault named a selector rather than a file.
 * The file-set is the one the docs name (docs/design-system.md): the
 * station's own source — its carried `.tend-ui/` inside it — the `lib/`
 * directory the stations share, and the authored `ui/` directory beside the
 * stations root. Files are named from the stations root, so `lib/rows.ts`
 * and `lib/worker-desk.tsx` say which file a fault came out of.
 */
export const buildStationViewStyles = async (
  stationDirectory: string,
  compileStyles: CompileStyles = compile,
): Promise<{ readonly css: string; readonly hash: string }> => {
  const stationsRoot = resolve(stationDirectory, "..")
  const files = await scanStyleCandidates([
    { base: stationsRoot, directory: stationDirectory },
    { base: stationsRoot, directory: resolve(stationsRoot, "lib") },
    {
      base: resolve(stationsRoot, ".."),
      directory: sharedUiRootFor(stationDirectory),
    },
  ])
  return buildStationViewStylesFromCandidates(
    files,
    compileStyles,
    stationDirectory,
  )
}

/** Captured builds supply their immutable candidates instead of scanning disk. */
export const buildStationViewStylesFromCandidates = async (
  files: readonly StyleCandidateFile[],
  compileStyles: CompileStyles = compile,
  /** The station this sheet belongs to; a captured build has none and keys
   *  its one sheet by the fingerprint itself. */
  owner?: string,
): Promise<{ readonly css: string; readonly hash: string }> => {
  const hash = fingerprintFor(files)
  const key = owner ?? hash
  const cached = stylesheetCache.get(key)
  if (cached !== undefined && cached.hash === hash) {
    stylesheetCache.delete(key)
    stylesheetCache.set(key, cached)
    return { css: cached.css, hash }
  }

  /* The view's sheet is the app's own sheet compiled for the view's
     candidates (ledger 241): design-system.css declares the cascade layers
     and imports Tailwind's theme and utilities into them — an unlayered
     view sheet would beat every layered rule of the app on any property,
     whatever its specificity; inside one shared layer the order is
     specificity, and the width variants (0,3,0) outrank a re-emitted bare
     utility (0,1,0). The two imports are answered from the texts this
     binary embeds (no node_modules at the far end). */
  const input = designSystemText
  const compiler = await compileStyles(input, {
    base: ".",
    loadStylesheet: async (id: string, base: string) => {
      if (id === "tailwindcss/theme.css") return { path: id, content: themeText, base }
      if (id === "tailwindcss/utilities.css") return { path: id, content: utilitiesText, base }
      throw new Error(`A view sheet may import only Tailwind's theme and utilities; "${id}" is neither.`)
    },
  })
  const origins = tailwindCandidatesFrom(files)
  const css = withoutRootTokens(compiler.build([...origins.keys()]))
  /* The contract is kept by the compiler, not only by a fixture test
     (ledger 273): a sheet that would outrank or recolour the shell never
     ships — the build fails with the reason, the way an unresolved import
     does. The reason names the file the class was read out of when the
     class can be traced back to one (ledger 288). */
  const fault = sheetFaultOf(css)
  if (fault !== null) {
    throw new Error(`the view's sheet ${describeSheetFault(fault, origins)}`)
  }

  stylesheetCache.delete(key)
  if (stylesheetCache.size >= MAXIMUM_CACHED_STYLESHEETS) {
    const oldest = stylesheetCache.keys().next().value
    if (oldest !== undefined) stylesheetCache.delete(oldest)
  }
  stylesheetCache.set(key, { css, hash })
  return { css, hash }
}

/** Braces outside strings and comments open and close in step; a sheet
 *  that does not is cut short by the browser at the first stray one. */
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

/** The mark the width variants wear; a marked rule may weigh (0,3,0). */
const WIDTH_MARK = /\[data-(phone|tablet)\]/
const VARIANT_WEIGHT: Specificity = [0, 3, 0]

/**
 * A class name that ends in a backslash, with a pseudo-class after it —
 * what `group-hover\\:flex` written inside a JavaScript string compiles to
 * (ledger 287). A backslash elsewhere in a class name is the author's own
 * (`[&_[data-x=\"a\"]]:hidden` compiles to a live rule); only this one
 * turns the variant the author wrote into a pseudo-class on a class that
 * nothing wears.
 */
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

/** A fault and the selector it is charged to, when a rule carries it. */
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
    /* `[&_.group-hover\\:flex]:flex` — an escaped class written inside a
       JavaScript string — reaches the scanner with both backslashes, and
       Tailwind compiles them to a backslash in the class name plus a
       `:flex` pseudo-class: a (0,3,0) rule matching nothing the view
       renders (ledger 287). The specificity check below would refuse it
       too; this one says what went wrong. */
    if (holdsBackslashBeforePseudo(rule.selector)) return { reason: `carries \`${rule.selector}\` — a class name ending in a backslash before \`:\` (a \`\\\\:\` written inside a JavaScript string escapes the backslash, not the variant)`, selector: rule.selector }
    if (!WIDTH_MARK.test(rule.selector) && compareSpecificity(specificityOf(rule.selector), VARIANT_WEIGHT) >= 0) {
      return { reason: `carries \`${rule.selector}\` at specificity (${specificityOf(rule.selector).join(",")}) — at or above the shell's width variants (0,3,0)`, selector: rule.selector }
    }
  }
  return null
}

/**
 * What a compiled view sheet may not carry (the ratchet's reader, run on
 * every build): `!important`, an unlayered rule, a rule outranking the
 * shell's width variants without their mark, a `:root` / `:host` block, a
 * class name ending in a backslash before a pseudo-class. Null when the
 * sheet keeps the contract.
 */
export const viewSheetFault = (css: string): string | null =>
  sheetFaultOf(css)?.reason ?? null

/**
 * The fault with the class and the file it was read out of, when the
 * offending rule can be traced back to one candidate (ledger 288: the
 * fault named a selector, and a selector is not a file anyone can open).
 */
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

/** Every class name a selector carries, unescaped back to the class the
 *  source wrote — `.\!hidden` is the candidate `!hidden`. */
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

/** The selector of the rule whose body holds `at` — the `!important` fault
 *  is found in a declaration, and the class it belongs to is its rule's. */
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

/**
 * A view's sheet never redefines the app's tokens (ledger 188): the compile
 * includes design-system.css for its utilities, but the `:root` / `:host`
 * token blocks Tailwind emits from `@theme` would be ADOPTED document-wide
 * and recolour the whole shell with whatever tend the station was compiled
 * against. Every rule whose selector names `:root` or `:host` is dropped —
 * the document's own design-system.css defines the tokens once.
 */
export const withoutRootTokens = (css: string): string => {
  let out = ""
  let index = 0
  while (index < css.length) {
    const open = nextBrace(css, index)
    if (open === -1) {
      out += css.slice(index)
      break
    }
    /* The run may open with the closing braces of what came before; the
       selector proper starts after the last of them. A `}` written inside a
       comment is prose, not a brace: the run is read without its comments
       (ledger 250). */
    const run = withoutComments(css.slice(index, open))
    const close = matchingBrace(css, open)
    const head = run.slice(run.lastIndexOf("}") + 1)
    if (namesRoot(head)) {
      out += run.slice(0, run.lastIndexOf("}") + 1)
      index = close + 1
      continue
    }
    /* The document's own base resets and faces are the app sheet's: a view
       sheet re-emitting `body { … }` or `@font-face` adds nothing but
       weight (and a second `:root[data-phone]` rule). */
    if (/^\s*@(layer\s+base\b|font-face\b)/.test(head)) {
      out += run.slice(0, run.lastIndexOf("}") + 1)
      index = close + 1
      continue
    }
    /* An at-rule block (@layer, @media) is walked inside, not skipped. */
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

/**
 * Whether a selector list addresses the root element itself — `:root`,
 * `:host`, `:root[data-appearance="dark"]`, `:root, :host` — as opposed to
 * a descendant rule that merely mentions it, like a width variant's
 * `.touch\:h-11:is(:root[data-phone] *, :root[data-tablet] *)` (ledger 241:
 * those must survive; the old `[\s,]:root` test dropped them).
 */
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
    /* A single compound (no combinator at the top level) whose subject is
       the root: the pseudo-class first, qualifiers after it. */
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

/** The next `{` at or after `from` that opens a block — not one quoted in
 *  a string or written in a comment. */
const nextBrace = (css: string, from: number): number => {
  for (let at = from; at < css.length; at += 1) {
    const character = css[at]
    /* A backslash escapes the next character anywhere — `\{` and `\"` in
       an escaped class name are letters (ledger 273). */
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

/** The closing brace of the block opening at `open`; braces inside quoted
 *  strings (`content: "{"`) and comments do not count. */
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

/** Browser-side registration prepended to each station view module. */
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
