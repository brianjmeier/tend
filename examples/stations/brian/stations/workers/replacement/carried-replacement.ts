import { createHash } from "node:crypto";
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { CarriedLoadManifest, StationCarriedPath, StationRequest } from "tend";

import { isRecord } from "../lib/decode";
import { loadDurableFile, saveDurableFile } from "../lib/durable-file";
import { messageOf } from "../lib/errors";
import { isMissing, stateRoot } from "../lib/private-state";
import { isStillPending, settleOnce, type RequestPass } from "../lib/request-pass";

export const CARRY_CONFLICT = "carry-conflict";

export type CarryConflictFile = { readonly path: string; readonly carried: string | null; readonly onMachine: string | null };
export type CarryConflict = { readonly requestId: string; readonly stationId: string; readonly slot: string; readonly files: readonly CarryConflictFile[]; readonly at: string };

const DIGEST = /^[0-9a-f]{64}$/;
const isDigestOrNull = (value: unknown): value is string | null => value === null || (typeof value === "string" && DIGEST.test(value));
const isConflictFile = (value: unknown): value is CarryConflictFile =>
	isRecord(value) && typeof value.path === "string" && value.path.length > 0 && isDigestOrNull(value.carried) && isDigestOrNull(value.onMachine);

const conflictOf = (request: StationRequest, at: string): CarryConflict => {
	if (request.from.kind !== "station") throw new Error("A carry-conflict comes from the station that carries the tree.");
	const input = request.input;
	if (!isRecord(input) || typeof input.slot !== "string" || !Array.isArray(input.files) || input.files.length === 0 || !input.files.every(isConflictFile)) {
		throw new Error("A carry-conflict names its slot and each changed file with both digests.");
	}
	return { requestId: request.id, stationId: request.from.stationId, slot: input.slot, files: input.files, at };
};

type File = { version: 1; conflicts: CarryConflict[] };
const EMPTY: File = { version: 1, conflicts: [] };

export const carryConflictsPath = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "carry-conflicts.json");

export const carryConflictsRecord = ({ path }: { path: string }) => {
	const read = async (): Promise<File> => {
		const loaded = await loadDurableFile<File>(path, {
			decode: (value) => {
				if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.conflicts)) throw new Error(`${path} does not read as the carry-conflicts record.`);
				return value as File;
			},
			missing: () => EMPTY,
		});
		if (!loaded.ok) throw loaded.cause;
		return loaded.value;
	};
	return {
		latest: async (stationId: string, slot: string): Promise<CarryConflict | null> =>
			(await read()).conflicts.find((conflict) => conflict.stationId === stationId && conflict.slot === slot) ?? null,
		hold: async (conflict: CarryConflict): Promise<void> => {
			const record = await read();
			const others = record.conflicts.filter((standing) => standing.stationId !== conflict.stationId || standing.slot !== conflict.slot);
			await saveDurableFile(path, { version: 1, conflicts: [...others, conflict] });
		},
	};
};

export type CarryConflicts = ReturnType<typeof carryConflictsRecord>;

export const carriedSlotLink = (environment: Readonly<Record<string, string | undefined>>, stationId: string, slot: string): string =>
	stateRoot(environment, "carried", stationId, slot);

export const carriedSlotDirectory = async (environment: Readonly<Record<string, string | undefined>>, stationId: string, slot: string): Promise<string> => {
	const link = carriedSlotLink(environment, stationId, slot);
	try {
		return await realpath(link);
	} catch (error) {
		if (isMissing(error)) throw new Error(`${link} is missing: the setup's .tend-carry run: step links it to ${stationId}'s ${slot} slot on this machine.`);
		throw error;
	}
};

const subtreesOf = (files: readonly CarryConflictFile[]): string[] =>
	[...new Set(files.map((file) => file.path.split("/").slice(0, -1).join("/")))].sort();

const shortDigest = (digest: string | null, absent: string): string => (digest === null ? absent : digest.slice(0, 12));

export const carryConflictBrief = (conflict: CarryConflict, workers: string): string => {
	const lines = conflict.files.map((file) => `- ${file.path}: carried ${shortDigest(file.carried, "none (the owner has no such file)")}, here ${shortDigest(file.onMachine, "none (deleted here)")}`);
	const proposals = subtreesOf(conflict.files).map((path) => `- actions.${workers}.replaceStation { stationId: "${conflict.stationId}", carried: { slot: "${conflict.slot}", path: "${path}" }, message }`);
	return [
		`Carry back what changed on this machine in ${conflict.stationId}'s carried "${conflict.slot}" tree: ${conflict.files.length} file${conflict.files.length === 1 ? "" : "s"} differ from what the owner last carried.`,
		...lines,
		"",
		`Read each file in the slot (actions.${workers}.stationSource with the same carried names its directory), merge the owner's carried version into it there when both sides changed, then stage one proposal per subtree:`,
		...proposals,
		"",
		"The person allows each with one press; then call landReplacement with the askId. A refusal that the owner's tree moved means the next carry brings it: merge again and stage afresh. Follow the worker-station-changes skill.",
	].join("\n");
};

export type CarryConflictLaunch = (conflict: CarryConflict, brief: string) => Promise<{ slot: string }>;

export const answerCarryConflicts = async (pass: RequestPass, options: { record: CarryConflicts; workers: string; now: () => string; launch: CarryConflictLaunch }): Promise<void> => {
	for (const pending of pass.ctx.requests.filter((request) => request.kind === CARRY_CONFLICT)) {
		if (!(await isStillPending(pass.tend.requests, pending.id))) continue;
		try {
			const conflict = conflictOf(pending, options.now());
			await options.record.hold(conflict);
			await settleOnce(pass.tend.requests, pending.id, { result: await options.launch(conflict, carryConflictBrief(conflict, options.workers)) });
		} catch (error) {
			await settleOnce(pass.tend.requests, pending.id, { refusal: messageOf(error) });
		}
	}
};

type LedgerEntry = { readonly path: string; readonly sha256: string };

const ledgerOf = async (slotDirectory: string): Promise<readonly LedgerEntry[]> => {
	const path = `${slotDirectory}.ledger.json`;
	const value: unknown = JSON.parse(await readFile(path, "utf8"));
	if (!isRecord(value) || !Array.isArray(value.files) || !value.files.every((file) => isRecord(file) && typeof file.path === "string" && typeof file.sha256 === "string")) {
		throw new Error(`${path} does not read as the slot's carry ledger.`);
	}
	return value.files as LedgerEntry[];
};

const STAGING = ".staging";
const INCOMING = ".tend-carry-incoming-";

type StagedFile = { readonly path: string; readonly sha256: string; readonly executable: boolean };
const isStagedFile = (file: unknown): file is StagedFile =>
	isRecord(file) && typeof file.path === "string" && typeof file.sha256 === "string" && typeof file.executable === "boolean" && (file.link === null || file.link === undefined);

const stagedModesOf = async (slotDirectory: string): Promise<ReadonlyMap<string, boolean>> => {
	const staging = join(dirname(slotDirectory), STAGING, basename(slotDirectory));
	const digests = await readdir(staging).catch((error: unknown) => {
		if (isMissing(error)) return [];
		throw error;
	});
	const modes = new Map<string, boolean>();
	for (const digest of digests.filter((name) => !name.startsWith(INCOMING))) {
		const text = await readFile(join(staging, digest, "manifest.json"), "utf8").catch((error: unknown) => {
			if (isMissing(error)) return null;
			throw error;
		});
		const value: unknown = text === null ? { files: [] } : JSON.parse(text);
		if (!isRecord(value) || !Array.isArray(value.files)) throw new Error(`${join(staging, digest, "manifest.json")} does not read as a staged carry.`);
		for (const file of value.files.filter(isStagedFile)) modes.set(`${file.path}\0${file.sha256}`, file.executable);
	}
	return modes;
};

const sha256Of = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const byPath = (left: { readonly path: string }, right: { readonly path: string }): number => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0);

export const carriedDigest = (files: readonly { readonly path: string; readonly sha256: string; readonly executable: boolean }[]): string =>
	sha256Of(Buffer.from(JSON.stringify({ files: [...files].sort(byPath).map((file) => [file.path, file.sha256, file.executable]) })));

type SlotFile = { readonly bytes: Uint8Array; readonly executable: boolean } | null;

const slotFileOf = async (path: string): Promise<SlotFile> => {
	const stats = await lstat(path).catch((error: unknown) => {
		if (isMissing(error)) return null;
		throw error;
	});
	if (stats === null || !stats.isFile()) return null;
	return { bytes: await readFile(path), executable: (stats.mode & 0o111) !== 0 };
};

export type CarriedProposal = {
	readonly carried: StationCarriedPath;
	readonly directory: string;
	readonly manifest: CarriedLoadManifest;
	readonly sourceDigest: string;
	readonly expectedSourceDigest: string;
	readonly changed: readonly string[];
};

const CARRIED_PATH = /^[^/\0]+(\/[^/\0]+)*$/;

export const carriedProposal = async (slotDirectory: string, conflict: CarryConflict, path: string): Promise<CarriedProposal> => {
	if (!CARRIED_PATH.test(path) || path.split("/").some((part) => part === "." || part === "..")) throw new Error(`"${path}" is not a subtree of the carried tree.`);
	const prefix = `${path}/`;
	const conflicts = new Map(conflict.files.filter((file) => file.path.startsWith(prefix)).map((file) => [file.path, file]));
	if (conflicts.size === 0) throw new Error(`No file under ${path} changed on this machine; the carry-conflict names ${conflict.files.map((file) => file.path).join(", ")}.`);
	const carriedShas = new Map((await ledgerOf(slotDirectory)).filter((entry) => entry.path.startsWith(prefix)).map((entry) => [entry.path, entry.sha256 as string | null]));
	for (const [file, standing] of conflicts) carriedShas.set(file, standing.carried);
	const modes = await stagedModesOf(slotDirectory);
	const ownerMode = (file: string, sha256: string): boolean => {
		const executable = modes.get(`${file}\0${sha256}`);
		if (executable === undefined) throw new Error(`No staged carry of ${conflict.stationId}'s ${conflict.slot} slot names ${file} at ${sha256.slice(0, 12)}, so its mode on the owner is unknown: this carry-conflict is older than what the slot staged since. Answer the next carry-conflict of the slot, which names a staged carry.`);
		return executable;
	};
	const proposed: CarriedLoadManifest["files"][number][] = [];
	const expected: { path: string; sha256: string; executable: boolean }[] = [];
	for (const [file, carriedSha] of [...carriedShas].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))) {
		const relative = file.slice(prefix.length);
		const here = await slotFileOf(join(slotDirectory, file));
		if (here !== null) proposed.push({ path: relative, byteLength: here.bytes.byteLength, sha256: sha256Of(here.bytes), executable: here.executable });
		if (carriedSha !== null) expected.push({ path: relative, sha256: carriedSha, executable: ownerMode(file, carriedSha) });
	}
	const sourceDigest = carriedDigest(proposed);
	const expectedSourceDigest = carriedDigest(expected);
	if (sourceDigest === expectedSourceDigest) throw new Error(`${path} in ${conflict.stationId}'s ${conflict.slot} slot is what the owner carried; there is nothing to carry back.`);
	return { carried: { slot: conflict.slot, path }, directory: join(slotDirectory, path), manifest: { version: 1, files: proposed }, sourceDigest, expectedSourceDigest, changed: [...conflicts.keys()].sort() };
};
