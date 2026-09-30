// stable-id.ts — a short id that is the same every time for the same words, so a request retried with the same input reopens the one the daemon already holds instead of asking twice. FNV-1a, 32 bits, base 36: a key, never a secret. No Tend import; nothing here reaches node.

const OFFSET = 0x811c9dc5
const PRIME = 0x01000193

export const stableIdOf = (words: string): string => {
  let hash = OFFSET
  for (const unit of new TextEncoder().encode(words)) hash = Math.imul(hash ^ unit, PRIME) >>> 0
  return hash.toString(36)
}
