/// <reference path="./css-text.d.ts" />

import { createHash } from "node:crypto"
import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { extname, relative, resolve, sep } from "node:path"
import { compile } from "tailwindcss"
import themeCss from "tailwindcss/theme.css" with { type: "text" }
import utilitiesCss from "tailwindcss/utilities.css" with { type: "text" }

import designSystemCss from "../../../../packages/kit/src/design-system.css" with { type: "text" }

import { sharedUiProbeRootsFor } from "./context-view-resolution"
import { compareSpecificity, rulesOf, specificityOf, type Specificity } from "./css-specificity"

const themeText = themeCss as unknown as string
const utilitiesText = utilitiesCss as unknown as string
const designSystemText = designSystemCss as unknown as string
const STYLE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx"])
const MAXIMUM_CACHED_STYLESHEETS = 8

export type StyleCandidateFile = {
  readonly content: string
  readonly extension: string
  readonly path: string
  readonly relativePath: string
}

const compareText = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

const isSkippedDirectory = (name: string): boolean =>
  name === "node_modules" || (name.startsWith(".") && name !== ".tend-ui")

const isMissingOrLinkCycle = (error: unknown): boolean => {
  const code = (error as NodeJS.ErrnoException)?.code
  return code === "ENOENT" || code === "ELOOP"
}

/** Reads every source file Tailwind may draw utility candidates from. */
export const scanStyleCandidates = async (
  roots: readonly string[],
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
    await visit(resolve(root), resolve(root), rootIndex, new Set())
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

const stylesheetCache = new Map<string, string>()

type CompileStyles = typeof compile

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

const tailwindCandidatesFrom = (
  files: readonly StyleCandidateFile[],
): readonly string[] => {
  const candidates = new Set<string>()
  for (const { content } of files) {
    let token = ""
    let brackets = 0
    const flush = () => {
      /* Unquoted, unescaped braces and semicolons outside URLs can break a
         declaration; quoted content utilities remain valid. `[aClaim("x", { … })]` read
         out of a test beside the view compiled to a rule whose unbalanced `{` made Chromium drop
         every rule after it, `@container` included (the pairing desk stacked
         at any width). */
      if (token.length > 0 && !carriesDeclarationDelimiter(token)) candidates.add(token)
      token = ""
    }
    for (const character of content) {
      if (character === "[") brackets += 1
      if (character === "]" && brackets > 0) brackets -= 1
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
  return [...candidates].sort(compareText)
}

export const buildContextViewStyles = async (
  contextDirectory: string,
  compileStyles: CompileStyles = compile,
): Promise<{ readonly css: string; readonly hash: string }> => {
  const roots = [
    resolve(contextDirectory, ".."),
    ...sharedUiProbeRootsFor(contextDirectory),
  ]
  const files = await scanStyleCandidates(roots)
  return buildContextViewStylesFromCandidates(files, compileStyles)
}

/** Captured builds supply their immutable candidates instead of scanning disk. */
export const buildContextViewStylesFromCandidates = async (
  files: readonly StyleCandidateFile[],
  compileStyles: CompileStyles = compile,
): Promise<{ readonly css: string; readonly hash: string }> => {
  const hash = fingerprintFor(files)
  const cached = stylesheetCache.get(hash)
  if (cached !== undefined) return { css: cached, hash }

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
  const css = withoutRootTokens(compiler.build([...tailwindCandidatesFrom(files)]))
  /* The contract is kept by the compiler, not only by a fixture test
     (ledger 273): a sheet that would outrank or recolour the shell never
     ships — the build fails with the reason, the way an unresolved import
     does. */
  const fault = viewSheetFault(css)
  if (fault !== null) throw new Error(`the view's sheet ${fault}`)

  if (stylesheetCache.size >= MAXIMUM_CACHED_STYLESHEETS) {
    const oldest = stylesheetCache.keys().next().value
    if (oldest !== undefined) stylesheetCache.delete(oldest)
  }
  stylesheetCache.set(hash, css)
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
 * What a compiled view sheet may not carry (the ratchet's reader, run on
 * every build): `!important`, an unlayered rule, a rule outranking the
 * shell's width variants without their mark, a `:root` / `:host` block.
 * Null when the sheet keeps the contract.
 */
export const viewSheetFault = (css: string): string | null => {
  if (/!important/.test(css)) return "carries !important (a `!` utility is refused: it would outrank the shell)"
  if (!bracesBalance(css)) return "carries unbalanced braces (the browser would cut the sheet short at the first)"
  for (const rule of rulesOf(css)) {
    if (rule.layer === null) return `carries an unlayered rule \`${rule.selector}\` (it would outrank every layered rule of the shell)`
    if (namesRoot(rule.selector)) return `carries a \`${rule.selector}\` token block (the shell's tokens are the shell's)`
    if (!WIDTH_MARK.test(rule.selector) && compareSpecificity(specificityOf(rule.selector), VARIANT_WEIGHT) >= 0) {
      return `carries \`${rule.selector}\` at specificity (${specificityOf(rule.selector).join(",")}) — at or above the shell's width variants (0,3,0)`
    }
  }
  return null
}

/**
 * A view's sheet never redefines the app's tokens (ledger 188): the compile
 * includes design-system.css for its utilities, but the `:root` / `:host`
 * token blocks Tailwind emits from `@theme` would be ADOPTED document-wide
 * and recolour the whole shell with whatever tend the context was compiled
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

/** Browser-side registration prepended to each context view module. */
export const contextViewStylesSnippet = (css: string, hash: string): string =>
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
