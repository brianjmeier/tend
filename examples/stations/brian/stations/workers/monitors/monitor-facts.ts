import type { SavedCodeEntry, SavedCodeHeld } from "tend";

import { countWord } from "../lib/text";
import type { MonitorResult } from "../lib/worker-monitors";

export type MonitorFactStatus = "ok" | "alert" | "error" | "paused" | "disabled" | "pending";

export type MonitorFact = {
	id: string;
	name: string;
	description?: string;
	enabled: boolean;
	status: MonitorFactStatus;
	summary: string | null;
	at: string | null;
	runs: number;
	ran: string | null;
	failures: number;
	alertedAt: string | null;
	next: string | null;
	when: string;
	then: string;
	recent: readonly MonitorResult[];
};

export type MonitorFacts = Readonly<Record<string, MonitorFact[]>>;

export type SavedCodeFact = Pick<SavedCodeEntry, "name" | "kind" | "revision" | "savedAt" | "sha256">;

export type SavedCodeFacts = Readonly<Record<string, readonly SavedCodeFact[]>>;

const savedCodeFactOf = ({ name, kind, revision, savedAt, sha256 }: SavedCodeFact): SavedCodeFact => ({ name, kind, revision, savedAt, sha256 });

export const savedCodeFactsOf = async (sessionIds: readonly string[], held: (sessionId: string) => Promise<SavedCodeHeld>): Promise<SavedCodeFacts> => {
	const read = await Promise.allSettled(sessionIds.map(async (sessionId) => [sessionId, (await held(sessionId)).code.map(savedCodeFactOf)] as const));
	return Object.fromEntries(read.flatMap((outcome) => (outcome.status === "fulfilled" && outcome.value[1].length > 0 ? [outcome.value] : [])));
};

export type CodeChip ={ text: string; title: string; tone: "neutral" | "amber" };

const isAlerting = (fact: Pick<MonitorFact, "status">): boolean => fact.status === "alert" || fact.status === "error";

const stateOf = (fact: Pick<MonitorFact, "status" | "ran">): string => (fact.ran === null ? fact.status : `ran ${fact.ran}`);

const monitorsChip = (facts: readonly Pick<MonitorFact, "name" | "status" | "ran">[]): CodeChip | null => {
	if (facts.length === 0) return null;
	const alerting = facts.filter(isAlerting).length;
	const title = facts.map((fact) => `${fact.name} · ${stateOf(fact)}`).join("\n");
	const ran = facts.flatMap((fact) => (fact.ran === null ? [] : [`ran ${fact.ran}`]));
	if (alerting === 0 && ran.length > 0) return { text: ran.join(", "), title, tone: "neutral" };
	if (alerting === 0) return { text: countWord(facts.length, "monitor"), title, tone: "neutral" };
	return { text: `${alerting} of ${facts.length} alert`, title, tone: "amber" };
};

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
