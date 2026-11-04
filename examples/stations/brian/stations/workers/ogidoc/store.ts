import { loadDurableFile, saveDurableFile } from "../lib/durable-file";

import type { CommentLedger } from "./comments";
import type { Standing } from "./pages";

export type Binding = {
	readonly session: string;
	readonly name: string;
	readonly repo: string;
	readonly port: number;
	readonly board: string;
	readonly standing: Standing;
	readonly drawn: Readonly<Record<string, string>>;
	readonly ledger: CommentLedger;
	readonly handed: string | null;
};

export type BindingStore = {
	load(): Promise<readonly Binding[]>;
	save(bindings: readonly Binding[]): Promise<void>;
};

const isBinding = (value: unknown): value is Binding => {
	if (typeof value !== "object" || value === null) return false;
	const binding = value as Record<string, unknown>;
	return typeof binding.session === "string" && typeof binding.name === "string" && typeof binding.repo === "string" && typeof binding.port === "number" &&
		typeof binding.board === "string" && typeof binding.standing === "object" && typeof binding.drawn === "object" &&
		typeof binding.ledger === "object" && (binding.handed === null || typeof binding.handed === "string");
};

const decode = (value: unknown): readonly Binding[] => {
	const sessions = (value as { sessions?: unknown } | null)?.sessions;
	if (!Array.isArray(sessions) || !sessions.every(isBinding)) throw new Error("Workers' Ogidoc sessions file is not a list of sessions.");
	return sessions;
};

export const fileBindingStore = (path: string): BindingStore => ({
	load: async () => {
		const loaded = await loadDurableFile(path, { decode, missing: () => [] });
		if (!loaded.ok) throw new Error(`Workers could not read its Ogidoc sessions at ${path}: ${loaded.error}`);
		return loaded.value;
	},
	save: (bindings) => saveDurableFile(path, { sessions: bindings }),
});
