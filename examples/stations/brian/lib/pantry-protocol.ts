// pantry-protocol.ts — what Workers and the Pantry station say to each other
// over Tend's durable requests (tend.requests, SDK-08). Workers asks Pantry
// for a database on a Worker's behalf (`lease`), gives it back (`release`),
// and says which holders still stand (`renew`); Pantry asks Workers to point
// the Worker's clone at the database it granted (`configure`). Tend carries
// these and reads none of them. Both stations import this one file.

import { isRecord } from "./decode";

export const PANTRY_LEASE = "lease";
export const PANTRY_RELEASE = "release";
export const PANTRY_RENEW = "renew";
export const DATABASE_CONFIGURE = "configure";

export type LeaseMode = "shared" | "isolated";

/** Who holds a lease: the session the database is for, and the station that asked for it. */
export type Holder = { station: string; sessionId: string };

/** A database for one holder, built from the `supabase/` directory at `source`. */
export type LeaseAsk = { kind: "supabase"; source: string; mode: LeaseMode; holder: Holder };

/** How a clone reaches the database Pantry granted. */
export type DatabaseConnect = { apiUrl: string; dbUrl: string; anonKey: string; serviceRoleKey: string };

/** What the holder's station wrote into its clone. */
export type Configured = { file: string; keys: string[] };

/** Pantry's answer to a lease: the database, and what Workers wrote for it. */
export type Leased = { lease: string; instance: string; mode: LeaseMode; connect: DatabaseConnect; configured: Configured };

export type ReleaseAsk = { holder: string } | { lease: string };
export type Released = { released: string[] };

/** The holders still standing; a lease whose holder is not named is not renewed. */
export type RenewAsk = { holders: string[] };
/** The leases a renew kept; any other lease of the holders it named is gone or going. */
export type Renewed = { renewed: string[] };

export type ConfigureAsk = { lease: string; holder: Holder; connect: DatabaseConnect };

/** One lease request per holder and mode: asking again keeps the place in the queue. */
export const leaseRequestId = (mode: LeaseMode, sessionId: string): string => `lease-${mode}-${sessionId}`;

export const configureRequestId = (lease: string): string => `configure-${lease}`;

const isWord = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isMode = (value: unknown): value is LeaseMode => value === "shared" || value === "isolated";
const isHolder = (value: unknown): value is Holder => isRecord(value) && isWord(value.station) && isWord(value.sessionId);

export const isConnect = (value: unknown): value is DatabaseConnect =>
	isRecord(value) && isWord(value.apiUrl) && isWord(value.dbUrl) && isWord(value.anonKey) && isWord(value.serviceRoleKey);

const isConfigured = (value: unknown): value is Configured =>
	isRecord(value) && isWord(value.file) && Array.isArray(value.keys) && value.keys.every(isWord);

export const leaseAskOf = (value: unknown): LeaseAsk => {
	if (!isRecord(value) || value.kind !== "supabase" || !isWord(value.source) || !value.source.startsWith("/") || !isMode(value.mode) || !isHolder(value.holder)) {
		throw new Error("Pantry reads a lease as { kind: \"supabase\", source: <absolute path>, mode: shared|isolated, holder }.");
	}
	return { kind: "supabase", source: value.source, mode: value.mode, holder: { station: value.holder.station, sessionId: value.holder.sessionId } };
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
	if (!isRecord(value) || !isWord(value.lease) || !isHolder(value.holder) || !isConnect(value.connect)) throw new Error("Workers reads a configure as { lease, holder, connect }.");
	return { lease: value.lease, holder: value.holder, connect: value.connect };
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
