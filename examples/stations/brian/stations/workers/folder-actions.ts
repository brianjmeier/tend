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
import { mayFile, mayShape, refuse, type FilingWorker, type StewardRule } from "./folders/folder-access";
import { handOf } from "./lib/caller";
import { createFolderId, type FolderStore } from "./folders/worker-folders-store";
import {
	addFolder,
	groupWorkersBy,
	fileWorker,
	orderFolders,
	prune,
	removeFolder,
	renameFolder,
	sameLabel,
	slotsIn,
	sortFolder,
	type FolderRecord,
	type FolderSort,
} from "./folders/worker-folders";
import type { DirectProposal } from "./lib/tidy-requests";
import type { WorkerRoster } from "./lib/worker-roster";

type Handle = Tend<WorkerRegion, WorkerCard>;
type Section = ActionSection<WorkerRegion, WorkerCard>;

export const folderActions = ({
	roster,
	folders,
	steward,
	redrawn,
	redrawing,
	now,
}: {
	roster: Pick<WorkerRoster, "entries">;
	folders: FolderStore;
	steward: StewardRule;
	redrawn: (tend: Handle, ctx: StationProps) => Promise<void>;
	redrawing: (section: Section) => Section;
	now: () => number;
}) => {
	const stamp = (): string => new Date(now()).toISOString();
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

	const slotOf = (workers: readonly FilingWorker[], workerId: string): string => {
		const found =
			workers.find((worker) => worker.slot === workerId) ??
			workers.find((worker) => worker.sessionId === workerId);
		if (found === undefined) throw new Error("No Worker here answers to that id.");
		return found.slot;
	};

	const sweep = async (): Promise<void> => {
		const seen = (await filingWorkers()).map((worker) => worker.slot);
		const record = await folders.read();
		if (JSON.stringify(prune(record, seen, new Date(now())).filed) === JSON.stringify(record.filed)) return;
		await folders.update((held) => prune(held, seen, new Date(now())));
	};

	const reshelve = async (
		tend: Handle,
		ctx: ActionProps,
		change: (record: FolderRecord) => FolderRecord,
	): Promise<FolderRecord> => {
		refuse(mayShape({ caller: handOf(ctx.caller, ctx.sessions), workers: await filingWorkers(), steward }));
		const record = await folders.update(change);
		await redrawn(tend, ctx);
		return record;
	};

	const folderNamed = (record: FolderRecord, named: string): string => {
		const folder = record.folders.find((candidate) => candidate.id === named) ?? record.folders.find((candidate) => sameLabel(candidate.label, named));
		if (folder === undefined) throw new Error(`No folder is called “${named}”.`);
		return folder.id;
	};
	const applyDirect = async (proposal: DirectProposal): Promise<void> => {
		if (proposal.kind === "newFolder") {
			await folders.update((held) => addFolder(held, proposal.name, createFolderId).record);
			return;
		}
		if (proposal.kind === "renameFolder") {
			await folders.update((held) => renameFolder(held, folderNamed(held, proposal.folder), proposal.name));
			return;
		}
		const slot = slotOf(await filingWorkers(), proposal.workerId);
		await folders.update((held) => fileWorker(held, slot, folderNamed(held, proposal.folder), stamp()));
	};
	const carryFiling = async (from: string, to: string): Promise<void> => {
		await folders.update((held) => {
			const filing = held.filed[from];
			return filing === undefined ? held : fileWorker(held, to, filing.folder, stamp());
		});
	};

	const actions: Record<string, Section> = {
		folders: {
			description:
				"The folders this station's Workers are filed in: each folder's id, name, the Workers in it in order, and the order it keeps — plus the unfiled. Read this before filing so you name a folder that exists.",
			input: {},
			title: "Folders",
			access: "all",
			run: async () => {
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
			},
		},
		groupWorkers: {
			description:
				"Choose how the Workers page groups its rows. The sidebar files its rows the same way, so this is one choice for both.",
			input: groupWorkersInput,
			access: "station",
			delegable: true,
			run: (tend, input: InferActionInput<typeof groupWorkersInput>, ctx) =>
				reshelve(tend, ctx, (held) => groupWorkersBy(held, input.by)).then(() => ({ by: input.by })),
		},
		fileWorker: redrawing({
			description:
				"File a Worker in a folder — the page's grouping, and the sidebar's. Keep house: put each Worker you delegate in the folder for the work it belongs to, and put yourself where you belong. You may file yourself and any Worker you delegated; the folders themselves are the person's. Naming `before` places it above that Worker and puts the folder on Manual order.",
			input: fileWorkerInput,
			access: "station",
			delegable: true,
			run: async (_tend, input: InferActionInput<typeof fileWorkerInput>, ctx) => {
				const workers = await filingWorkers();
				const slot = slotOf(workers, input.workerId);
				refuse(mayFile({ caller: handOf(ctx.caller, ctx.sessions), slot, workers, steward }));
				const record = await folders.update((held) =>
					fileWorker(held, slot, input.folder ?? null, stamp(), ...(input.before === undefined ? [] : [slotOf(workers, input.before)])),
				);
				return { folder: record.filed[slot]?.folder ?? null, place: record.filed[slot]?.place ?? null };
			},
		}),
		newFolder: redrawing({
			description:
				"Make a folder to file Workers in, or answer the one that already wears that name. Anyone here may make a folder; renaming, removing and reordering them is the person's.",
			input: newFolderInput,
			title: "New folder…",
			access: "station",
			delegable: true,
			run: async (_tend, input: InferActionInput<typeof newFolderInput>) => {
				let made: { id: string; label: string } | undefined;
				await folders.update((held) => {
					const next = addFolder(held, input.label, createFolderId);
					made = next.folder;
					return next.record;
				});
				return made!;
			},
		}),
		renameFolder: {
			description: "Rename a folder.",
			input: renameFolderInput,
			access: "station",
			delegable: true,
			run: (tend, input: InferActionInput<typeof renameFolderInput>, ctx) =>
				reshelve(tend, ctx, (held) => renameFolder(held, input.folder, input.label)).then(() => ({ folder: input.folder })),
		},
		removeFolder: {
			description:
				"Remove a folder. The Workers in it come back to Unfiled — removing a folder never archives, kills or touches a Worker.",
			input: folderInput,
			access: "station",
			delegable: true,
			run: (tend, input: InferActionInput<typeof folderInput>, ctx) =>
				reshelve(tend, ctx, (held) => removeFolder(held, input.folder)).then(() => ({ removed: input.folder })),
		},
		orderFolders: {
			description: "Put the folders' plates in an order.",
			input: orderFoldersInput,
			access: "station",
			run: (tend, input: InferActionInput<typeof orderFoldersInput>, ctx) =>
				reshelve(tend, ctx, (held) => orderFolders(held, input.folders)).then((record) => ({
					folders: record.folders.map((folder) => folder.id),
				})),
		},
		sortFolder: {
			description: "Choose the order a folder keeps: manual, name, newest, active or state.",
			input: sortFolderInput,
			access: "station",
			delegable: true,
			run: (tend, input: InferActionInput<typeof sortFolderInput>, ctx) =>
				reshelve(tend, ctx, (held) =>
					(input.folder === undefined ? held.folders.map((folder) => folder.id) : [input.folder]).reduce(
						(record, id) => sortFolder(record, id, input.by as FolderSort),
						held,
					),
				).then(() => ({ folder: input.folder ?? null, by: input.by })),
		},
	};
	return { sweep, actions, applyDirect, carryFiling };
};
