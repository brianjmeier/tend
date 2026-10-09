
import { realpath, stat } from "node:fs/promises"
import { extname, join, resolve, sep } from "node:path"
import { brotliDecompressSync } from "node:zlib"

import { PAGE_BRIDGE_SCRIPT_SOURCE } from "../../../../packages/boards/src/page-policy"

export type PhoneAppFile = {
  readonly body: Blob
  readonly contentType: string
  readonly cacheControl: string
  readonly contentSecurityPolicy?: string
}

export const PHONE_PAGE_CSP =
  `default-src 'self'; script-src 'self' blob: ${PAGE_BRIDGE_SCRIPT_SOURCE}; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'`

export type PhoneAppFiles = {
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

const cacheControlFor = (pathname: string): string =>
  pathname.startsWith("/assets/")
    ? "public, max-age=31536000, immutable"
    : "no-store"

export const normalizePhoneAppPath = (pathname: string): string | undefined => {
  const path = pathname === "/" ? "/index.html" : pathname
  if (!path.startsWith("/") || path.includes("\0")) return undefined
  const segments = path.slice(1).split("/")
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return undefined
  }
  return path
}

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
  let realRootOnce: Promise<string> | undefined
  const realRootOf = (): Promise<string> => (realRootOnce ??= realpath(root))
  return {
    file: async (pathname) => {
      const path = normalizePhoneAppPath(pathname)
      if (path === undefined) return undefined
      const candidate = join(root, ...path.slice(1).split("/"))
      try {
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
