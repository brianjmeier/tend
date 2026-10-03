
import { countWord } from "../lib/text";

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
};

export type MonitorFacts = Readonly<Record<string, MonitorFact[]>>;

export type MonitorsChip = { text: string; title: string; tone: "neutral" | "amber" };

const isAlerting = (fact: Pick<MonitorFact, "status">): boolean => fact.status === "alert" || fact.status === "error";

export const monitorsChip = (facts: readonly Pick<MonitorFact, "name" | "status">[]): MonitorsChip | null => {
	if (facts.length === 0) return null;
	const alerting = facts.filter(isAlerting).length;
	const title = facts.map((fact) => `${fact.name} · ${fact.status}`).join("\n");
	if (alerting === 0) return { text: countWord(facts.length, "monitor"), title, tone: "neutral" };
	return { text: `${alerting} of ${facts.length} alert`, title, tone: "amber" };
};
