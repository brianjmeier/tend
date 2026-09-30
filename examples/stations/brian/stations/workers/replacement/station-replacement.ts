// station-replacement.ts — a Worker changes the station that runs it: the
// owner's source is copied into a draft the Worker edits, and a replacement is
// staged behind one press of the person's (ADR 2026-09-16, agent station
// replacement). The record of staged replacements is one durable file; the
// press is an ordinary confirm ask to the person, so the answer reaches the Worker
// as mail and the landing verb trusts the asks record, never the agent.
import { dirname, join } from "node:path";
import type { ActionProps, ActionSection, StationChangeMessage, StationLoadManifest, StationLoadReceipt, Tend } from "tend";

import { confirmedAsk, requestIdOf, shortDigest, type Ask, type Party } from "../lib/asks";
import { callerOf } from "../lib/caller";
import { draftDirectory, insideDrafts, readDraft, writeDraft } from "./station-draft";
import { isRecord } from "../lib/decode";
import { loadDurableFile, saveDurableFile } from "../lib/durable-file";
import { stateRoot } from "../lib/private-state";

export { digestTree, draftDirectory, draftOf, draftsRoot, readDraft, writeDraft, type StationDraft, type StationDraftFile } from "./station-draft";

/** One staged replacement: what was read, what the Worker drafted, the ask
 *  that guards it, and the receipt once it landed. */
export type StagedReplacement = {
	readonly askId: string;
	readonly sessionId: string;
	readonly stationId: string;
	readonly destinationName: string;
	readonly directory: string;
	readonly expectedSourceDigest: string;
	readonly sourceDigest: string;
	readonly manifest: StationLoadManifest;
	/** The commit message the Worker wrote for it; the daemon records it beside the landing (WC-08). */
	readonly message: StationChangeMessage;
	readonly stagedAt: string;
	readonly landed: StationLoadReceipt | null;
};

type File = { version: 1; replacements: StagedReplacement[] };
const VERSION = 1;
const EMPTY: File = { version: VERSION, replacements: [] };
const STATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const SUBJECT_CHARACTERS = 72;
const BODY_BYTES = 4096;

export const replacementsPath = (environment: Readonly<Record<string, string | undefined>> = process.env): string =>
	stateRoot(environment, "station-replacements.json");

/* A record written before the station rename: its file name and its
   replacements' `contextId`; read as the same record, written anew. */
const preRenamePath = (path: string): string => join(dirname(path), "context-replacements.json");
const stationKeyed = (entry: unknown): unknown =>
	isRecord(entry) && Object.hasOwn(entry, "contextId") && !Object.hasOwn(entry, "stationId")
		? Object.fromEntries(Object.entries(entry).map(([key, value]) => [key === "contextId" ? "stationId" : key, value]))
		: entry;

const fileOf = (path: string, value: unknown): File => {
	if (!isRecord(value) || value.version !== VERSION || !Array.isArray(value.replacements)) throw new Error(`${path} does not read as the station replacements record.`);
	return { version: VERSION, replacements: value.replacements.map(stationKeyed) as StagedReplacement[] };
};

export const replacementsRecord = (options: { path?: string; now?: () => string } = {}) => {
	const path = options.path ?? replacementsPath();
	const now = options.now ?? (() => new Date().toISOString());
	const read = async (): Promise<File> => {
		const preRename = await loadDurableFile<File>(preRenamePath(path), { decode: (value) => fileOf(path, value), missing: () => EMPTY });
		const loaded = await loadDurableFile<File>(path, { decode: (value) => fileOf(path, value), missing: () => (preRename.ok ? preRename.value : EMPTY) });
		if (!loaded.ok) throw loaded.cause;
		return loaded.value;
	};
	return {
		find: async (askId: string): Promise<StagedReplacement | null> => (await read()).replacements.find((candidate) => candidate.askId === askId) ?? null,
		stage: async (staged: Omit<StagedReplacement, "stagedAt" | "landed">): Promise<StagedReplacement> => {
			const record = await read();
			const opened: StagedReplacement = { ...staged, stagedAt: now(), landed: null };
			await saveDurableFile(path, { version: VERSION, replacements: [...record.replacements, opened] });
			return opened;
		},
		land: async (askId: string, receipt: StationLoadReceipt): Promise<StagedReplacement> => {
			const record = await read();
			const standing = record.replacements.find((candidate) => candidate.askId === askId);
			if (standing === undefined) throw new Error(`No staged replacement for ask "${askId}".`);
			const landed = { ...standing, landed: receipt };
			await saveDurableFile(path, { version: VERSION, replacements: record.replacements.map((candidate) => (candidate.askId === askId ? landed : candidate)) });
			return landed;
		},
	};
};

export const stationSourceInput = {
	stationId: { type: "string" as const, description: "The running station to copy the source of — workers, prs, backlog…" },
} as const;
export const replaceStationInput = {
	stationId: { type: "string" as const, description: "The running station the draft replaces." },
	directory: { type: "string" as const, optional: true, description: "The draft to publish; defaults to the copy stationSource made for this station." },
	message: {
		type: "object" as const,
		description: "The commit message for the change, as you would write it for git: it is what the person presses on and what the station's history keeps.",
		properties: {
			subject: { type: "string" as const, description: "One line in the imperative, at most 72 characters: what the change does." },
			body: { type: "string" as const, optional: true, description: "Why the change is made and what you tested; blank lines between paragraphs." },
		},
	},
} as const;
export const landReplacementInput = {
	askId: { type: "string" as const, description: "The ask replaceStation returned, once the person's answer reached you as mail." },
} as const;

export type StationSourceInput = { stationId: string };
export type ReplaceStationInput = { stationId: string; directory?: string; message: StationChangeMessage };
export type LandReplacementInput = { askId: string };

/** The ask the person presses: the subject is the question, the body and the
 *  tree's numbers follow it. */
export const replacementQuestion = (stationId: string, message: StationChangeMessage, tree: { files: number; from: string; to: string }): string => {
	const body = message.body === undefined ? "" : `\n\n${message.body}`;
	return `Replace station ${stationId}: ${message.subject}?${body}\n\n${tree.files} files, ${shortDigest(tree.from)} → ${shortDigest(tree.to)}; Tend builds it first and refuses a tree that does not compile.`;
};

/** The message as the daemon will accept it: a one-line subject of at most
 *  72 characters, a body of at most 4 KB, both trimmed. */
export const commitMessageOf = (message: StationChangeMessage): StationChangeMessage => {
	const subject = message.subject.trim();
	if (subject.length === 0 || subject.length > SUBJECT_CHARACTERS || /[\r\n]/.test(subject)) {
		throw new Error(`The message subject is one line of at most ${SUBJECT_CHARACTERS} characters, in the imperative — what the change does.`);
	}
	const body = message.body === undefined ? "" : message.body.trim();
	if (Buffer.byteLength(body) > BODY_BYTES) throw new Error(`The message body is at most ${BODY_BYTES} bytes.`);
	return body.length === 0 ? { subject } : { subject, body };
};

export type ReplacementActionsOptions = {
	record?: ReturnType<typeof replacementsRecord>;
	/** The asks record and the verb that opens one to the person, as Workers mounts them. */
	asks: {
		find(id: string): Ask | null;
		open(ask: Omit<Ask, "askedAt" | "answer">): Ask;
	};
	askIdFor?: () => string;
	environment?: Readonly<Record<string, string | undefined>>;
};

const agentOf = (ctx: ActionProps): { sessionId: string } => {
	const caller = callerOf(ctx.caller);
	if (caller.kind !== "agent") throw new Error("Only a Worker changes a station from its own session; the person edits the source where it lives.");
	return { sessionId: caller.sessionId };
};

const stationIdOf = (input: { stationId: string }): string => {
	if (!STATION_ID.test(input.stationId)) throw new Error(`"${input.stationId}" is not a station id.`);
	return input.stationId;
};

/** The three verbs, for a station to mount. */
export const replacementActions = <Region, Card>(options: ReplacementActionsOptions) => {
	const record = options.record ?? replacementsRecord();
	const askIdFor = options.askIdFor ?? (() => `ask:${crypto.randomUUID()}`);
	const stationSource: ActionSection<Region, Card> = {
		description:
			"Copy a running station's source into a draft of your own (a fresh copy — call it once, before editing) and learn the digest a replacement must name. Answers the draft's absolute path, the file count, the digest and, when the daemon has a record of one, latestChange — the last change it knows landed on it (its subject, body, author and files; absent without a record, and on a hosting machine it can lag until the next sync). Edit the draft with your ordinary tools, then replaceStation. See the worker-tend-changes skill.",
		access: "station",
		input: stationSourceInput,
		run: async (tend: Tend<Region, Card>, input: StationSourceInput, ctx: ActionProps) => {
			const { sessionId } = agentOf(ctx);
			const stationId = stationIdOf(input);
			const read = await tend.stations.source({ stationId, files: true });
			const directory = draftDirectory(sessionId, stationId, options.environment);
			await writeDraft(directory, read.files ?? []);
			/* What last changed the station rides beside the digest (WC-08): a drafting Worker reads the change it builds on. */
			const latest = read.latestChange === undefined ? {} : { latestChange: read.latestChange };
			return { stationId: read.stationId, destinationName: read.destinationName, sourceDigest: read.sourceDigest, directory, files: read.manifest.files.length, ...latest };
		},
	};
	const replaceStation: ActionSection<Region, Card> = {
		description:
			"Stage your draft as a replacement of the running station and ask the person for the one press that lands it. Reads the draft as the daemon will (no symlinks, no dot-names), refuses an unchanged draft, then opens a confirm ask on your row with your commit message: the subject is what they press on, the body is one click away. End your turn; their answer reaches you as mail — then call landReplacement with the askId. Nothing changes until they allow it; when it lands, the daemon records the message beside the change in the station's history.",
		access: "station",
		input: replaceStationInput,
		run: async (tend: Tend<Region, Card>, input: ReplaceStationInput, ctx: ActionProps) => {
			const { sessionId } = agentOf(ctx);
			const stationId = stationIdOf(input);
			const message = commitMessageOf(input.message);
			const directory = insideDrafts(input.directory ?? draftDirectory(sessionId, stationId, options.environment), sessionId, options.environment);
			const current = await tend.stations.source({ stationId });
			const draft = await readDraft(directory);
			if (draft.sourceDigest === current.sourceDigest) throw new Error(`The draft at ${directory} is the running source, unchanged (${shortDigest(current.sourceDigest)}). Edit it first.`);
			const askId = askIdFor();
			const from: Party = { kind: "session", id: sessionId };
			const question = replacementQuestion(stationId, message, { files: draft.manifest.files.length, from: current.sourceDigest, to: draft.sourceDigest });
			options.asks.open({ id: askId, from, about: { kind: "station", id: stationId }, to: { kind: "you" }, question, kind: "confirm", options: [] });
			const staged = await record.stage({ askId, sessionId, stationId, destinationName: current.destinationName, directory,
				expectedSourceDigest: current.sourceDigest, sourceDigest: draft.sourceDigest, manifest: draft.manifest, message });
			return { askId: staged.askId, stationId: staged.stationId, directory, files: draft.manifest.files.length, from: shortDigest(current.sourceDigest), to: shortDigest(draft.sourceDigest), subject: message.subject,
				next: "End your turn. When the person's answer arrives as mail, call landReplacement with this askId." };
		},
	};
	const landReplacement: ActionSection<Region, Card> = {
		description:
			"Land a staged replacement the person allowed: checks their answer on the record, that the draft is still the bytes they saw, then publishes it in place of the running station and returns the receipt. A refused ask, an open ask or a changed draft is refused with the reason. A pending answer means call again with the same askId.",
		access: "station",
		input: landReplacementInput,
		run: async (tend: Tend<Region, Card>, input: LandReplacementInput, ctx: ActionProps) => {
			const { sessionId } = agentOf(ctx);
			const staged = await record.find(input.askId);
			if (staged === null || staged.sessionId !== sessionId) throw new Error(`No staged replacement of yours for ask "${input.askId}".`);
			if (staged.landed !== null) return staged.landed;
			/* A record written before WC-08 carries no message; the daemon's refusal would blame the Worker's input. */
			if (staged.message === undefined) throw new Error("This replacement was staged before commit messages were required; stage it again with replaceStation.");
			confirmedAsk(options.asks, staged.askId, { again: "stage the replacement", refused: `the replacement of ${staged.stationId}`, fresh: "draft" });
			const draft = await readDraft(staged.directory);
			if (draft.sourceDigest !== staged.sourceDigest) throw new Error(`The draft at ${staged.directory} changed since the person saw it (${shortDigest(staged.sourceDigest)} → ${shortDigest(draft.sourceDigest)}). Stage it again.`);
			const receipt = await tend.stations.load({
				requestId: requestIdOf("replace", staged.askId),
				source: { machine: ctx.machine, directory: staged.directory, expectedManifest: staged.manifest },
				destinationName: staged.destinationName,
				operation: { kind: "replace", expectedStationId: staged.stationId, expectedSourceDigest: staged.expectedSourceDigest },
				change: staged.message,
			});
			await record.land(staged.askId, receipt);
			return receipt;
		},
	};
	return { stationSource, replaceStation, landReplacement };
};
