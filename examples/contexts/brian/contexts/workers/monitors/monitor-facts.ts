/**
 * What the page knows of a monitor (docs/worker-monitors.md): one fact per
 * monitor, keyed by the owning session on the draw. Node-free so the
 * view-model reads it without pulling the store's file system in.
 */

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

/** The one chip a Worker wears over all its monitors (R1): quiet while
 *  none needs a look, amber and worded once one does; every monitor stands
 *  in the title as `name · status`, one per line. */
export type MonitorsChip = { text: string; title: string; tone: "neutral" | "amber" };

const isAlerting = (fact: Pick<MonitorFact, "status">): boolean => fact.status === "alert" || fact.status === "error";

/** `3 monitors` · `1 of 3 alert` — null for a Worker with none, so the row
 *  wears nothing rather than an empty chip. Five chips on one line
 *  truncated each other to `mai` / `rework-pr-re`; one never does (R1). */
export const monitorsChip = (facts: readonly Pick<MonitorFact, "name" | "status">[]): MonitorsChip | null => {
	if (facts.length === 0) return null;
	const alerting = facts.filter(isAlerting).length;
	const title = facts.map((fact) => `${fact.name} · ${fact.status}`).join("\n");
	if (alerting === 0) return { text: countWord(facts.length, "monitor"), title, tone: "neutral" };
	return { text: `${alerting} of ${facts.length} alert`, title, tone: "amber" };
};
