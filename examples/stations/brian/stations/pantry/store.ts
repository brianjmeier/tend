
import { join } from "node:path";

import { isRecord } from "./lib/decode";
import { holderFrom } from "./lib/pantry-protocol";
import { ensurePrivateDirectory, readPrivateJson, writePrivateJson } from "./lib/private-state";
import { EMPTY_POOL, LEDGER_FROM_BEFORE_DATES, type Instance, type Lease, type PoolState, type PoolStore } from "./pool";
import type { PantryEvent } from "./view";

const FILE = "pool.json";
const MAX_BYTES = 1024 * 1024;
const KEEP = "It is the record of the databases Pantry holds and of the data they keep: if it is moved aside, Pantry starts a new record and leaves every database folder the old one named where it is, data and all.";
const UNREADABLE = `Pantry's pool.json is not a private file this user owns; make it yours with mode 600. ${KEEP}`;
const SHAPE = `Pantry's pool.json does not read as Pantry's record; fix it. ${KEEP}`;

const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";
const isMode = (value: unknown): boolean => value === "shared" || value === "isolated";
const isState = (value: unknown): boolean => value === "preparing" || value === "starting" || value === "ready" || value === "stopped" || value === "failed" || value === "removing";

const isInstance = (value: unknown): value is Instance =>
	isRecord(value) && isWord(value.id) && isWord(value.digest) && isMode(value.mode) && Number.isSafeInteger(value.block) &&
	isWord(value.workdir) && isState(value.state) && typeof value.dirty === "boolean" && isWord(value.createdAt);

const isStoredLease = (value: unknown): value is Omit<Lease, "holder"> & { holder: Omit<Lease["holder"], "name"> & { name?: unknown } } =>
	isRecord(value) && isWord(value.id) && isWord(value.instance) && isMode(value.mode) && isRecord(value.holder) &&
	isWord(value.holder.station) && isWord(value.holder.sessionId) && isWord(value.grantedAt) && isWord(value.renewedAt);

const isEvent = (value: unknown): value is PantryEvent => isRecord(value) && isWord(value.at) && typeof value.text === "string";

export const poolStateOf = (value: unknown): PoolState => {
	if (!isRecord(value) || !Array.isArray(value.instances) || !Array.isArray(value.leases) || !Array.isArray(value.events)) throw new Error(SHAPE);
	if (!value.instances.every(isInstance) || !value.leases.every(isStoredLease) || !value.events.every(isEvent)) throw new Error(SHAPE);
	const since = value.since === undefined ? LEDGER_FROM_BEFORE_DATES : value.since;
	if (!isWord(since)) throw new Error(SHAPE);
	return { since, instances: value.instances, leases: value.leases.map((lease) => ({ ...lease, holder: holderFrom(lease.holder) })), events: value.events };
};

export const createPoolStore = (directory: string): PoolStore => ({
	read: async () => {
		const raw = await readPrivateJson(join(directory, FILE), { maxBytes: MAX_BYTES, stateError: UNREADABLE, shapeError: SHAPE });
		return raw === undefined ? EMPTY_POOL : poolStateOf(raw);
	},
	write: async (state) => {
		const owned = await ensurePrivateDirectory(directory, UNREADABLE);
		await writePrivateJson(owned, FILE, state);
	},
});
