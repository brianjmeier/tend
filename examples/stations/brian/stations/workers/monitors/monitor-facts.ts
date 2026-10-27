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
	firedAt: string | null;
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
	const alerting = facts.filter(isAlerting).length;
	if (alerting === 0) return null;
	return { text: `${alerting} of ${facts.length} alert`, title: facts.map((fact) => `${fact.name} · ${stateOf(fact)}`).join("\n"), tone: "amber" };
};
