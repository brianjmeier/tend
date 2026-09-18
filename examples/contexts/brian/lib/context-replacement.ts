// context-replacement.ts — a Worker changes the context that runs it: the
// owner's source is copied into a draft the Worker edits, and a replacement is
// staged behind one press of Brian's (ADR 2026-09-16, agent context
// replacement). The record of staged replacements is one durable file; the
// press is an ordinary confirm ask to Brian, so the answer reaches the Worker
// as mail and the landing verb trusts the asks record, never the agent.
import { lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { ActionProps, ActionSection, ContextChangeMessage, ContextLoadManifest, ContextLoadReceipt, Tend } from "tend";

import { confirmedAsk, requestIdOf, shortDigest, type Ask, type Party } from "./asks";
import { callerOf } from "./caller";
import { isRecord } from "./decode";
import { loadDurableFile, saveDurableFile } from "./durable-file";
import { inside, stateRoot } from "./private-state";

export type ContextDraftFile = { readonly path: string; readonly contents: string };

/** One staged replacement: what was read, what the Worker drafted, the ask
 *  that guards it, and the receipt once it landed. */
export type StagedReplacement = {
	readonly askId: string;
	readonly sessionId: string;
	readonly contextId: string;
	readonly destinationName: string;
	readonly directory: string;
	readonly expectedSourceDigest: string;
	readonly sourceDigest: string;
	readonly manifest: ContextLoadManifest;
	/** The commit message the Worker wrote for it; the daemon records it beside the landing (WC-08). */
	readonly message: ContextChangeMessage;
	readonly stagedAt: string;
	readonly landed: ContextLoadReceipt | null;
};

type File = { version: 1; replacements: StagedReplacement[] };
const VERSION = 1;
const EMPTY: File = { version: VERSION, replacements: [] };
const NAME = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
const CONTEXT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;
const MAXIMUM_FILES = 4096;
const SUBJECT_CHARACTERS = 72;
const BODY_BYTES = 4096;
const MAXIMUM_BYTES = 64 * 1024 * 1024;

export const replacementsPath = (environment: Readonly<Record<string, string | undefined>> = process.env): string =>
	stateRoot(environment, "context-replacements.json");
/** Where a Worker's draft of a context lives: outside its checkout, so the
 *  draft never shows up in its git status, and under a path the source
 *  filesystem accepts (no dot-names on the way down). */
export const draftsRoot = (environment: Readonly<Record<string, string | undefined>> = process.env): string =>
	stateRoot(environment, "context-drafts");
export const draftDirectory = (sessionId: string, contextId: string, environment?: Readonly<Record<string, string | undefined>>): string =>
	join(draftsRoot(environment), sessionId.replace(/[^A-Za-z0-9_-]/g, "_"), contextId);

const decodeFile = (path: string) => ({
	decode: (value: unknown): File => {
		if (!isRecord(value) || value.version !== VERSION || !Array.isArray(value.replacements)) throw new Error(`${path} does not read as the context replacements record.`);
		return { version: VERSION, replacements: value.replacements as StagedReplacement[] };
	},
});

export const replacementsRecord = (options: { path?: string; now?: () => string } = {}) => {
	const path = options.path ?? replacementsPath();
	const now = options.now ?? (() => new Date().toISOString());
	const read = async (): Promise<File> => {
		const loaded = await loadDurableFile<File>(path, { ...decodeFile(path), missing: () => EMPTY });
		if (!loaded.ok) throw loaded.cause;
		return loaded.value;
	};
	return {
		path,
		now,
		find: async (askId: string): Promise<StagedReplacement | null> => (await read()).replacements.find((candidate) => candidate.askId === askId) ?? null,
		stage: async (staged: Omit<StagedReplacement, "stagedAt" | "landed">): Promise<StagedReplacement> => {
			const record = await read();
			const opened: StagedReplacement = { ...staged, stagedAt: now(), landed: null };
			await saveDurableFile(path, { version: VERSION, replacements: [...record.replacements, opened] });
			return opened;
		},
		land: async (askId: string, receipt: ContextLoadReceipt): Promise<StagedReplacement> => {
			const record = await read();
			const standing = record.replacements.find((candidate) => candidate.askId === askId);
			if (standing === undefined) throw new Error(`No staged replacement for ask "${askId}".`);
			const landed = { ...standing, landed: receipt };
			await saveDurableFile(path, { version: VERSION, replacements: record.replacements.map((candidate) => (candidate.askId === askId ? landed : candidate)) });
			return landed;
		},
	};
};

/** Paths in byte order, as the daemon's digest walks them. */
const byPath = (left: { readonly path: string }, right: { readonly path: string }): number => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0);

/** The daemon's content identity for a tree (context-transfer.ts): a
 *  length-prefixed stream of sorted paths and bytes. Spelled here so a
 *  Worker's draft is digested exactly as the owner will digest it. */
export const digestTree = (files: readonly { readonly path: string; readonly bytes: Uint8Array }[]): string => {
	const digest = new Bun.CryptoHasher("sha256");
	digest.update("tend-context-transfer-v1\0");
	for (const file of [...files].sort(byPath)) {
		const path = Buffer.from(file.path, "utf8");
		digest.update(`${path.byteLength}:`);
		digest.update(path);
		digest.update(`${file.bytes.byteLength}:`);
		digest.update(file.bytes);
	}
	return digest.digest("hex");
};

/** Read a draft as the source filesystem will: every regular file under it,
 *  no symlink, no dot-name, no `.bak`, no `node_modules`; the manifest a
 *  remote source must declare and the digest the owner will compute. */
export const readDraft = async (directory: string): Promise<{ manifest: ContextLoadManifest; sourceDigest: string; files: ContextDraftFile[] }> => {
	const collected: { path: string; bytes: Uint8Array }[] = [];
	let total = 0;
	const visit = async (current: string, prefix: string): Promise<void> => {
		for (const name of (await readdir(current)).sort()) {
			if (!NAME.test(name) || name.toLowerCase().endsWith(".bak") || name.toLowerCase() === "node_modules") {
				throw new Error(`${join(current, name)} cannot be published: the name is one the source filesystem refuses (a dot-name, .bak, node_modules).`);
			}
			const path = join(current, name);
			const stat = await lstat(path);
			if (stat.isSymbolicLink()) throw new Error(`${path} cannot be published: it is a symlink. Copy what it points at into the draft.`);
			if (stat.isDirectory()) {
				await visit(path, prefix === "" ? name : `${prefix}/${name}`);
				continue;
			}
			if (!stat.isFile()) throw new Error(`${path} cannot be published: it is not a regular file.`);
			const bytes = await readFile(path);
			total += bytes.byteLength;
			if (collected.length >= MAXIMUM_FILES || total > MAXIMUM_BYTES) throw new Error(`The draft at ${directory} exceeds the source bounds (${MAXIMUM_FILES} files, ${MAXIMUM_BYTES} bytes).`);
			collected.push({ path: prefix === "" ? name : `${prefix}/${name}`, bytes });
		}
	};
	await visit(directory, "");
	if (!collected.some((file) => file.path === "tend.context.ts")) throw new Error(`The draft at ${directory} has no tend.context.ts.`);
	return draftOf(collected);
};

/** A tree's manifest, digest and encoded files from the bytes in hand — what `readDraft` answers for the same files on disk. */
export const draftOf = (collected: readonly { readonly path: string; readonly bytes: Uint8Array }[]): { manifest: ContextLoadManifest; sourceDigest: string; files: ContextDraftFile[] } => {
	const files = [...collected].sort(byPath);
	return {
		manifest: { version: 1, files: files.map((file) => ({ path: file.path, byteLength: file.bytes.byteLength, sha256: new Bun.CryptoHasher("sha256").update(file.bytes).digest("hex") })) },
		sourceDigest: digestTree(files),
		files: files.map((file) => ({ path: file.path, contents: Buffer.from(file.bytes).toString("base64") })),
	};
};

/** Lay the owner's files down as a fresh draft; whatever stood there is gone. */
export const writeDraft = async (directory: string, files: readonly ContextDraftFile[]): Promise<void> => {
	await rm(directory, { recursive: true, force: true });
	await mkdir(directory, { recursive: true, mode: 0o700 });
	for (const file of files) {
		if (file.path.split("/").some((part) => !NAME.test(part))) throw new Error(`The owner's file ${JSON.stringify(file.path)} has a path the draft cannot hold.`);
		const target = join(directory, ...file.path.split("/"));
		await mkdir(dirname(target), { recursive: true, mode: 0o700 });
		await writeFile(target, Buffer.from(file.contents, "base64"), { mode: 0o600 });
	}
};

const insideDrafts = (directory: string, sessionId: string, environment?: Readonly<Record<string, string | undefined>>): string => {
	const root = join(draftsRoot(environment), sessionId.replace(/[^A-Za-z0-9_-]/g, "_"));
	return inside(root, directory, `${directory} is not one of this Worker's drafts (under ${root}).`);
};

export const contextSourceInput = {
	contextId: { type: "string" as const, description: "The running context to copy the source of — workers, prs, backlog…" },
} as const;
export const replaceContextInput = {
	contextId: { type: "string" as const, description: "The running context the draft replaces." },
	directory: { type: "string" as const, optional: true, description: "The draft to publish; defaults to the copy contextSource made for this context." },
	message: {
		type: "object" as const,
		description: "The commit message for the change, as you would write it for git: it is what Brian presses on and what the context's history keeps.",
		properties: {
			subject: { type: "string" as const, description: "One line in the imperative, at most 72 characters: what the change does." },
			body: { type: "string" as const, optional: true, description: "Why the change is made and what you tested; blank lines between paragraphs." },
		},
	},
} as const;
export const landReplacementInput = {
	askId: { type: "string" as const, description: "The ask replaceContext returned, once Brian's answer reached you as mail." },
} as const;

export type ContextSourceInput = { contextId: string };
export type ReplaceContextInput = { contextId: string; directory?: string; message: ContextChangeMessage };
export type LandReplacementInput = { askId: string };

/** The ask Brian presses: the subject is the question, the body and the
 *  tree's numbers follow it. */
export const replacementQuestion = (contextId: string, message: ContextChangeMessage, tree: { files: number; from: string; to: string }): string => {
	const body = message.body === undefined ? "" : `\n\n${message.body}`;
	return `Replace context ${contextId}: ${message.subject}?${body}\n\n${tree.files} files, ${shortDigest(tree.from)} → ${shortDigest(tree.to)}; Tend builds it first and refuses a tree that does not compile.`;
};

/** The message as the daemon will accept it: a one-line subject of at most
 *  72 characters, a body of at most 4 KB, both trimmed. */
export const commitMessageOf = (message: ContextChangeMessage): ContextChangeMessage => {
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
	/** The asks record and the verb that opens one to Brian, as Workers mounts them. */
	asks: {
		find(id: string): Ask | null;
		open(ask: Omit<Ask, "askedAt" | "answer">): Ask;
	};
	askIdFor?: () => string;
	environment?: Readonly<Record<string, string | undefined>>;
};

const agentOf = (ctx: ActionProps): { sessionId: string } => {
	const caller = callerOf(ctx.caller);
	if (caller.kind !== "agent") throw new Error("Only a Worker changes a context from its own session; Brian edits the source where it lives.");
	return { sessionId: caller.sessionId };
};

/** The three verbs, for a context to mount. */
export const replacementActions = <Region, Card>(options: ReplacementActionsOptions) => {
	const record = options.record ?? replacementsRecord();
	const askIdFor = options.askIdFor ?? (() => `ask:${crypto.randomUUID()}`);
	const contextSource: ActionSection<Region, Card> = {
		description:
			"Copy a running context's source into a draft of your own (a fresh copy — call it once, before editing) and learn the digest a replacement must name. Answers the draft's absolute path, the file count and the digest. Edit the draft with your ordinary tools, then replaceContext. See the brian-worker-tend-changes skill.",
		access: "context",
		input: contextSourceInput,
		run: async (tend: Tend<Region, Card>, input: ContextSourceInput, ctx: ActionProps) => {
			const { sessionId } = agentOf(ctx);
			if (!CONTEXT_ID.test(input.contextId)) throw new Error(`"${input.contextId}" is not a context id.`);
			const read = await tend.contexts.source({ contextId: input.contextId, files: true });
			const directory = draftDirectory(sessionId, input.contextId, options.environment);
			await writeDraft(directory, read.files ?? []);
			return { contextId: read.contextId, destinationName: read.destinationName, sourceDigest: read.sourceDigest, directory, files: read.manifest.files.length };
		},
	};
	const replaceContext: ActionSection<Region, Card> = {
		description:
			"Stage your draft as a replacement of the running context and ask Brian for the one press that lands it. Reads the draft as the daemon will (no symlinks, no dot-names), refuses an unchanged draft, then opens a confirm ask on your row with your commit message: the subject is what he presses on, the body is one click away. End your turn; his answer reaches you as mail — then call landReplacement with the askId. Nothing changes until he allows it; when it lands, the daemon records the message beside the change in the context's history.",
		access: "context",
		input: replaceContextInput,
		run: async (tend: Tend<Region, Card>, input: ReplaceContextInput, ctx: ActionProps) => {
			const { sessionId } = agentOf(ctx);
			if (!CONTEXT_ID.test(input.contextId)) throw new Error(`"${input.contextId}" is not a context id.`);
			const message = commitMessageOf(input.message);
			const directory = insideDrafts(input.directory ?? draftDirectory(sessionId, input.contextId, options.environment), sessionId, options.environment);
			const current = await tend.contexts.source({ contextId: input.contextId });
			const draft = await readDraft(directory);
			if (draft.sourceDigest === current.sourceDigest) throw new Error(`The draft at ${directory} is the running source, unchanged (${shortDigest(current.sourceDigest)}). Edit it first.`);
			const askId = askIdFor();
			const from: Party = { kind: "session", id: sessionId };
			const question = replacementQuestion(input.contextId, message, { files: draft.manifest.files.length, from: current.sourceDigest, to: draft.sourceDigest });
			options.asks.open({ id: askId, from, about: { kind: "context", id: input.contextId }, to: { kind: "you" }, question, kind: "confirm", options: [] });
			const staged = await record.stage({ askId, sessionId, contextId: input.contextId, destinationName: current.destinationName, directory,
				expectedSourceDigest: current.sourceDigest, sourceDigest: draft.sourceDigest, manifest: draft.manifest, message });
			return { askId: staged.askId, contextId: staged.contextId, directory, files: draft.manifest.files.length, from: shortDigest(current.sourceDigest), to: shortDigest(draft.sourceDigest), subject: message.subject,
				next: "End your turn. When Brian's answer arrives as mail, call landReplacement with this askId." };
		},
	};
	const landReplacement: ActionSection<Region, Card> = {
		description:
			"Land a staged replacement Brian allowed: checks his answer on the record, that the draft is still the bytes he saw, then publishes it in place of the running context and returns the receipt. A refused ask, an open ask or a changed draft is refused with the reason. A pending answer means call again with the same askId.",
		access: "context",
		input: landReplacementInput,
		run: async (tend: Tend<Region, Card>, input: LandReplacementInput, ctx: ActionProps) => {
			const { sessionId } = agentOf(ctx);
			const staged = await record.find(input.askId);
			if (staged === null || staged.sessionId !== sessionId) throw new Error(`No staged replacement of yours for ask "${input.askId}".`);
			if (staged.landed !== null) return staged.landed;
			/* A record written before WC-08 carries no message; the daemon's refusal would blame the Worker's input. */
			if (staged.message === undefined) throw new Error("This replacement was staged before commit messages were required; stage it again with replaceContext.");
			confirmedAsk(options.asks, staged.askId, { again: "stage the replacement", refused: `the replacement of ${staged.contextId}`, fresh: "draft" });
			const draft = await readDraft(staged.directory);
			if (draft.sourceDigest !== staged.sourceDigest) throw new Error(`The draft at ${staged.directory} changed since Brian saw it (${shortDigest(staged.sourceDigest)} → ${shortDigest(draft.sourceDigest)}). Stage it again.`);
			const receipt = await tend.contexts.load({
				requestId: requestIdOf("replace", staged.askId),
				source: { machine: ctx.machine, directory: staged.directory, expectedManifest: staged.manifest },
				destinationName: staged.destinationName,
				operation: { kind: "replace", expectedContextId: staged.contextId, expectedSourceDigest: staged.expectedSourceDigest },
				change: staged.message,
			});
			await record.land(staged.askId, receipt);
			return receipt;
		},
	};
	return { contextSource, replaceContext, landReplacement };
};
