/// <reference path="./css-text.d.ts" />

import { createHash } from "node:crypto"
import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { extname, relative, resolve, sep } from "node:path"
import { compile } from "tailwindcss"
import themeCss from "tailwindcss/theme.css" with { type: "text" }
import utilitiesCss from "tailwindcss/utilities.css" with { type: "text" }

import designSystemCss from "../ui/src/design-system.css" with { type: "text" }

import { sharedUiProbeRootsFor } from "./context-view"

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

const tailwindCandidatesFrom = (
  files: readonly StyleCandidateFile[],
): readonly string[] => {
  const candidates = new Set<string>()
  for (const { content } of files) {
    let token = ""
    let brackets = 0
    const flush = () => {
      if (token.length > 0) candidates.add(token)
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
  const hash = fingerprintFor(files)
  const cached = stylesheetCache.get(hash)
  if (cached !== undefined) return { css: cached, hash }

  const input = [themeText, utilitiesText, designSystemText].join("\n")
  const compiler = await compileStyles(input, { base: "." })
  const css = withoutRootTokens(compiler.build([...tailwindCandidatesFrom(files)]))

  if (stylesheetCache.size >= MAXIMUM_CACHED_STYLESHEETS) {
    const oldest = stylesheetCache.keys().next().value
    if (oldest !== undefined) stylesheetCache.delete(oldest)
  }
  stylesheetCache.set(hash, css)
  return { css, hash }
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
    const open = css.indexOf("{", index)
    if (open === -1) {
      out += css.slice(index)
      break
    }
    const selector = css.slice(index, open)
    const close = matchingBrace(css, open)
    /* The run may open with the closing braces of what came before; the
       selector proper starts after the last of them. */
    const head = selector.slice(selector.lastIndexOf("}") + 1)
    if (/(^|[\s,])(:root|:host)\b/.test(head)) {
      out += selector.slice(0, selector.lastIndexOf("}") + 1)
      index = close + 1
      continue
    }
    /* An at-rule block (@layer, @media) is walked inside, not skipped. */
    if (/^\s*@(layer|media|supports|container)\b/.test(head)) {
      out += css.slice(index, open + 1)
      index = open + 1
      continue
    }
    out += css.slice(index, close + 1)
    index = close + 1
  }
  return out
}

/** The closing brace of the block opening at `open`; braces inside quoted
 *  strings (`content: "{"`) and comments do not count. */
const matchingBrace = (css: string, open: number): number => {
  let depth = 0
  for (let at = open; at < css.length; at += 1) {
    const character = css[at]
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
