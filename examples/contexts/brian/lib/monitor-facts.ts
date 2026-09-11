/**
 * What the page knows of a monitor (docs/worker-monitors.md): one fact per
 * monitor, keyed by the owning session on the draw. Node-free so the
 * view-model reads it without pulling the store's file system in.
 */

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

/** The chip a monitor wears on a row and a session card: `monitor · name ·
 *  status`, after the cue, in the cue's own grammar. */
export const monitorChip = (fact: Pick<MonitorFact, "name" | "status">): string =>
	`monitor · ${fact.name} · ${fact.status}`;
