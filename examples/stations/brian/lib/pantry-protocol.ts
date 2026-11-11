
import { isRecord } from "./decode";

export const PANTRY_LEASE = "lease";
export const PANTRY_RELEASE = "release";
export const PANTRY_RENEW = "renew";
export const DATABASE_CONFIGURE = "configure";
export const DATABASE_LOST = "database-lost";

export type LeaseMode = "shared" | "isolated";

export type Holder = { station: string; sessionId: string; name: string };

export const NEEDS = ["db", "auth", "full"] as const;
export type Need = typeof NEEDS[number];

export const covers = (offered: Need, asked: Need): boolean => NEEDS.indexOf(offered) >= NEEDS.indexOf(asked);

export const MAIN_SLOT = "main";
export const MAX_SLOTS = 3;
export const isSlot = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9-]{1,24}$/.test(value);

export type StorageAdvertise = { service: string; command: string[] };
export type StorageCompanion = { compose: string; service: string; port: number; advertise?: StorageAdvertise };

export type LeaseAsk = { kind: "supabase"; source: string; mode: LeaseMode; needs: Need; slot: string; fresh: boolean; holder: Holder; storage: StorageCompanion | null };

export type DatabaseConnect =
	| { needs: "db"; dbUrl: string }
	| { needs: "auth" | "full"; dbUrl: string; apiUrl: string; anonKey: string; serviceRoleKey: string; storageUrl?: string };

export type Configured = { file: string; keys: string[] };

export type Leased = { lease: string; instance: string; mode: LeaseMode; needs: Need; connect: DatabaseConnect; configured: Configured | null };

export type ReleaseAsk = { holder: string } | { holder: string; slot: string } | { lease: string };
export type Released = { released: string[] };

export type RenewAsk = { holders: string[]; paused: string[]; pausedSince: Record<string, string>; names: Record<string, string> | null; idle: string[] };
export type Renewed = { renewed: string[] };

export type ConfigureAsk = { lease: string; mode: LeaseMode; holder: Holder; connect: DatabaseConnect };

export type LostNotice = { lease: string; holder: Holder; port: number; why: string };

export type Trouble = "source" | "pantry";

const SOURCE_BROKEN = "Your source is broken: fix it, then ask again; asking again without a fix fails the same way.";
const PANTRY_TROUBLE = "This is Pantry's trouble, not your source's: ask again, and report it if it repeats.";

export const troubleTold = (trouble: Trouble, what: string): string => `${what} ${trouble === "source" ? SOURCE_BROKEN : PANTRY_TROUBLE}`;

export const leaseRequestId = (mode: LeaseMode, sessionId: string, slot: string = MAIN_SLOT): string =>
	slot === MAIN_SLOT ? `lease-${mode}-${sessionId}` : `lease-${mode}-${sessionId}-${slot}`;

export const configureRequestId = (lease: string): string => `configure-${lease}`;

export const lostRequestId = (lease: string): string => `lost-${lease}`;

const isWord = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isMode = (value: unknown): value is LeaseMode => value === "shared" || value === "isolated";
export const isNeed = (value: unknown): value is Need => NEEDS.some((need) => need === value);
const isHolder = (value: unknown): value is Omit<Holder, "name"> & { name?: unknown } => isRecord(value) && isWord(value.station) && isWord(value.sessionId);

export const holderFrom = (value: Omit<Holder, "name"> & { name?: unknown }): Holder =>
	({ station: value.station, sessionId: value.sessionId, name: isWord(value.name) ? value.name : value.sessionId });

export const isConnect = (value: unknown): value is DatabaseConnect =>
	isRecord(value) && isWord(value.dbUrl) &&
	(value.needs === "db" || ((value.needs === "auth" || value.needs === "full") && isWord(value.apiUrl) && isWord(value.anonKey) && isWord(value.serviceRoleKey) && (value.storageUrl === undefined || isWord(value.storageUrl))));

export const storedConnectOf = (value: unknown): DatabaseConnect | null => {
	if (isConnect(value)) return value;
	const before = isRecord(value) && value.needs === undefined ? { ...value, needs: "full" } : null;
	return isConnect(before) ? before : null;
};

export const isSameConnect = (held: DatabaseConnect, asked: DatabaseConnect): boolean =>
	held.needs === "db" || asked.needs === "db"
		? held.needs === asked.needs && held.dbUrl === asked.dbUrl
		: held.needs === asked.needs && held.dbUrl === asked.dbUrl && held.apiUrl === asked.apiUrl && held.anonKey === asked.anonKey && held.serviceRoleKey === asked.serviceRoleKey && held.storageUrl === asked.storageUrl;

export const apiOf = (connect: DatabaseConnect): string | null => (connect.needs === "db" ? null : connect.apiUrl);

const isConfigured = (value: unknown): value is Configured =>
	isRecord(value) && isWord(value.file) && Array.isArray(value.keys) && value.keys.every(isWord);

const isAdvertise = (value: unknown): value is StorageAdvertise =>
	isRecord(value) && isWord(value.service) && Array.isArray(value.command) && value.command.length > 0 && value.command.every((part) => typeof part === "string");

export const isCompanion = (value: unknown): value is StorageCompanion =>
	isRecord(value) && isWord(value.compose) && value.compose.startsWith("/") && isWord(value.service) && Number.isSafeInteger(value.port) && Number(value.port) > 0 && Number(value.port) < 65_536 && (value.advertise === undefined || (isAdvertise(value.advertise) && value.advertise.service !== value.service));

export const leaseAskOf = (value: unknown): LeaseAsk => {
	const slot = isRecord(value) && value.slot !== undefined ? value.slot : MAIN_SLOT;
	const fresh = isRecord(value) && value.fresh !== undefined ? value.fresh : false;
	const storage = isRecord(value) && value.storage !== undefined ? value.storage : null;
	if (!isRecord(value) || value.kind !== "supabase" || !isWord(value.source) || !value.source.startsWith("/") || !isMode(value.mode) || !isNeed(value.needs) || !isSlot(slot) || typeof fresh !== "boolean" || !isHolder(value.holder) || !(storage === null || isCompanion(storage))) {
		throw new Error("Pantry reads a lease as { kind: \"supabase\", source: <absolute path>, mode: shared|isolated, needs: db|auth|full, slot?: a-z0-9-, fresh?: boolean, holder, storage?: { compose: <absolute path>, service, port, advertise?: { service, command: [{url}|{host}|text] } } }.");
	}
	return { kind: "supabase", source: value.source, mode: value.mode, needs: value.needs, slot, fresh, holder: holderFrom(value.holder), storage };
};

export const releaseAskOf = (value: unknown): ReleaseAsk => {
	if (isRecord(value) && isWord(value.holder) && isSlot(value.slot)) return { holder: value.holder, slot: value.slot };
	if (isRecord(value) && isWord(value.holder) && value.slot === undefined) return { holder: value.holder };
	if (isRecord(value) && isWord(value.lease)) return { lease: value.lease };
	throw new Error("Pantry reads a release as { holder }, { holder, slot } or { lease }.");
};

const isNames = (value: unknown): value is Record<string, string> => isRecord(value) && Object.values(value).every(isWord);

const isSince = (value: unknown): value is Record<string, string> => isRecord(value) && Object.values(value).every((at) => typeof at === "string" && !Number.isNaN(Date.parse(at)));

export const renewAskOf = (value: unknown): RenewAsk => {
	const paused = isRecord(value) && value.paused !== undefined ? value.paused : [];
	const names = isRecord(value) && value.names !== undefined ? value.names : null;
	const pausedSince = isRecord(value) && value.pausedSince !== undefined ? value.pausedSince : {};
	const idle = isRecord(value) && value.idle !== undefined ? value.idle : [];
	if (!isRecord(value) || !Array.isArray(value.holders) || !value.holders.every(isWord) || !Array.isArray(paused) || !paused.every(isWord) || !(names === null || isNames(names)) || !isSince(pausedSince) || !Array.isArray(idle) || !idle.every(isWord)) {
		throw new Error("Pantry reads a renew as { holders: [session ids], paused?: [session ids], pausedSince?: { session id: ISO time it rested from }, names?: { session id: its name }, idle?: [session ids of holders at rest with no background tasks or monitors] }.");
	}
	return { holders: [...value.holders], paused: [...paused], pausedSince: { ...pausedSince }, names: names === null ? null : { ...names }, idle: [...idle] };
};

export const renewedOf = (value: unknown): Renewed => {
	if (!isRecord(value) || !Array.isArray(value.renewed) || !value.renewed.every(isWord)) throw new Error("Pantry answered a renew without the leases it kept.");
	return { renewed: [...value.renewed] };
};

export const configureAskOf = (value: unknown): ConfigureAsk => {
	if (!isRecord(value) || !isWord(value.lease) || !isMode(value.mode) || !isHolder(value.holder) || !isConnect(value.connect)) throw new Error("Workers reads a configure as { lease, mode, holder, connect }.");
	return { lease: value.lease, mode: value.mode, holder: holderFrom(value.holder), connect: value.connect };
};

export const lostNoticeOf = (value: unknown): LostNotice => {
	if (!isRecord(value) || !isWord(value.lease) || !isHolder(value.holder) || typeof value.port !== "number" || !Number.isSafeInteger(value.port) || !isWord(value.why)) throw new Error("Workers reads a lost database as { lease, holder, port, why }.");
	return { lease: value.lease, holder: holderFrom(value.holder), port: value.port, why: value.why };
};

export const configuredOf = (value: unknown): Configured => {
	if (!isConfigured(value)) throw new Error("Workers answered a configure without the file and keys it wrote.");
	return { file: value.file, keys: [...value.keys] };
};

export const leasedOf = (value: unknown): Leased => {
	if (!isRecord(value) || !isWord(value.lease) || !isWord(value.instance) || !isMode(value.mode) || !isNeed(value.needs) || !isConnect(value.connect) || !(value.configured === null || isConfigured(value.configured))) {
		throw new Error("Pantry answered a lease without its database.");
	}
	return { lease: value.lease, instance: value.instance, mode: value.mode, needs: value.needs, connect: value.connect, configured: value.configured };
};
