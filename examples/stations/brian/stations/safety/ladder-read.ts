import type { AgentFallback, AgentModel } from "tend";

/** The daemon's `stations.ladder` answer, declared here so Safety runs on a Tend that predates it. */
export type StationLadderRung = { readonly program: string; readonly account: string; readonly model: AgentModel | null; readonly spent: { readonly window: string; readonly until: string | null; readonly reason: string | null } | null };
export type StationLadder = { readonly name: string; readonly rungs: readonly StationLadderRung[] };

import type { Blocked } from "./outage";
import { rungLabel } from "./settings";
import type { ReviewersDraw } from "./view";

export type LadderRead = (input: { stationId: string }) => Promise<StationLadder | null>;

const REMEDIES: Readonly<Record<string, string>> = {
	budget: "Raise or reset the budget.",
	signed_out: "Fix or replace the key.",
	model_missing: "Change the safety ladder in Settings › Agents.",
};
const RETRIES = "Safety tries the provider again on its own.";
const LADDER_UNREAD: Blocked = { line: "every step of Safety's ladder is spent", key: null, remedy: "Safety tries again on its own." };

/** The daemon's ladder read on a Tend that has it; null on one that predates it. */
export const ladderReadOf = (tend: object): LadderRead | null => {
	const stations: unknown = "stations" in tend ? tend.stations : undefined;
	if (typeof stations !== "object" || stations === null || !("ladder" in stations) || typeof stations.ladder !== "function") return null;
	const read = stations.ladder as LadderRead;
	return (input) => read.call(stations, input);
};

const clockOf = (iso: string): string => `${iso.slice(11, 16)}Z`;
const labelOf = (rung: StationLadderRung): string => rungLabel({ program: rung.program, account: rung.account, model: rung.model });

/** What blocks Safety, read from the spent rungs of its ladder. */
export const blockedBy = (ladder: StationLadder | null): Blocked => {
	const spent = (ladder?.rungs ?? []).flatMap((rung) => (rung.spent === null ? [] : [{ rung, spent: rung.spent }]));
	const first = spent[0];
	if (first === undefined) return LADDER_UNREAD;
	const line = spent.map(({ rung, spent: mark }) => {
		const reason = mark.reason === null ? "" : ` (${mark.reason})`;
		const until = mark.until === null ? "" : ` until ${clockOf(mark.until)}`;
		return `${rung.program} ${rung.account}: ${mark.window}${reason}${until}`;
	}).join("; ");
	const remedy = [...new Set(spent.map(({ spent: mark }) => REMEDIES[mark.window] ?? RETRIES))].join(" ");
	return { line, key: first.rung.account, remedy };
};

/** The Reviewers plate: each rung's state from the daemon's read, or the ladder's rungs alone when there is no read. */
export const reviewersOf = (ladder: StationLadder | null, fallback: AgentFallback | null): ReviewersDraw | null => {
	if (ladder !== null) {
		const inUse = ladder.rungs.find((rung) => rung.spent === null);
		return {
			name: ladder.name,
			live: true,
			rungs: ladder.rungs.map((rung) => {
				const label = labelOf(rung);
				if (rung.spent !== null) return { label, state: "spent", why: rung.spent.reason ?? rung.spent.window, until: rung.spent.until };
				return { label, state: rung === inUse ? "in use" : "standing by", why: null, until: null };
			}),
		};
	}
	if (fallback === null) return null;
	return {
		name: null,
		live: false,
		rungs: fallback.rungs.map((choice) => ({ label: rungLabel({ program: choice.program, account: choice.account ?? null, model: choice.model ?? null }), state: "standing by", why: null, until: null })),
	};
};

/** The label of the rung reviewers run on now, or null when none is known to be. */
export const inUseOf = (reviewers: ReviewersDraw | null): string | null => {
	if (reviewers === null) return null;
	if (!reviewers.live) return reviewers.rungs[0]?.label ?? null;
	return reviewers.rungs.find((rung) => rung.state === "in use")?.label ?? null;
};
