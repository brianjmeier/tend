// workflow-handoff.ts — the artefact that flows along an edge, stored under
// `workflows/<owner>/handoffs/<id>/` (v4 §1, R3.1): `handoff.json` says what
// it is and whom it reached, `body.txt` holds a text, `files/` the copies.
// The kit (workflow-node.ts) writes the same layout from inside a node
// BEFORE it moves, so the target's arrival can read it; Workers links the
// entry into the record's ledger from the inbox line. Bounded: a text is at
// most PROMPT_CHARS, files at most 32 paths and 1 MiB; eight stand per edge,
// the oldest dropped with their files.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { isRecord, opt } from "../lib/decode";
import { loadDurableFileSync, saveDurableFileSync } from "../lib/durable-file";
import type { Artefact, ArtefactKind, Handoff, HandoffHow, HandoffInject } from "../lib/workflow-record";

export const HANDOFF_TEXT_CHARS = 8000;
const HANDOFF_FILES = 32;
const HANDOFF_BYTES = 1024 * 1024;
const HANDOFFS_PER_EDGE = 8;
const HANDOFF_FILE = "handoff.json";
const HANDOFF_BODY = "body.txt";
const HANDOFF_FILES_DIRECTORY = "files";

/** What a carrying verb is given. */
export type GivenHandoff = { readonly name: string; readonly text?: string; readonly paths?: readonly string[] };

export type Delivered = { readonly session: string; readonly at: string; readonly how: HandoffHow };

/** `handoff.json`: the ledger entry's source of truth, plus whom it is addressed to. */
export type StoredHandoff = {
	readonly id: string;
	readonly edge: { readonly from: string; readonly to: string };
	readonly name: string;
	readonly kind: ArtefactKind;
	readonly description: string;
	readonly inject: HandoffInject;
	readonly path?: string;
	readonly producedBy: string;
	readonly at: string;
	readonly body?: string;
	/** The stored copies' names under `files/`. */
	readonly paths?: readonly string[];
	/** The session it is addressed to, when the verb knew (a move's mover). */
	readonly target?: string;
	/** Taken by a delegate's launch: no later `delegate { handoff: { name } }` picks it again. */
	readonly reserved?: true;
	readonly deliveredTo?: Delivered;
};

let sequence = 0;
/** `hd-<ms>-<n>-<random>`: sorts in the order written, even within one millisecond. */
export const handoffId = (now: () => string = () => new Date().toISOString()): string =>
	`hd-${Date.parse(now()).toString(36)}-${(sequence += 1).toString(36).padStart(4, "0")}-${Math.random().toString(36).slice(2, 8)}`;


const decodeStored = (path: string, value: unknown): StoredHandoff => {
	if (!isRecord(value) || typeof value.id !== "string" || !isRecord(value.edge) || typeof value.name !== "string") throw new Error(`${path} does not read as a stored handoff.`);
	return value as unknown as StoredHandoff;
};

type Checked = { readonly body?: string; readonly files?: readonly string[] };

/** A text artefact: the trimmed text, bounded; paths are refused. */
const checkedText = (given: GivenHandoff, artefact: Artefact): Checked => {
	const text = given.text?.trim();
	if (text === undefined || text === "") throw new Error(`handoff "${artefact.name}" is a text: pass text.`);
	if ((given.paths ?? []).length > 0) throw new Error(`handoff "${artefact.name}" is a text, not files: drop paths.`);
	if (text.length > HANDOFF_TEXT_CHARS) throw new Error(`handoff "${artefact.name}" is ${text.length} characters; a text hands over at most ${HANDOFF_TEXT_CHARS}. Write the rest to a file and hand that over as files.`);
	return { body: text };
};

/** One existing regular file at an absolute path, its size. */
const bytesOfFile = (path: string): number => {
	if (!path.startsWith("/")) throw new Error(`handoff path "${path}" is not absolute.`);
	if (!existsSync(path) || !statSync(path).isFile()) throw new Error(`handoff path "${path}" is not a file.`);
	return statSync(path).size;
};

/** A file or files artefact: absolute paths to regular files, one for a file, distinct by name, bounded in count and bytes. */
const checkedFiles = (given: GivenHandoff, artefact: Artefact): Checked => {
	const paths = given.paths ?? [];
	if (paths.length === 0) throw new Error(`handoff "${artefact.name}" is ${artefact.kind === "file" ? "a file" : "files"}: pass paths.`);
	if (artefact.kind === "file" && paths.length !== 1) throw new Error(`handoff "${artefact.name}" is one file; ${paths.length} paths were given.`);
	if (paths.length > HANDOFF_FILES) throw new Error(`handoff "${artefact.name}" names ${paths.length} paths; at most ${HANDOFF_FILES} flow.`);
	const bytes = paths.reduce((total, path, index) => {
		const size = bytesOfFile(path);
		const name = basename(path);
		if (paths.slice(0, index).some((earlier) => basename(earlier) === name)) throw new Error(`two handoff files are named "${name}"; hand them over under distinct names.`);
		return total + size;
	}, 0);
	if (bytes > HANDOFF_BYTES) throw new Error(`handoff "${artefact.name}" is ${bytes} bytes; at most ${HANDOFF_BYTES} flow. Hand over a path instead.`);
	return { files: paths };
};

/** The given handoff checked against the artefact: the body to store, or the files to copy. */
export const checkGiven = (given: GivenHandoff, artefact: Artefact): Checked => (artefact.kind === "text" ? checkedText(given, artefact) : checkedFiles(given, artefact));

/** A files handoff's line in its section: the names, and where they stand. */
export const filesLine = (names: readonly string[], where: string): string => `Files: ${names.join(", ")}, written at ${where}`;

export type WriteHandoff = {
	readonly id: string;
	readonly edge: { readonly from: string; readonly to: string };
	readonly artefact: Artefact;
	readonly inject: HandoffInject;
	readonly path?: string;
	readonly producedBy: string;
	readonly at: string;
	readonly given: GivenHandoff;
	readonly target?: string;
	readonly deliveredTo?: Delivered;
};

export type HandoffStore = ReturnType<typeof handoffStore>;

/** The handoffs directory of one owner. */
export const handoffStore = (root: string) => {
	const directory = (id: string): string => join(root, id);
	const file = (id: string): string => join(directory(id), HANDOFF_FILE);
	const read = (id: string): StoredHandoff | null => {
		const loaded = loadDurableFileSync<StoredHandoff | null>(file(id), { decode: (value) => decodeStored(file(id), value), missing: () => null });
		if (!loaded.ok) throw loaded.cause;
		return loaded.value;
	};
	const save = (stored: StoredHandoff): StoredHandoff => {
		saveDurableFileSync(file(stored.id), stored);
		return stored;
	};
	const all = (): StoredHandoff[] => {
		if (!existsSync(root)) return [];
		return readdirSync(root)
			.flatMap((id) => {
				const stored = read(id);
				return stored === null ? [] : [stored];
			})
			.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
	};
	/** Eight per edge: the oldest go, files and all. */
	const prune = (edge: { readonly from: string; readonly to: string }): void => {
		const standing = all().filter((stored) => stored.edge.from === edge.from && stored.edge.to === edge.to);
		for (const old of standing.slice(0, Math.max(0, standing.length - HANDOFFS_PER_EDGE))) rmSync(directory(old.id), { recursive: true, force: true });
	};
	return {
		root,
		directory,
		read,
		all,
		/** Checked against the artefact, written whole, the edge pruned to eight. */
		write: (input: WriteHandoff): StoredHandoff => {
			const checked = checkGiven(input.given, input.artefact);
			mkdirSync(directory(input.id), { recursive: true });
			if (checked.body !== undefined) writeFileSync(join(directory(input.id), HANDOFF_BODY), checked.body);
			for (const path of checked.files ?? []) {
				mkdirSync(join(directory(input.id), HANDOFF_FILES_DIRECTORY), { recursive: true });
				copyFileSync(path, join(directory(input.id), HANDOFF_FILES_DIRECTORY, basename(path)));
			}
			const stored = save({
				id: input.id,
				edge: input.edge,
				name: input.artefact.name,
				kind: input.artefact.kind,
				description: input.artefact.description,
				inject: input.inject,
				...opt("path", input.path),
				producedBy: input.producedBy,
				at: input.at,
				...opt("body", checked.body),
				...(checked.files === undefined ? {} : { paths: checked.files.map((path) => basename(path)) }),
				...opt("target", input.target),
				...opt("deliveredTo", input.deliveredTo),
			});
			prune(input.edge);
			return stored;
		},
		/** A launch took it. */
		reserve: (id: string): StoredHandoff | null => {
			const stored = read(id);
			return stored === null ? null : save({ ...stored, reserved: true });
		},
		/** Whom it reached; a delivery already recorded stands. */
		deliver: (id: string, deliveredTo: Delivered): StoredHandoff | null => {
			const stored = read(id);
			if (stored === null || stored.deliveredTo !== undefined) return stored;
			return save({ ...stored, deliveredTo });
		},
		/** Copy the stored files into a checkout at `path`: one file lands at the path, files under it. */
		copyInto: (id: string, checkout: string, path: string): string[] => {
			const stored = read(id);
			if (stored === null || stored.paths === undefined) return [];
			const destination = join(checkout, path);
			const isOneFile = stored.kind === "file";
			mkdirSync(isOneFile ? join(destination, "..") : destination, { recursive: true });
			return stored.paths.map((name) => {
				const target = isOneFile ? destination : join(destination, name);
				copyFileSync(join(directory(id), HANDOFF_FILES_DIRECTORY, name), target);
				return target;
			});
		},
	};
};

/** The record's ledger entry for a stored handoff. */
export const ledgerEntry = (stored: StoredHandoff, id: string = stored.id): Handoff => ({
	id,
	edge: stored.edge,
	name: stored.name,
	kind: stored.kind,
	producedBy: stored.producedBy,
	at: stored.at,
	...opt("body", stored.body),
	...opt("paths", stored.paths),
	...opt("deliveredTo", stored.deliveredTo),
});
