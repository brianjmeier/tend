import type { ActionSection, Tend } from "tend";

import { fileReference, filesReadInput, revealInput } from "./action-inputs";
import type { WorkerCard, WorkerRegion } from "./controller";
import type { DeskBackend, RevealInput } from "./lib/desk-backend";
import type { FilesCompleteInput, FilesGrepInput, FilesIndexInput, FilesListInput, FilesReadInput, FilesSaveInput, FilesStatusInput, FilesSymbolsInput } from "./lib/desk-types";

/**
 * Pairing on Workers (docs/pairing-on-workers.md): the desk's verbs over the
 * backend the station keeps per Tend handle — eight for the user (the
 * listing, reading, saving and completing; what git says, every path, the
 * lines holding words, what the language server knows by a name), and the
 * Worker's own two cues (`filesMoved`, `filesReveal`).
 */
export const deskActions = (
	pairing: (tend: Tend<WorkerRegion, WorkerCard>) => DeskBackend,
): Record<string, ActionSection<WorkerRegion, WorkerCard>> => ({
	filesList: {
		description: "List a folder of a Worker's own workspace (its managed clone or shared checkout), without following links.",
		access: "user",
		delegable: true,
		input: { sessionId: "string", root: "string", path: "string" },
		run: (tend, input: FilesListInput, ctx) => pairing(tend).list(input, ctx),
	},
	filesStatus: {
		description: "What git says about a Worker's own workspace right now: the branch, the head and every changed path. The desk asks while it is looking, so a checkout or an edit made in a terminal reaches the file tree.",
		access: "user",
		delegable: true,
		input: { sessionId: "string", root: "string" },
		run: (tend, input: FilesStatusInput, ctx) => pairing(tend).status(input, ctx),
	},
	filesIndex: {
		description: "Every file path under a Worker's own workspace, for finding one by name from anywhere in the tree: git's tracked and untracked files where the workspace is a repository, a bounded walk of its folders where it is not.",
		access: "user",
		delegable: true,
		input: { sessionId: "string", root: "string" },
		run: (tend, input: FilesIndexInput, ctx) => pairing(tend).index(input, ctx),
	},
	filesGrep: {
		description: "The lines under a Worker's own workspace holding some words as plain text: git's grep over tracked and untracked files (ignored left out), grep -r outside a repository. Case matters only when the words have a capital.",
		access: "user",
		delegable: true,
		input: { sessionId: "string", root: "string", query: "string" },
		run: (tend, input: FilesGrepInput, ctx) => pairing(tend).grep(input, ctx),
	},
	filesSymbols: {
		description: "What the TypeScript language server knows by a name across a Worker's own workspace (functions, classes, types…); off, with the reason, where completion is. The desk hands it the file it is showing so the server has a project to look in.",
		access: "user",
		delegable: true,
		input: { sessionId: "string", root: "string", query: "string", anchorPath: { type: "string", optional: true, description: "The file the desk is showing, opened in the server first when it holds none." } },
		run: (tend, input: FilesSymbolsInput, ctx) => pairing(tend).symbols(input, ctx),
	},
	filesRead: {
		description: "Read exact UTF-8 from a file of a Worker's own workspace.",
		access: "user",
		delegable: true,
		input: filesReadInput,
		run: (tend, input: FilesReadInput, ctx) => pairing(tend).read(input, ctx),
	},
	filesSave: {
		description: "Save up to 48 KiB of UTF-8 into a Worker's own workspace at the expected saved revision; a conflict never overwrites.",
		access: "user",
		delegable: true,
		input: { ...fileReference, expectedRevision: "string", text: "string" },
		run: (tend, input: FilesSaveInput, ctx) => pairing(tend).save(input, ctx),
	},
	filesComplete: {
		description: "Complete an editor buffer of up to 48 KiB through the TypeScript server over a Worker's workspace; off, with the reason, where none is served.",
		access: "user",
		delegable: true,
		input: { ...fileReference, editorId: "string", version: "number", text: "string", line: "number", column: "number" },
		run: (tend, input: FilesCompleteInput, ctx) => pairing(tend).complete(input, ctx),
	},
	filesMoved: {
		description:
			"Say that you have changed your own workspace's working tree — a checkout, a branch switch, a file written or removed. Tend watches no filesystem: the desk asks git about the tree only while the person's file region is open and the window is in front, seconds apart, so this is the sure way and the immediate one for the desk to hear: the person's file explorer lists its folders again and any file card of yours that would not open is given another chance. Call it after you put on disk something a card of yours was pointing at. It reads nothing, writes nothing and moves nothing; only your own session's tree can be said to have moved.",
		access: "station",
		input: {},
		run: (tend, _input: Record<string, never>, ctx) => pairing(tend).moved(ctx),
	},
	filesReveal: {
		description:
			"Point the person at a file (and lines) of your own workspace as a cue on the pairing desk. This opens nothing, writes nothing and moves nothing; a new cue replaces the last. Only your own session can be cued.",
		access: "station",
		input: revealInput,
		run: (tend, input: RevealInput, ctx) => pairing(tend).reveal(input, ctx),
	},
});
