import type { ActionProps, ActionSection, StationProps, InferActionInput, Tend } from "tend";

import {
	fileWorkerInput,
	fileWorkersInput,
	folderInput,
	groupWorkersInput,
	newFolderInput,
	newFoldersInput,
	orderFoldersInput,
	renameFolderInput,
	sortFolderInput,
} from "./action-inputs";
import type { WorkerCard, WorkerRegion } from "./controller";
import { mayFile, mayShape, refuse, type FilingWorker, type StewardRule } from "./folders/folder-access";
import { handOf } from "./lib/caller";
import type { FolderStore } from "./folders/worker-folders-store";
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

export const folderActions = ({
	roster,
	folders,
	steward,
	redrawn,
	redrawing,
	now,
	newId,
}: {
	roster: Pick<WorkerRoster, "entries">;
	folders: FolderStore;
	steward: StewardRule;
	redrawn: (tend: Handle, ctx: StationProps) => Promise<void>;
	redrawing: (section: Section) => Section;
	now: () => number;
	newId: () => string;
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

	const carryFiling = async (from: string, to: string): Promise<void> => {
		await folders.update((held) => {
			const filing = held.filed[from];
			return filing === undefined ? held : fileWorker(held, to, filing.folder, stamp());
		});
	};

	const fileMany = async (input: InferActionInput<typeof fileWorkersInput>, ctx: ActionProps) => {
		const workers = await filingWorkers();
		const caller = handOf(ctx.caller, ctx.sessions);
		const filings = input.filings.map((filing) => {
			const slot = slotOf(workers, filing.workerId);
			refuse(mayFile({ caller, slot, workers, steward }));
			return { filing, slot, before: filing.before === undefined ? undefined : slotOf(workers, filing.before) };
		});
		const record = await folders.update((held) => filings.reduce(
			(record, { filing, slot, before }) => fileWorker(record, slot, filing.folder ?? null, stamp(), ...(before === undefined ? [] : [before])),
			held,
		));
		return { filed: filings.map(({ slot }) => ({ slot, folder: record.filed[slot]?.folder ?? null, place: record.filed[slot]?.place ?? null })) };
	};

	const makeMany = async (input: InferActionInput<typeof newFoldersInput>) => {
		const made: Array<{ id: string; label: string }> = [];
		await folders.update((held) => input.labels.reduce((record, label) => {
			const next = addFolder(record, label, newId);
			made.push(next.folder);
			return next.record;
		}, held));
		return { folders: made };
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
				"File one Worker in a folder. For more than one row, use fileWorkers so the folders file is written once and the page redraws once.",
			input: fileWorkerInput,
			access: "station",
			delegable: true,
			run: async (_tend, input: InferActionInput<typeof fileWorkerInput>, ctx) => {
				const answer = await fileMany({ filings: [input] }, ctx);
				const [filed] = answer.filed;
				return { folder: filed?.folder ?? null, place: filed?.place ?? null };
			},
		}),
		fileWorkers: redrawing({
			description:
				"File Workers in folders — the page's grouping, and the sidebar's — with one folders-file write and one redraw. Keep house: put each Worker you delegate in the folder for the work it belongs to, and put yourself where you belong. You may file yourself and any Worker you delegated; the folders themselves are the person's. Naming `before` places it above that Worker and puts the folder on Manual order.",
			input: fileWorkersInput,
			access: "station",
			delegable: true,
			run: async (_tend, input: InferActionInput<typeof fileWorkersInput>, ctx) => fileMany(input, ctx),
		}),
		newFolder: redrawing({
			description:
				"Make one folder to file Workers in, or answer the one that already wears that name. Use newFolders for a batch.",
			input: newFolderInput,
			title: "New folder…",
			access: "station",
			delegable: true,
			run: async (_tend, input: InferActionInput<typeof newFolderInput>) => {
				const answer = await makeMany({ labels: [input.label] });
				return answer.folders[0]!;
			},
		}),
		newFolders: redrawing({
			description:
				"Make folders to file Workers in, or answer the ones that already wear those names, with one folders-file write and one redraw. Anyone here may make folders; renaming, removing and reordering them is the person's.",
			input: newFoldersInput,
			title: "New folders…",
			access: "station",
			delegable: true,
			run: async (_tend, input: InferActionInput<typeof newFoldersInput>) => makeMany(input),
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
	return { sweep, actions, carryFiling };
};
