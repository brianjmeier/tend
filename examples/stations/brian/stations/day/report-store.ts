/** Private, atomic persistence for Day's report claims and drafts. The claim
 * is saved before a sweep is started, then the completed draft is saved whole. */
import { join } from "node:path"

import { ensurePrivateDirectory, readPrivateJson, stateRoot, writePrivateJson } from "./lib/private-state"
import { decodeReportBook, EMPTY_REPORT_BOOK, encodeReportBook, type ReportBook } from "./report"

const FILE = "reports.json"
const PRIVATE = "Day's report root is not private owned state."
const SHAPE = "Day's report book is malformed."
const MAX_BYTES = 16 * 1_048_576

export const dayReportRoot = (environment: Readonly<Record<string, string | undefined>> = process.env, namespace = "day"): string =>
  stateRoot(environment, namespace)

export const readReportBook = async (root: string): Promise<ReportBook> => {
  const directory = await ensurePrivateDirectory(root, PRIVATE)
  const value = await readPrivateJson(join(directory, FILE), { maxBytes: MAX_BYTES, stateError: PRIVATE, shapeError: SHAPE })
  return value === undefined ? EMPTY_REPORT_BOOK : decodeReportBook(value)
}

export const saveReportBook = async (root: string, book: ReportBook): Promise<void> => {
  const directory = await ensurePrivateDirectory(root, PRIVATE)
  const written = encodeReportBook(book)
  if (Buffer.byteLength(JSON.stringify(written)) + 1 > MAX_BYTES) throw new Error("Day's report book exceeds 16 MiB.")
  await writePrivateJson(directory, FILE, written)
}
