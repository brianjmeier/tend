import { base32Of } from "./keys";

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
  );
};

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const LOW_64 = (1n << 64n) - 1n;

export const MARK_LETTERS = 13;

const fnv = (bytes: Uint8Array): Uint8Array => {
  let hash = FNV_OFFSET;
  for (const byte of bytes) hash = ((hash ^ BigInt(byte)) * FNV_PRIME) & LOW_64;
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, hash);
  return out;
};

export const markOf = (value: unknown): string =>
  base32Of(
    fnv(new TextEncoder().encode(JSON.stringify(canonical(value)))),
  ).slice(0, MARK_LETTERS);
