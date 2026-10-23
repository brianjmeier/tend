/** Pi's startup model refresh, as Tend's Pi extension reports it when a
 *  provider's listing could not be fetched and its cache stood in. */
export type ModelListingReport = {
  readonly failed: readonly { readonly provider: string; readonly error: string; readonly checkedAt: number | null }[]
}

export const MODEL_LISTING_STATUS_KEY = "tend:model-listing"

const isInstant = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0

export const modelListingOf = (text: unknown): ModelListingReport | null => {
  if (typeof text !== "string") return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  const failed = typeof parsed === "object" && parsed !== null ? (parsed as { failed?: unknown }).failed : undefined
  if (!Array.isArray(failed) || failed.length === 0 || failed.length > 64) return null
  const rows = failed.flatMap((raw: unknown) => {
    const row = typeof raw === "object" && raw !== null ? raw as { provider?: unknown; error?: unknown; checkedAt?: unknown } : {}
    if (typeof row.provider !== "string" || row.provider === "" || row.provider.length > 64 || typeof row.error !== "string") return []
    return [{ provider: row.provider, error: row.error.slice(0, 500), checkedAt: isInstant(row.checkedAt) ? row.checkedAt : null }]
  })
  return rows.length === 0 ? null : { failed: rows }
}
