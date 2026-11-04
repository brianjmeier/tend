import { loadDurableFile, saveDurableFile } from "./lib/durable-file";

import type { CommentLedger } from "./comments";
import type { Standing } from "./pages";

export type Binding = {
	readonly name: string;
	readonly repo: string;
	readonly agent: string | null;
	readonly port: number;
	readonly owner: string;
	readonly board: string;
	readonly standing: Standing;
	readonly drawn: Readonly<Record<string, string>>;
	readonly ledger: CommentLedger;
};

export type BindingStore = {
	load(): Promise<readonly Binding[]>;
	save(bindings: readonly Binding[]): Promise<void>;
};

const isBinding = (value: unknown): value is Binding => {
	if (typeof value !== "object" || value === null) return false;
	const binding = value as Record<string, unknown>;
	return typeof binding.name === "string" && typeof binding.repo === "string" && typeof binding.port === "number" &&
		typeof binding.owner === "string" && typeof binding.board === "string" && typeof binding.standing === "object" &&
		typeof binding.drawn === "object" && typeof binding.ledger === "object";
};

const decode = (value: unknown): readonly Binding[] => {
	const sessions = (value as { sessions?: unknown } | null)?.sessions;
	if (!Array.isArray(sessions) || !sessions.every(isBinding)) throw new Error("The Ogidoc station's sessions file is not a list of sessions.");
	return sessions;
};

export const fileBindingStore = (path: string): BindingStore => ({
	load: async () => {
		const loaded = await loadDurableFile(path, { decode, missing: () => [] });
		if (!loaded.ok) throw new Error(`The Ogidoc station could not read ${path}: ${loaded.error}`);
		return loaded.value;
	},
	save: (bindings) => saveDurableFile(path, { sessions: bindings }),
});
