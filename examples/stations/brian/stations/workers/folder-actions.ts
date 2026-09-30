import type { ActionProps, ActionSection, StationProps, InferActionInput, Tend } from "tend";

import {
	fileWorkerInput,
	folderInput,
	groupWorkersInput,
	newFolderInput,
	orderFoldersInput,
	renameFolderInput,
	sortFolderInput,
} from "./action-inputs";
import type { WorkerCard, WorkerRegion } from "./controller";
import { mayFile, mayShape, refuse, type FilingCaller, type FilingVerdict, type FilingWorker, type StewardRule } from "./folders/folder-access";
import { createFolderId, type FolderStore } from "./folders/worker-folders-store";
import {
	addFolder,
	groupWorkersBy,
	fileWorker,
	orderFolders,
	prune,
	removeFolder,
	renameFolder,
	slotsIn,
	sortFolder,
	type FolderRecord,
	type FolderSort,
} from "./folders/worker-folders";
import type { WorkerRoster } from "./lib/worker-roster";

type Handle = Tend<WorkerRegion, WorkerCard>;
type Section = ActionSection<WorkerRegion, WorkerCard>;

/** The shelf verbs the person may hand to an agent (Q9, 2026-09-30): an
 *  agent reaches one only under a grant its owning context minted, which the
 *  daemon checks and journals on every call (ADR 2026-09-27), so a run it
 *  reaches is in the person's hand. The grant names the operation alone —
 *  the shelf is Workers' own, and the Workers filed come and go. */
const personsToGrant = (section: Section): Section => ({ ...section, access: "user", delegable: true });

const FILED_IN_PERSONS_HAND: FilingVerdict = { ok: true };

/**
 * The folders — the page's fifth grouping: the filing rules read off the
 * roster, the sweep that forgets what nobody sees any more, and the shelf's
 * verbs. `redrawn` and `redrawing` are the station's own redraw, so a folder
 * change is on the page the moment it lands.
 */
export const folderActions = ({
	roster,
	folders,
	steward,
	redrawn,
	redrawing,
}: {
	roster: Pick<WorkerRoster, "entries">;
	folders: FolderStore;
	steward: StewardRule;
	redrawn: (tend: Handle, ctx: StationProps) => Promise<void>;
	redrawing: (section: Section) => Section;
}) => {
	/** The Workers the filing rules read: slot, session, and who delegated it.
	 *  The roster records a supervisor by SESSION (the forest reads it that
	 *  way too), and the rules speak in slots — so it is resolved here, once. */
	const filingWorkers = async (): Promise<readonly FilingWorker[]> => {
		const entries = await roster.entries();
		const slotBySession = new Map(
			entries.flatMap((entry) => (entry.sessionId === undefined ? [] : [[entry.sessionId, entry.slot] as const])),
		);
		return entries.map((entry) => ({
			slot: entry.slot,
			sessionId: entry.sessionId ?? null,
			supervisor: entry.supervisor === null ? null : (slotBySession.get(entry.supervisor) ?? null),
			goal: entry.goal,
		}));
	};

	/** A Worker named by slot or by session id — an agent holds its session
	 *  id and nothing else, so both are answers. */
	const slotOf = (workers: readonly FilingWorker[], workerId: string): string => {
		const found =
			workers.find((worker) => worker.slot === workerId) ??
			workers.find((worker) => worker.sessionId === workerId);
		if (found === undefined) throw new Error("No Worker here answers to that id.");
		return found.slot;
	};

	/** What the page can still see, stamped — and a filing nobody has seen
	 *  for a month forgotten. Written only when it would change, so a loop
	 *  every 30s does not rewrite the record forever. */
	const sweep = async (): Promise<void> => {
		const seen = (await filingWorkers()).map((worker) => worker.slot);
		const record = await folders.read();
		if (JSON.stringify(prune(record, seen).filed) === JSON.stringify(record.filed)) return;
		/* The read above only decides whether to write; the write itself
		   prunes the record the store hands it, so a filing that landed in
		   between is not overwritten. */
		await folders.update((held) => prune(held, seen));
	};

	/** A folder change, drawn the moment it lands so the page never waits for
	 *  the loop. */
	const shelve = async (
		tend: Handle,
		ctx: ActionProps,
		change: (record: FolderRecord) => FolderRecord,
	): Promise<FolderRecord> => {
		const record = await folders.update(change);
		await redrawn(tend, ctx);
		return record;
	};
	/** Removing a folder stays the person's and a steward's alone. */
	const reshelve = async (
		tend: Handle,
		ctx: ActionProps,
		change: (record: FolderRecord) => FolderRecord,
	): Promise<FolderRecord> => {
		refuse(mayShape({ caller: ctx.caller, workers: await filingWorkers(), steward }));
		return shelve(tend, ctx, change);
	};

	/** File a Worker under the verdict the verb carries. */
	const filing = (verdict: (caller: FilingCaller, slot: string, workers: readonly FilingWorker[]) => FilingVerdict) =>
		async (_tend: Handle, input: InferActionInput<typeof fileWorkerInput>, ctx: ActionProps) => {
			const workers = await filingWorkers();
			const slot = slotOf(workers, input.workerId);
			refuse(verdict(ctx.caller, slot, workers));
			const record = await folders.update((held) =>
				fileWorker(held, slot, input.folder ?? null, ...(input.before === undefined ? [] : [slotOf(workers, input.before)])),
			);
			return { folder: record.filed[slot]?.folder ?? null, place: record.filed[slot]?.place ?? null };
		};

	const makeFolder = async (_tend: Handle, input: InferActionInput<typeof newFolderInput>) => {
		let made: { id: string; label: string } | undefined;
		await folders.update((held) => {
			const next = addFolder(held, input.label, createFolderId);
			made = next.folder;
			return next.record;
		});
		return made!;
	};

	const readShelf = async () => {
		const record = await folders.read();
		return {
			folders: record.folders.map((folder) => ({
				...folder,
				sort: record.sort[folder.id] ?? "newest",
				workers: slotsIn(record, folder.id),
			})),
			unfiled: (await filingWorkers())
				.filter((worker) => record.filed[worker.slot] === undefined)
				.map((worker) => worker.slot),
		};
	};

	const actions: Record<string, Section> = {
		folders: {
			description:
				"The folders this station's Workers are filed in: each folder's id, name, the Workers in it in order, and the order it keeps — plus the unfiled. Read this before filing so you name a folder that exists.",
			input: {},
			title: "Folders",
			run: readShelf,
		},
		grantedFolders: personsToGrant({
			description: "The folders Workers are filed in — each folder's id, name, the Workers in it in order, and the order it keeps — plus the unfiled, read in the person's hand under a grant the person's context holds for you.",
			input: {},
			run: readShelf,
		}),
		groupWorkers: personsToGrant({
			description:
				"Choose how the Workers page groups its rows. The sidebar files its rows the same way, so this is one choice for both.",
			input: groupWorkersInput,
			run: (tend, input: InferActionInput<typeof groupWorkersInput>, ctx) =>
				shelve(tend, ctx, (held) => groupWorkersBy(held, input.by)).then(() => ({ by: input.by })),
		}),
		fileWorker: redrawing({
			description:
				"File a Worker in a folder — the page's grouping, and the sidebar's. Keep house: put each Worker you delegate in the folder for the work it belongs to, and put yourself where you belong. You may file yourself and any Worker you delegated; the folders themselves are the person's. Naming `before` places it above that Worker and puts the folder on Manual order.",
			input: fileWorkerInput,
			access: "station",
			run: filing((caller, slot, workers) => mayFile({ caller, slot, workers, steward })),
		}),
		grantedFileWorker: redrawing(personsToGrant({
			description:
				"File any Worker in a folder, in the person's hand — the page's grouping, and the sidebar's. Reached only under a grant the person's context holds for you; naming `before` places it above that Worker and puts the folder on Manual order.",
			input: fileWorkerInput,
			run: filing(() => FILED_IN_PERSONS_HAND),
		})),
		newFolder: redrawing({
			description:
				"Make a folder to file Workers in, or answer the one that already wears that name. Anyone here may make a folder; renaming, removing and reordering them is the person's.",
			input: newFolderInput,
			title: "New folder…",
			access: "station",
			run: makeFolder,
		}),
		grantedNewFolder: redrawing(personsToGrant({
			description: "Make a folder to file Workers in, or answer the one that already wears that name — in the person's hand, reached only under a grant the person's context holds for you.",
			input: newFolderInput,
			run: makeFolder,
		})),
		renameFolder: personsToGrant({
			description: "Rename a folder.",
			input: renameFolderInput,
			run: (tend, input: InferActionInput<typeof renameFolderInput>, ctx) =>
				shelve(tend, ctx, (held) => renameFolder(held, input.folder, input.label)).then(() => ({ folder: input.folder })),
		}),
		removeFolder: {
			description:
				"Remove a folder. The Workers in it come back to Unfiled — removing a folder never archives, kills or touches a Worker.",
			input: folderInput,
			access: "station",
			run: (tend, input: InferActionInput<typeof folderInput>, ctx) =>
				reshelve(tend, ctx, (held) => removeFolder(held, input.folder)).then(() => ({ removed: input.folder })),
		},
		orderFolders: personsToGrant({
			description: "Put the folders' plates in an order.",
			input: orderFoldersInput,
			run: (tend, input: InferActionInput<typeof orderFoldersInput>, ctx) =>
				shelve(tend, ctx, (held) => orderFolders(held, input.folders)).then((record) => ({
					folders: record.folders.map((folder) => folder.id),
				})),
		}),
		sortFolder: personsToGrant({
			description: "Choose the order a folder keeps: manual, name, newest, active or state.",
			input: sortFolderInput,
			run: (tend, input: InferActionInput<typeof sortFolderInput>, ctx) =>
				shelve(tend, ctx, (held) =>
					(input.folder === undefined ? held.folders.map((folder) => folder.id) : [input.folder]).reduce(
						(record, id) => sortFolder(record, id, input.by as FolderSort),
						held,
					),
				).then(() => ({ folder: input.folder ?? null, by: input.by })),
		}),
	};
	return { sweep, actions };
};
