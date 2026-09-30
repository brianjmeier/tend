/**
 * The phone app as the gateway serves it: a static bundle, addressed by
 * request path, from one of two places — a directory (a daemon run from
 * source, `TEND_MOBILE_APP_DIR`) or the files built into this executable
 * (`phone-app.embedded.ts`, generated at sidecar build time). Either way
 * `/` is `index.html`, hashed assets are immutable, and the index is never
 * cached — the app a phone opens is always the daemon's own build.
 */

import { realpath, stat } from "node:fs/promises"
import { extname, join, resolve, sep } from "node:path"
import { brotliDecompressSync } from "node:zlib"

export type PhoneAppFile = {
  readonly body: Blob
  readonly contentType: string
  readonly cacheControl: string
  /** The page's Content-Security-Policy; only a page carries one. */
  readonly contentSecurityPolicy?: string
}

/**
 * The phone page's Content-Security-Policy: the desktop window's
 * (`native/tend-shell/tauri.conf.json`), with the daemon that served the
 * page in place of Tauri's IPC. Scripts, styles, images and fonts come
 * only from the page's own origin (a `data:` image or font, an inline
 * style, a `blob:` module for a station view), and the page connects
 * only back to where it came from.
 *
 * This is what stands between a board's diagram and the network on a
 * phone or an iPad (BD-53): Mermaid draws in the live document before
 * `cleanMermaidSvg` sees the drawing, and a source can name an outside
 * image (a flowchart's `img:`) or an outside paint (`fill:url(https://…)`)
 * that the browser would fetch as it lays the drawing out. Under this
 * policy the browser refuses the load, and nothing leaves the page.
 */
export const PHONE_PAGE_CSP =
  "default-src 'self'; script-src 'self' blob:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'"

export type PhoneAppFiles = {
  /** The file behind a request path, or undefined for none. */
  file(pathname: string): Promise<PhoneAppFile | undefined>
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
}

export const contentTypeFor = (pathname: string): string =>
  CONTENT_TYPES[extname(pathname).toLowerCase()] ?? "application/octet-stream"

/** Vite's hashed assets live under `/assets/` and may be cached forever;
 *  everything else — the index, the manifest, icons — is re-asked. */
const cacheControlFor = (pathname: string): string =>
  pathname.startsWith("/assets/")
    ? "public, max-age=31536000, immutable"
    : "no-store"

/** `/` is the index; a path must be plain — no dot segments, no scheme. */
export const normalizePhoneAppPath = (pathname: string): string | undefined => {
  const path = pathname === "/" ? "/index.html" : pathname
  if (!path.startsWith("/") || path.includes("\0")) return undefined
  const segments = path.slice(1).split("/")
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return undefined
  }
  return path
}

/** A served file: the body with the headers its path decides. */
const fileAt = (path: string, body: Blob): PhoneAppFile => {
  const contentType = contentTypeFor(path)
  return {
    body,
    contentType,
    cacheControl: cacheControlFor(path),
    ...(contentType.startsWith("text/html") ? { contentSecurityPolicy: PHONE_PAGE_CSP } : {}),
  }
}

export const phoneAppFromEmbedded = (
  entries: Readonly<Record<string, string>>,
): PhoneAppFiles | undefined => {
  if (!Object.hasOwn(entries, "/index.html")) return undefined
  return {
    file: async (pathname) => {
      const path = normalizePhoneAppPath(pathname)
      if (path === undefined || !Object.hasOwn(entries, path)) return undefined
      const bytes = Uint8Array.from(
        brotliDecompressSync(Buffer.from(entries[path]!, "base64")),
      )
      return fileAt(path, new Blob([bytes]))
    },
  }
}

export const phoneAppFromDirectory = (directory: string): PhoneAppFiles => {
  const root = resolve(directory)
  /* The directory's real path is a constant of the source, resolved once. */
  let realRootOnce: Promise<string> | undefined
  const realRootOf = (): Promise<string> => (realRootOnce ??= realpath(root))
  return {
    file: async (pathname) => {
      const path = normalizePhoneAppPath(pathname)
      if (path === undefined) return undefined
      const candidate = join(root, ...path.slice(1).split("/"))
      try {
        /* Symlinks out of the directory are not the app. */
        const [real, realRoot] = await Promise.all([realpath(candidate), realRootOf()])
        if (real !== realRoot && !real.startsWith(`${realRoot}${sep}`)) {
          return undefined
        }
        if (!(await stat(real)).isFile()) return undefined
      } catch {
        return undefined
      }
      return fileAt(path, Bun.file(candidate))
    },
  }
}

/** What the sidecar serves: the directory the environment names, else the
 *  embedded build, else nothing (the arm answers with a sentence). */
export const resolvePhoneApp = (options: {
  env: Readonly<Record<string, string | undefined>>
  embedded: Readonly<Record<string, string>>
}): PhoneAppFiles | undefined => {
  const directory = options.env.TEND_MOBILE_APP_DIR
  if (directory !== undefined && directory.length > 0) {
    return phoneAppFromDirectory(directory)
  }
  return phoneAppFromEmbedded(options.embedded)
}
