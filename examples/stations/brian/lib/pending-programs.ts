import { loadDurableFile, saveDurableFile } from "./durable-file";

export const SETTLE_REFUSAL = "Wait for the conversation to settle before switching its program.";

export type PendingProgram = { program: string; model: string; failure: string | null };

export type PendingPrograms = {
	all(): Promise<Readonly<Record<string, PendingProgram>>>;
	set(sessionId: string, pending: PendingProgram): Promise<void>;
	clear(sessionId: string): Promise<void>;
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

const withEntry = (all: Readonly<Record<string, PendingProgram>>, sessionId: string, pending: PendingProgram | null): Record<string, PendingProgram> => {
	const { [sessionId]: _replaced, ...rest } = all;
	return pending === null ? rest : { ...rest, [sessionId]: pending };
};

export const memoryPendingPrograms = (): PendingPrograms => {
	let held: Record<string, PendingProgram> = {};
	return {
		all: async () => held,
		set: async (sessionId, pending) => { held = withEntry(held, sessionId, pending); },
		clear: async (sessionId) => { held = withEntry(held, sessionId, null); },
	};
};

export const filePendingPrograms = (path: string): PendingPrograms => {
	let turn: Promise<unknown> = Promise.resolve();
	const read = async (): Promise<Record<string, PendingProgram>> => {
		const loaded = await loadDurableFile(path, { decode: decodePending, missing: () => ({}) });
		if (!loaded.ok) throw new Error(`The pending programs file could not be read: ${loaded.error}`);
		return loaded.value;
	};
	const change = (pending: (all: Readonly<Record<string, PendingProgram>>) => Record<string, PendingProgram>): Promise<void> => {
		const next = turn.then(async () => saveDurableFile(path, pending(await read())));
		turn = next.catch(() => undefined);
		return next;
	};
	return {
		all: async () => {
			await turn;
			return read();
		},
		set: (sessionId, pending) => change((all) => withEntry(all, sessionId, pending)),
		clear: (sessionId) => change((all) => withEntry(all, sessionId, null)),
	};
};
