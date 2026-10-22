import { dirname, join } from "node:path";
import type { ActionProps, ActionSection, CarriedLoadManifest, CarriedLoadReceipt, StationCarriedPath, StationChangeMessage, StationLoadManifest, StationLoadReceipt, Tend, SessionAskRequest } from "tend";

import { CONFIRMED_ANSWER, boardAsksOn, confirmedAsk, requestIdOf, shortDigest, type Ask } from "../lib/asks";
import { callerOf } from "../lib/caller";
import { carriedProposal, carriedSlotDirectory, type CarryConflicts } from "./carried-replacement";
import { draftDirectory, insideDrafts, readDraft, writeDraft } from "./station-draft";
import { isRecord, renamedKey } from "../lib/decode";
import { loadDurableFile, loadDurableFileSync, saveDurableFile } from "../lib/durable-file";
import { stateRoot } from "../lib/private-state";

export { digestTree, draftDirectory, draftOf, draftsRoot, readDraft, writeDraft, type StationDraft, type StationDraftFile } from "./station-draft";

type Staged = {
	readonly askId: string;
	readonly sessionId: string;
	readonly stationId: string;
	readonly destinationName: string;
	readonly directory: string;
	readonly expectedSourceDigest: string;
	readonly sourceDigest: string;
	readonly message: StationChangeMessage;
	readonly stagedAt: string;
};

export type StagedReplacement =
	| (Staged & { readonly carried: null; readonly manifest: StationLoadManifest; readonly landed: StationLoadReceipt | null })
	| (Staged & { readonly carried: StationCarriedPath; readonly manifest: CarriedLoadManifest; readonly landed: CarriedLoadReceipt | null });

type StagedInput =
	| Omit<Extract<StagedReplacement, { carried: null }>, "stagedAt" | "landed">
	| Omit<Extract<StagedReplacement, { carried: StationCarriedPath }>, "stagedAt" | "landed">;

type File = { version: 1; replacements: StagedReplacement[] };
const VERSION = 1;
const EMPTY: File = { version: VERSION, replacements: [] };
const STATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const SUBJECT_CHARACTERS = 72;
const BODY_BYTES = 4096;

export const replacementsPath = (environment: Readonly<Record<string, string | undefined>>): string =>
	stateRoot(environment, "station-replacements.json");

const preRenamePath = (path: string): string => join(dirname(path), "context-replacements.json");

const carriedOrNone = (entry: unknown): unknown => (isRecord(entry) && entry.carried === undefined ? { ...entry, carried: null } : entry);

const fileOf = (path: string, value: unknown): File => {
	if (!isRecord(value) || value.version !== VERSION || !Array.isArray(value.replacements)) throw new Error(`${path} does not read as the station replacements record.`);
	return { version: VERSION, replacements: value.replacements.map((entry) => carriedOrNone(renamedKey(entry, "contextId", "stationId"))) as StagedReplacement[] };
};

export const replacementsRecord = ({ path, now }: { path: string; now: () => string }) => {
	const read = async (): Promise<File> => {
		const loaded = await loadDurableFile<File>(path, { decode: (value) => fileOf(path, value), missing: () => {
			const preRename = loadDurableFileSync<File>(preRenamePath(path), { decode: (value) => fileOf(path, value), missing: () => EMPTY });
			if (!preRename.ok) throw preRename.cause;
			return preRename.value;
		} });
		if (!loaded.ok) throw loaded.cause;
		return loaded.value;
	};
	return {
		find: async (askId: string): Promise<StagedReplacement | null> => (await read()).replacements.find((candidate) => candidate.askId === askId) ?? null,
		stage: async (staged: StagedInput): Promise<StagedReplacement> => {
			const record = await read();
			const opened = { ...staged, stagedAt: now(), landed: null } as StagedReplacement;
			await saveDurableFile(path, { version: VERSION, replacements: [...record.replacements, opened] });
			return opened;
		},
		land: async (askId: string, receipt: StationLoadReceipt | CarriedLoadReceipt): Promise<StagedReplacement> => {
			const record = await read();
			const standing = record.replacements.find((candidate) => candidate.askId === askId);
			if (standing === undefined) throw new Error(`No staged replacement for ask "${askId}".`);
			const landed = { ...standing, landed: receipt } as StagedReplacement;
			await saveDurableFile(path, { version: VERSION, replacements: record.replacements.map((candidate) => (candidate.askId === askId ? landed : candidate)) });
			return landed;
		},
	};
};

const carriedInput = {
	type: "object" as const,
	optional: true,
	description: "A subtree of a tree the station carries to this machine, instead of the station's own source: the slot a carry-conflict names and the directory under it holding the changed files.",
	properties: {
		slot: { type: "string" as const, description: "The slot the carry-conflict names." },
		path: { type: "string" as const, description: "The directory under the slot holding the changed files, e.g. pi/agent." },
	},
};

export const stationSourceInput = {
	stationId: { type: "string" as const, description: "The running station to copy the source of — workers, prs, backlog…" },
	carried: carriedInput,
} as const;
export const replaceStationInput = {
	stationId: { type: "string" as const, description: "The running station the draft replaces." },
	directory: { type: "string" as const, optional: true, description: "The draft to publish; defaults to the copy stationSource made for this station." },
	carried: carriedInput,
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

export type StationSourceInput = { stationId: string; carried?: StationCarriedPath };
export type ReplaceStationInput = { stationId: string; directory?: string; carried?: StationCarriedPath; message: StationChangeMessage };
export type LandReplacementInput = { askId: string };

const SAYING_CHARS = 600;
const CONSEQUENCE_CHARS = 200;

const clipped = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const confirmOf = (question: string, saying: string, lands: string): SessionAskRequest => ({
	context: clipped(saying, SAYING_CHARS),
	questions: [{ question, options: [{ label: CONFIRMED_ANSWER, consequence: clipped(lands, CONSEQUENCE_CHARS) }, { label: "No", consequence: "Nothing changes." }] }],
	waits: true,
});

const bodyOf = (message: StationChangeMessage): string => (message.body === undefined ? "" : `\n\n${message.body}`);

export const replacementConfirm = (stationId: string, message: StationChangeMessage, tree: { files: number; from: string; to: string }): SessionAskRequest =>
	confirmOf(
		`Replace ${stationId} with this version?`,
		`Replacing station ${stationId}: ${message.subject}. ${tree.files} files, ${shortDigest(tree.from)} → ${shortDigest(tree.to)}.${bodyOf(message)}`,
		`${message.subject}: ${tree.files} files, ${shortDigest(tree.from)} → ${shortDigest(tree.to)}; Tend builds it first and refuses a tree that does not compile.`,
	);

const changedWords = (changed: readonly string[]): string => (changed.length === 0 ? "" : ` Changed on this machine: ${changed.join(", ")}.`);

export const carriedConfirm = (stationId: string, message: StationChangeMessage, proposal: { carried: StationCarriedPath; files: number; changed: readonly string[]; from: string; to: string }): SessionAskRequest =>
	confirmOf(
		`Carry ${proposal.carried.path} of ${stationId}'s ${proposal.carried.slot} back?`,
		`Carrying ${proposal.carried.path} of ${stationId}'s ${proposal.carried.slot} back: ${message.subject}.${changedWords(proposal.changed)} ${proposal.files} files, ${shortDigest(proposal.from)} → ${shortDigest(proposal.to)}.${bodyOf(message)}`,
		`The owner writes ${proposal.files} files into the tree it carries and refuses if that tree moved since.`,
	);

export const commitMessageOf = (message: StationChangeMessage): StationChangeMessage => {
	const subject = message.subject.trim();
	if (subject.length === 0 || subject.length > SUBJECT_CHARACTERS || /[\r\n]/.test(subject)) {
		throw new Error(`The message subject is one line of at most ${SUBJECT_CHARACTERS} characters, in the imperative — what the change does.`);
	}
	const body = message.body === undefined ? "" : message.body.trim();
	if (Buffer.byteLength(body) > BODY_BYTES) throw new Error(`The message body is at most ${BODY_BYTES} bytes.`);
	return body.length === 0 ? { subject } : { subject, body };
};

export const stagedConfirm = (staged: StagedReplacement, changed: readonly string[]): SessionAskRequest => {
	const tree = { files: staged.manifest.files.length, from: staged.expectedSourceDigest, to: staged.sourceDigest };
	if (staged.carried === null) return replacementConfirm(staged.stationId, staged.message, tree);
	return carriedConfirm(staged.stationId, staged.message, { ...tree, carried: staged.carried, changed });
};

export type ReplacementActionsOptions = {
	record: ReturnType<typeof replacementsRecord>;
	asks: { find(id: string): Ask | null; movedFrom(coreId: string): Ask | null };
	environment: Readonly<Record<string, string | undefined>>;
	conflicts: CarryConflicts;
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

export const replacementActions = <Region, Card>(options: ReplacementActionsOptions) => {
	const { record } = options;
	const stagedFor = async (askId: string): Promise<StagedReplacement | null> => {
		const earlier = options.asks.movedFrom(askId);
		return (await record.find(askId)) ?? (earlier === null ? null : await record.find(earlier.id));
	};
	const coreIdOf = (staged: StagedReplacement): string => options.asks.find(staged.askId)?.movedTo ?? staged.askId;
	const proposalOf = async (stationId: string, carried: StationCarriedPath) => {
		const conflict = await options.conflicts.latest(stationId, carried.slot);
		if (conflict === null) throw new Error(`No carry-conflict from ${stationId} about its ${carried.slot} slot reached Workers; nothing of it is to carry back.`);
		return carriedProposal(await carriedSlotDirectory(options.environment, stationId, carried.slot), conflict, carried.path);
	};
	const sourceOfCarried = async (stationId: string, carried: StationCarriedPath) => {
		const proposal = await proposalOf(stationId, carried);
		return { stationId, carried: proposal.carried, directory: proposal.directory, files: proposal.manifest.files.length, changed: proposal.changed,
			sourceDigest: proposal.sourceDigest, expectedSourceDigest: proposal.expectedSourceDigest,
			next: "Merge in this directory, then call replaceStation with the same stationId and carried." };
	};
	const stageCarried = async (tend: Tend<Region, Card>, sessionId: string, stationId: string, carried: StationCarriedPath, message: StationChangeMessage) => {
		const proposal = await proposalOf(stationId, carried);
		const current = await tend.stations.source({ stationId });
		const raised = await tend.sessions.ask(sessionId, carriedConfirm(stationId, message, { carried: proposal.carried, files: proposal.manifest.files.length, changed: proposal.changed, from: proposal.expectedSourceDigest, to: proposal.sourceDigest }));
		const staged = await record.stage({ askId: raised.id, sessionId, stationId, destinationName: current.destinationName, directory: proposal.directory, carried: proposal.carried,
			expectedSourceDigest: proposal.expectedSourceDigest, sourceDigest: proposal.sourceDigest, manifest: proposal.manifest, message });
		return { askId: staged.askId, stationId, carried: proposal.carried, directory: proposal.directory, files: proposal.manifest.files.length, changed: proposal.changed,
			from: shortDigest(proposal.expectedSourceDigest), to: shortDigest(proposal.sourceDigest), subject: message.subject,
			next: "End your turn. When the person's answer arrives as mail, call landReplacement with this askId." };
	};
	const landCarried = async (tend: Tend<Region, Card>, staged: Extract<StagedReplacement, { carried: StationCarriedPath }>, machine: string): Promise<CarriedLoadReceipt> => {
		const proposal = await proposalOf(staged.stationId, staged.carried);
		if (proposal.sourceDigest !== staged.sourceDigest) throw new Error(`${staged.directory} changed since the person saw it (${shortDigest(staged.sourceDigest)} → ${shortDigest(proposal.sourceDigest)}). Stage it again.`);
		return tend.stations.load({
			requestId: requestIdOf("carry", staged.askId),
			source: { machine, directory: staged.directory, expectedManifest: staged.manifest },
			destinationName: staged.destinationName,
			operation: { kind: "replace", expectedStationId: staged.stationId, expectedSourceDigest: staged.expectedSourceDigest, carried: staged.carried },
			change: staged.message,
		});
	};
	const stationSource: ActionSection<Region, Card> = {
		description:
			"Copy a running station's source into a draft of your own once, before editing. Answers the absolute path, file count, source digest, and when available the latest landed change. Read its README and relevant tests, edit only the returned draft, then use replaceStation to stage the reviewed change for the person's confirmation. With carried { slot, path } it copies nothing: it answers the directory on this machine where that carried subtree lives, the files a carry-conflict named, and both digests. See the MCP catalogue for its inputs and result.",
		access: "station",
		delegable: true,
		input: stationSourceInput,
		run: async (tend: Tend<Region, Card>, input: StationSourceInput, ctx: ActionProps) => {
			const { sessionId } = agentOf(ctx);
			const stationId = stationIdOf(input);
			if (input.carried !== undefined) return sourceOfCarried(stationId, input.carried);
			const read = await tend.stations.source({ stationId, files: true });
			const directory = draftDirectory(sessionId, stationId, options.environment);
			await writeDraft(directory, read.files ?? []);
			const latest = read.latestChange === undefined ? {} : { latestChange: read.latestChange };
			return { stationId: read.stationId, destinationName: read.destinationName, sourceDigest: read.sourceDigest, directory, files: read.manifest.files.length, ...latest };
		},
	};
	const replaceStation: ActionSection<Region, Card> = {
		description:
			"Stage your draft as a replacement of the running station and ask the person for the one press that lands it. Reads the draft as the daemon will (no symlinks, no dot-names), refuses an unchanged draft, then asks the person on your board, with your commit message in the question: Yes lands it, No changes nothing. End your turn; their answer reaches you as mail — then call landReplacement with the askId. Nothing changes until they allow it; when it lands, the daemon records the message beside the change in the station's history. With carried { slot, path } it stages that subtree of the station's carried tree on this machine, as merged there, to carry back to the owner instead.",
		access: "station",
		delegable: true,
		input: replaceStationInput,
		run: async (tend: Tend<Region, Card>, input: ReplaceStationInput, ctx: ActionProps) => {
			const { sessionId } = agentOf(ctx);
			const stationId = stationIdOf(input);
			const message = commitMessageOf(input.message);
			if (input.carried !== undefined) {
				if (input.directory !== undefined) throw new Error("A carried proposal is read from the slot; name carried or directory, not both.");
				return stageCarried(tend, sessionId, stationId, input.carried, message);
			}
			const directory = insideDrafts(input.directory ?? draftDirectory(sessionId, stationId, options.environment), sessionId, options.environment);
			const current = await tend.stations.source({ stationId });
			const draft = await readDraft(directory);
			if (draft.sourceDigest === current.sourceDigest) throw new Error(`The draft at ${directory} is the running source, unchanged (${shortDigest(current.sourceDigest)}). Edit it first.`);
			const raised = await tend.sessions.ask(sessionId, replacementConfirm(stationId, message, { files: draft.manifest.files.length, from: current.sourceDigest, to: draft.sourceDigest }));
			const staged = await record.stage({ askId: raised.id, sessionId, stationId, destinationName: current.destinationName, directory, carried: null,
				expectedSourceDigest: current.sourceDigest, sourceDigest: draft.sourceDigest, manifest: draft.manifest, message });
			return { askId: staged.askId, stationId: staged.stationId, directory, files: draft.manifest.files.length, from: shortDigest(current.sourceDigest), to: shortDigest(draft.sourceDigest), subject: message.subject,
				next: "End your turn. When the person's answer arrives as mail, call landReplacement with this askId." };
		},
	};
	const landReplacement: ActionSection<Region, Card> = {
		description:
			"Land a staged replacement the person allowed: checks their answer on the record, that the draft is still the bytes they saw, then publishes it in place of the running station and returns the receipt. A refused ask, an open ask or a changed draft is refused with the reason. A pending answer means call again with the same askId.",
		access: "station",
		delegable: true,
		input: landReplacementInput,
		run: async (tend: Tend<Region, Card>, input: LandReplacementInput, ctx: ActionProps) => {
			const { sessionId } = agentOf(ctx);
			const staged = await stagedFor(input.askId);
			if (staged === null || staged.sessionId !== sessionId) throw new Error(`No staged replacement of yours for ask "${input.askId}".`);
			if (staged.landed !== null) return staged.landed;
			if (staged.message === undefined) throw new Error("This replacement was staged before commit messages were required; stage it again with replaceStation.");
			confirmedAsk(boardAsksOn(ctx.sessions, sessionId), ctx.id, coreIdOf(staged), { again: "stage the replacement", refused: `the replacement of ${staged.stationId}`, fresh: "draft" });
			if (staged.carried !== null) {
				const carriedReceipt = await landCarried(tend, staged, ctx.machine);
				await record.land(staged.askId, carriedReceipt);
				return carriedReceipt;
			}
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
	const confirmFor = async (staged: StagedReplacement): Promise<SessionAskRequest> => {
		if (staged.carried === null) return stagedConfirm(staged, []);
		const proposal = await proposalOf(staged.stationId, staged.carried).catch(() => null);
		return stagedConfirm(staged, proposal === null ? [] : proposal.changed);
	};
	return { stationSource, replaceStation, landReplacement, confirmFor };
};
