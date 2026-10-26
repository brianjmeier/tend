import type { SavedCodeEntry, SavedCodeListing, SavedCodeRun } from "tend";

import { monitorsChip, type MonitorFact, type MonitorsChip } from "./monitors/monitor-facts";

export type SavedCodeFact = Pick<SavedCodeEntry, "name" | "kind" | "revision" | "savedAt" | "sha256"> & {
	readonly lastRun: SavedCodeRun | null;
	readonly runs: number;
};

export type SavedCodeFacts = Readonly<Record<string, readonly SavedCodeFact[]>>;

const savedCodeFactOf = ({ name, kind, revision, savedAt, sha256, runs }: SavedCodeEntry): SavedCodeFact => ({
	name,
	kind,
	revision,
	savedAt,
	sha256,
	lastRun: runs?.recent.at(-1) ?? null,
	runs: runs?.count ?? 0,
});

export const savedCodeFactsOf = async (sessionIds: readonly string[], held: (sessionId: string) => Promise<SavedCodeListing>): Promise<SavedCodeFacts> => {
	const read = await Promise.allSettled(sessionIds.map(async (sessionId) => [sessionId, (await held(sessionId)).code.map(savedCodeFactOf)] as const));
	return Object.fromEntries(read.flatMap((outcome) => (outcome.status === "fulfilled" && outcome.value[1].length > 0 ? [outcome.value] : [])));
};

export type CodeChip = MonitorsChip;

const savedChip = (saved: readonly Pick<SavedCodeFact, "name" | "kind" | "revision">[]): CodeChip | null =>
	saved.length === 0
		? null
		: { text: `${saved.length} saved`, title: saved.map((code) => `${code.name} · ${code.kind}, revision ${code.revision}`).join("\n"), tone: "neutral" };

export const codeChip = (
	saved: readonly Pick<SavedCodeFact, "name" | "kind" | "revision">[],
	monitors: readonly Pick<MonitorFact, "name" | "status" | "ran">[],
): CodeChip | null => {
	const chips = [savedChip(saved), monitorsChip(monitors)].filter((chip): chip is CodeChip => chip !== null);
	if (chips.length === 0) return null;
	return {
		text: chips.map((chip) => chip.text).join(" · "),
		title: chips.map((chip) => chip.title).join("\n"),
		tone: chips.some((chip) => chip.tone === "amber") ? "amber" : "neutral",
	};
};
