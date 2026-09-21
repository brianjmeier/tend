import type { ActionSection, Tend } from "tend";

import { fileReference, filesReadInput, revealInput } from "./action-inputs";
import type { WorkerCard, WorkerRegion } from "./controller";
import type { DeskBackend, RevealInput } from "./lib/desk-backend";
import type { FilesCompleteInput, FilesListInput, FilesReadInput, FilesSaveInput } from "./lib/desk-types";

/**
 * Pairing on Workers (docs/pairing-on-workers.md): the desk's verbs over the
 * backend the context keeps per Tend handle — four for the user, and the
 * Worker's own two cues (`filesMoved`, `filesReveal`).
 */
export const deskActions = (
	pairing: (tend: Tend<WorkerRegion, WorkerCard>) => DeskBackend,
): Record<string, ActionSection<WorkerRegion, WorkerCard>> => ({
	filesList: {
		description: "List a folder of a Worker's own workspace (its managed clone or shared checkout), without following links. User only.",
		access: "user",
		input: { sessionId: "string", root: "string", path: "string" },
		run: (tend, input: FilesListInput, ctx) => pairing(tend).list(input, ctx),
	},
	filesRead: {
		description: "Read exact UTF-8 from a file of a Worker's own workspace. User only.",
		access: "user",
		input: filesReadInput,
		run: (tend, input: FilesReadInput, ctx) => pairing(tend).read(input, ctx),
	},
	filesSave: {
		description: "Save up to 8 KiB of UTF-8 into a Worker's own workspace at the expected saved revision; a conflict never overwrites. User only.",
		access: "user",
		input: { ...fileReference, expectedRevision: "string", text: "string" },
		run: (tend, input: FilesSaveInput, ctx) => pairing(tend).save(input, ctx),
	},
	filesComplete: {
		description: "Complete an editor buffer of up to 8 KiB through the TypeScript server over a Worker's workspace; off, with the reason, where none is served. User only.",
		access: "user",
		input: { ...fileReference, editorId: "string", version: "number", text: "string", line: "number", column: "number" },
		run: (tend, input: FilesCompleteInput, ctx) => pairing(tend).complete(input, ctx),
	},
	filesMoved: {
		description:
			"Say that you have changed your own workspace's working tree — a checkout, a branch switch, a file written or removed. Tend watches no filesystem, so this is the only way the desk hears: the person's file explorer lists its folders again and any file card of yours that would not open is given another chance. Call it after you put on disk something a card of yours was pointing at. It reads nothing, writes nothing and moves nothing; only your own session's tree can be said to have moved.",
		access: "context",
		input: {},
		run: (tend, _input: Record<string, never>, ctx) => pairing(tend).moved(ctx),
	},
	filesReveal: {
		description:
			"Point the person at a file (and lines) of your own workspace as a cue on the pairing desk. This opens nothing, writes nothing and moves nothing; a new cue replaces the last. Only your own session can be cued.",
		access: "context",
		input: revealInput,
		run: (tend, input: RevealInput, ctx) => pairing(tend).reveal(input, ctx),
	},
});
