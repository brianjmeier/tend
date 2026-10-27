import { readFile } from "node:fs/promises"

import { decodePageName, decodeStoredFilter, type StoredFilter } from "../../../../packages/protocol/src/page-filters"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { createDurableDocument } from "./durable-document"
import { writeOwnerFile } from "./owner-file"

export const PAGE_FILTERS_MAX_PAGES = 256

const VERSION = 1

export type PageFiltersFiles = {
  readonly read: (path: string) => Promise<string | null>
  readonly write: (path: string, text: string) => Promise<void>
}

export const nodePageFiltersFiles: PageFiltersFiles = {
  read: (path) => readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null
    throw error
  }),
  write: (path, text) => writeOwnerFile(path, text, 0o600),
}

export type PageFilters = {
  readonly read: (page: string) => StoredFilter | null
  readonly write: (page: string, stored: StoredFilter) => Promise<void>
  readonly close: () => Promise<void>
}

type Pages = ReadonlyMap<string, StoredFilter>

class PageFiltersUnreadable extends Error {}

const refuseAt = (path: string) => (detail: string): never => {
  throw new PageFiltersUnreadable(`The saved page filters at ${path} do not read: ${detail}`)
}

const decodePages = (text: string, path: string): Pages => {
  const refuse = refuseAt(path)
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return refuse("it is not JSON.")
  }
  if (typeof raw !== "object" || raw === null || (raw as { version?: unknown }).version !== VERSION) return refuse(`it is not version ${VERSION}.`)
  const pages = (raw as { pages?: unknown }).pages
  if (typeof pages !== "object" || pages === null || Array.isArray(pages)) return refuse("it holds no pages.")
  return new Map(Object.entries(pages).map(([page, stored]) => [decodePageName(page, refuse), decodeStoredFilter(stored, page, refuse)]))
}

const encodePages = (pages: Pages): string =>
  `${JSON.stringify({ version: VERSION, pages: Object.fromEntries(pages) }, null, 2)}\n`

export const openPageFilters = async (options: { readonly path: string; readonly files: PageFiltersFiles; readonly scope: DaemonScope }): Promise<PageFilters> => {
  const { path, files } = options
  let unreadable: string | null = null
  let initial: Pages = new Map()
  const text = await files.read(path)
  if (text !== null) {
    try {
      initial = decodePages(text, path)
    } catch (error) {
      if (!(error instanceof PageFiltersUnreadable)) throw error
      unreadable = error.message
    }
  }
  const document = createDurableDocument<Pages>({ scope: options.scope, initial, save: (next) => files.write(path, encodePages(next)) })
  const readable = (): void => {
    if (unreadable !== null) throw new Error(`${unreadable} Move it aside to start over; Tend leaves it as it is.`)
  }
  return {
    read: (page) => {
      readable()
      return document.current().get(page) ?? null
    },
    write: async (page, stored) => {
      readable()
      await document.update((current) => {
        if (!current.has(page) && current.size >= PAGE_FILTERS_MAX_PAGES) throw new Error(`Tend keeps the filters of at most ${PAGE_FILTERS_MAX_PAGES} pages.`)
        return new Map(current).set(page, stored)
      })
    },
    close: () => document.close(),
  }
}
