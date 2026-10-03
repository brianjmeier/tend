
const OFFSET = 0x811c9dc5
const PRIME = 0x01000193

export const stableIdOf = (words: string): string => {
  let hash = OFFSET
  for (const unit of new TextEncoder().encode(words)) hash = Math.imul(hash ^ unit, PRIME) >>> 0
  return hash.toString(36)
}
