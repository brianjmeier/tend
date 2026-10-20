import { loadDurableFile, saveDurableFile } from "./durable-file";

export const SETTLE_REFUSAL = "Wait for the conversation to settle before switching its program.";

export type PendingProgram = { program: string; model: string; failure: string | null };

export type PendingEntries = Readonly<Record<string, PendingProgram>>;

export type PendingPrograms = {
	all(): Promise<PendingEntries>;
	change(edit: (all: PendingEntries) => PendingEntries | null): Promise<void>;
};

const decodePending = (value: unknown): Record<string, PendingProgram> => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("The pending programs file must hold an object.");
	return Object.fromEntries(Object.entries(value).map(([id, raw]) => {
		const record = raw as Partial<PendingProgram>;
		if (typeof record.program !== "string" || typeof record.model !== "string" || (record.failure !== null && typeof record.failure !== "string")) {
			throw new Error(`The pending program for ${id} is malformed.`);
		}
		return [id, { program: record.program, model: record.model, failure: record.failure }];
	}));
};

export const memoryPendingPrograms = (): PendingPrograms => {
	let held: PendingEntries = {};
	return {
		all: async () => held,
		change: async (edit) => {
			held = edit(held) ?? held;
		},
	};
};

export const filePendingPrograms = (path: string): PendingPrograms => {
	let turn: Promise<unknown> = Promise.resolve();
	const read = async (): Promise<PendingEntries> => {
		const loaded = await loadDurableFile(path, { decode: decodePending, missing: () => ({}) });
		if (!loaded.ok) throw new Error(`The pending programs file could not be read: ${loaded.error}`);
		return loaded.value;
	};
	return {
		all: async () => {
			await turn;
			return read();
		},
		change: (edit) => {
			const next = turn.then(async () => {
				const changed = edit(await read());
				if (changed !== null) await saveDurableFile(path, changed);
			});
			turn = next.catch(() => undefined);
			return next;
		},
	};
};
