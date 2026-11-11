
import { join } from "node:path";

import { isRecord } from "./lib/decode";
import { holderFrom, isCompanion, isNeed, MAIN_SLOT, storedConnectOf, type Need } from "./lib/pantry-protocol";
import { ensurePrivateDirectory, readPrivateJson, writePrivateJson } from "./lib/private-state";
import type { Golden } from "./golden";
import { EMPTY_POOL, KEPT_FROM_THE_START, type Instance, type Lease, type PoolState, type PoolStore } from "./pool";
import type { PantryEvent } from "./view";

const FILE = "pool.json";
const MAX_BYTES = 1024 * 1024;
const KEEP = "It is the record of the databases Pantry holds and of the data they keep: if it is moved aside, Pantry starts a new record and leaves every database folder the old one named where it is, data and all.";
const UNREADABLE = `Pantry's pool.json is not a private file this user owns; make it yours with mode 600. ${KEEP}`;
const SHAPE = `Pantry's pool.json does not read as Pantry's record; fix it. ${KEEP}`;

const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";
const isMode = (value: unknown): boolean => value === "shared" || value === "isolated";
const isState = (value: unknown): boolean => value === "preparing" || value === "starting" || value === "ready" || value === "stopped" || value === "failed" || value === "removing";

type Written = "this build" | "before goldens";

const needsOf = (value: unknown, written: Written): Need => {
	const needs = written === "before goldens" && value === undefined ? "full" : value;
	if (!isNeed(needs)) throw new Error(SHAPE);
	return needs;
};

const goldenNamedOf = (value: unknown, written: Written): string | null => {
	const golden = written === "before goldens" ? null : value;
	if (golden !== null && !isWord(golden)) throw new Error(SHAPE);
	return golden;
};

const instanceOf = (written: Written) => (value: unknown): Instance => {
	if (!isRecord(value) || !isWord(value.id) || !isWord(value.digest) || !isMode(value.mode) || !Number.isSafeInteger(value.block) ||
		!isWord(value.workdir) || !isState(value.state) || typeof value.dirty !== "boolean" || !isWord(value.createdAt)) throw new Error(SHAPE);
	const connect = value.connect === undefined ? undefined : storedConnectOf(value.connect);
	if (connect === null) throw new Error(SHAPE);
	const storage = value.storage ?? null;
	if (storage !== null && !isCompanion(storage)) throw new Error(SHAPE);
	const { connect: _stored, ...rest } = value;
	return { ...rest, storage, golden: goldenNamedOf(value.golden, written), needs: needsOf(value.needs, written), ...(connect === undefined ? {} : { connect }) } as Instance;
};

const leaseOf = (written: Written) => (value: unknown): Lease => {
	if (!isRecord(value) || !isWord(value.id) || !isWord(value.instance) || !isMode(value.mode) || !isRecord(value.holder) ||
		!isWord(value.holder.station) || !isWord(value.holder.sessionId) || !isWord(value.grantedAt) || !isWord(value.renewedAt)) throw new Error(SHAPE);
	const holder = holderFrom({ ...value.holder, station: value.holder.station, sessionId: value.holder.sessionId });
	return { ...value, needs: needsOf(value.needs, written), slot: isWord(value.slot) ? value.slot : MAIN_SLOT, pausedAt: isWord(value.pausedAt) ? value.pausedAt : null, missingSince: isWord(value.missingSince) ? value.missingSince : null, kept: value.kept === true, idleSince: isWord(value.idleSince) ? value.idleSince : null, lastUsedAt: isWord(value.lastUsedAt) ? value.lastUsedAt : value.renewedAt, holder } as Lease;
};

const isGoldenRecord = (value: Record<string, unknown>): boolean =>
	isWord(value.key) && isWord(value.digest) && isWord(value.cli) && isWord(value.workdir) && isWord(value.createdAt) && isWord(value.lastUsedAt);

const isGoldenState = (value: Record<string, unknown>): boolean =>
	(value.state === "building" && Number.isSafeInteger(value.block)) ||
	(value.state === "ready" && isWord(value.image) && isWord(value.builtAt)) ||
	(value.state === "failed" && (value.trouble === "source" || value.trouble === "pantry") && isWord(value.error)) ||
	value.state === "removing";

const goldenOf = (value: unknown): Golden => {
	if (!isRecord(value) || !isGoldenRecord(value) || !isGoldenState(value)) throw new Error(SHAPE);
	return value as Golden;
};

const cutOver = (instances: Instance[], leases: readonly Lease[]): Instance[] => {
	const isIdle = (instance: Instance): boolean => !leases.some((lease) => lease.instance === instance.id);
	const givesUpData = (instance: Instance): boolean => isIdle(instance) && (instance.state === "stopped" || instance.state === "ready");
	return instances.map((instance) => (givesUpData(instance) ? { ...instance, state: "removing" } : instance));
};

const isEvent = (value: unknown): value is PantryEvent => isRecord(value) && isWord(value.at) && typeof value.text === "string";

export const poolStateOf = (value: unknown): PoolState => {
	if (!isRecord(value) || !Array.isArray(value.instances) || !Array.isArray(value.leases) || !Array.isArray(value.events)) throw new Error(SHAPE);
	if (!value.events.every(isEvent)) throw new Error(SHAPE);
	const since = value.since === undefined ? KEPT_FROM_THE_START : value.since;
	if (!isWord(since)) throw new Error(SHAPE);
	const written: Written = value.goldens === undefined ? "before goldens" : "this build";
	const goldens = value.goldens ?? [];
	if (!Array.isArray(goldens)) throw new Error(SHAPE);
	const leases = value.leases.map(leaseOf(written));
	const instances = value.instances.map(instanceOf(written));
	return { since, goldens: goldens.map(goldenOf), instances: written === "before goldens" ? cutOver(instances, leases) : instances, leases, events: value.events };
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
