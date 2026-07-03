// fnv-core.mjs — the ONE JS implementation of both FNV-1a widths
// (reimagine-tend slice 14, the dedupe's minimum viable cut). Plain .mjs so
// the bun-bundled extension (tend-store.ts) and plain Node (tend-runtime.mjs,
// review-diff-preview.mjs) share the exact same functions; the golden-vector
// fixture (src/fnv-golden-vectors.json) locks both against the Rust copies.
// Buffer-free on purpose: TextEncoder keeps it webview-safe.

const ENCODER = new TextEncoder();

/** FNV-1a 32-bit over UTF-8 bytes, lowercase hex (no padding — legacy shape). */
export function fnv32Hex(value) {
	let hash = 2166136261;
	for (const byte of ENCODER.encode(String(value))) {
		hash ^= byte;
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0).toString(16);
}

/** FNV-1a 64-bit over UTF-8 bytes, 16-digit zero-padded lowercase hex. */
export function fnv64Hex(value) {
	let hash = 0xcbf29ce484222325n;
	for (const byte of ENCODER.encode(String(value))) {
		hash ^= BigInt(byte);
		hash = BigInt.asUintN(64, hash * 0x100000001b3n);
	}
	return hash.toString(16).padStart(16, "0");
}
