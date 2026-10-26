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

export type MonitorsChip = { text: string; title: string; tone: "neutral" | "amber" };

const isAlerting = (fact: Pick<MonitorFact, "status">): boolean => fact.status === "alert" || fact.status === "error";

const stateOf = (fact: Pick<MonitorFact, "status" | "ran">): string => (fact.ran === null ? fact.status : `ran ${fact.ran}`);

export const monitorsChip = (facts: readonly Pick<MonitorFact, "name" | "status" | "ran">[]): MonitorsChip | null => {
	if (facts.length === 0) return null;
	const alerting = facts.filter(isAlerting).length;
	const title = facts.map((fact) => `${fact.name} · ${stateOf(fact)}`).join("\n");
	const ran = facts.flatMap((fact) => (fact.ran === null ? [] : [`ran ${fact.ran}`]));
	if (alerting === 0 && ran.length > 0) return { text: ran.join(", "), title, tone: "neutral" };
	if (alerting === 0) return { text: countWord(facts.length, "monitor"), title, tone: "neutral" };
	return { text: `${alerting} of ${facts.length} alert`, title, tone: "amber" };
};
