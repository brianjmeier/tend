
import { isRecord } from "./decode";

export const PANTRY_LEASE = "lease";
export const PANTRY_RELEASE = "release";
export const PANTRY_RENEW = "renew";
export const DATABASE_CONFIGURE = "configure";

export type LeaseMode = "shared" | "isolated";

export type Holder = { station: string; sessionId: string; name: string };

export type LeaseAsk = { kind: "supabase"; source: string; mode: LeaseMode; holder: Holder };

export type DatabaseConnect = { apiUrl: string; dbUrl: string; anonKey: string; serviceRoleKey: string };

export type Configured = { file: string; keys: string[] };

export type Leased = { lease: string; instance: string; mode: LeaseMode; connect: DatabaseConnect; configured: Configured };

export type ReleaseAsk = { holder: string } | { lease: string };
export type Released = { released: string[] };

export type RenewAsk = { holders: string[] };
export type Renewed = { renewed: string[] };

export type ConfigureAsk = { lease: string; mode: LeaseMode; holder: Holder; connect: DatabaseConnect };

export type Trouble = "source" | "pantry";

const SOURCE_BROKEN = "Your source is broken: fix it, then ask again; asking again without a fix fails the same way.";
const PANTRY_TROUBLE = "This is Pantry's trouble, not your source's: ask again, and report it if it repeats.";

export const troubleTold = (trouble: Trouble, what: string): string => `${what} ${trouble === "source" ? SOURCE_BROKEN : PANTRY_TROUBLE}`;

export const leaseRequestId = (mode: LeaseMode, sessionId: string): string => `lease-${mode}-${sessionId}`;

export const configureRequestId = (lease: string): string => `configure-${lease}`;

const isWord = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isMode = (value: unknown): value is LeaseMode => value === "shared" || value === "isolated";
const isHolder = (value: unknown): value is Omit<Holder, "name"> & { name?: unknown } => isRecord(value) && isWord(value.station) && isWord(value.sessionId);

export const holderFrom = (value: Omit<Holder, "name"> & { name?: unknown }): Holder =>
	({ station: value.station, sessionId: value.sessionId, name: isWord(value.name) ? value.name : value.sessionId });

export const isConnect = (value: unknown): value is DatabaseConnect =>
	isRecord(value) && isWord(value.apiUrl) && isWord(value.dbUrl) && isWord(value.anonKey) && isWord(value.serviceRoleKey);

const isConfigured = (value: unknown): value is Configured =>
	isRecord(value) && isWord(value.file) && Array.isArray(value.keys) && value.keys.every(isWord);

export const leaseAskOf = (value: unknown): LeaseAsk => {
	if (!isRecord(value) || value.kind !== "supabase" || !isWord(value.source) || !value.source.startsWith("/") || !isMode(value.mode) || !isHolder(value.holder)) {
		throw new Error("Pantry reads a lease as { kind: \"supabase\", source: <absolute path>, mode: shared|isolated, holder }.");
	}
	return { kind: "supabase", source: value.source, mode: value.mode, holder: holderFrom(value.holder) };
};

export const releaseAskOf = (value: unknown): ReleaseAsk => {
	if (isRecord(value) && isWord(value.holder)) return { holder: value.holder };
	if (isRecord(value) && isWord(value.lease)) return { lease: value.lease };
	throw new Error("Pantry reads a release as { holder } or { lease }.");
};

export const renewAskOf = (value: unknown): RenewAsk => {
	if (!isRecord(value) || !Array.isArray(value.holders) || !value.holders.every(isWord)) throw new Error("Pantry reads a renew as { holders: [session ids] }.");
	return { holders: [...value.holders] };
};

export const renewedOf = (value: unknown): Renewed => {
	if (!isRecord(value) || !Array.isArray(value.renewed) || !value.renewed.every(isWord)) throw new Error("Pantry answered a renew without the leases it kept.");
	return { renewed: [...value.renewed] };
};

export const configureAskOf = (value: unknown): ConfigureAsk => {
	if (!isRecord(value) || !isWord(value.lease) || !isMode(value.mode) || !isHolder(value.holder) || !isConnect(value.connect)) throw new Error("Workers reads a configure as { lease, mode, holder, connect }.");
	return { lease: value.lease, mode: value.mode, holder: holderFrom(value.holder), connect: value.connect };
};

export const configuredOf = (value: unknown): Configured => {
	if (!isConfigured(value)) throw new Error("Workers answered a configure without the file and keys it wrote.");
	return { file: value.file, keys: [...value.keys] };
};

export const leasedOf = (value: unknown): Leased => {
	if (!isRecord(value) || !isWord(value.lease) || !isWord(value.instance) || !isMode(value.mode) || !isConnect(value.connect) || !isConfigured(value.configured)) {
		throw new Error("Pantry answered a lease without its database.");
	}
	return { lease: value.lease, instance: value.instance, mode: value.mode, connect: value.connect, configured: value.configured };
};
