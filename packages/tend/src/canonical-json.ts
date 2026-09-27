/** Stable bytes for comparing two JSON inputs across independently decoded
 * action calls. Property order does not carry meaning; array order does. */
export const canonicalJson = (value: unknown): string => {
  const ordered = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(ordered)
    if (item !== null && typeof item === "object") {
      return Object.fromEntries(Object.keys(item).sort().map((key) => [key, ordered((item as Record<string, unknown>)[key])]))
    }
    return item
  }
  return JSON.stringify(ordered(JSON.parse(JSON.stringify(value))))
}
