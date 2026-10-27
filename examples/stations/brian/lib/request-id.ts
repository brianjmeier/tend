const MAX = 128;
const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK = 0xffffffffffffffffn;

const fnv64 = (text: string): string => {
	let hash = FNV_OFFSET;
	for (const byte of new TextEncoder().encode(text)) hash = ((hash ^ BigInt(byte)) * FNV_PRIME) & MASK;
	return hash.toString(16).padStart(16, "0");
};

export const requestIdFrom = (...parts: readonly (string | number)[]): string => {
	const joined = parts.join("-");
	const safe = joined.replace(/[^A-Za-z0-9._-]/g, "-");
	if (safe.length <= MAX) return safe;
	const hash = fnv64(joined);
	return `${safe.slice(0, MAX - hash.length - 1)}-${hash}`;
};
