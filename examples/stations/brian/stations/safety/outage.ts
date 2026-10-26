import type { Tend } from "tend";
import type { KitTimers } from "tend/kit";

export type OutageTend = { sessions: Pick<Tend["sessions"], "send">; reports: Pick<Tend["reports"], "file"> };

export type OutageOptions = {
	stationId: string;
	clock: Pick<KitTimers, "now">;
	alertAfterMs: number;
	report: (line: string) => void;
};

type Open = { since: number; failed: number; cause: string; caller: string; alerted: boolean };
type Notice = (tend: OutageTend) => Promise<void>;

const MINUTE_MS = 60_000;
const ALERT_AT_FAILED = 2;
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const createOutage = (options: OutageOptions) => {
	let open: Open | null = null;
	const notices: Notice[] = [];
	let sending: Promise<void> = Promise.resolve();
	const isoOf = (at: number): string => new Date(at).toISOString();

	const mail = async (tend: OutageTend, id: string, requestId: string, body: string): Promise<void> => {
		await tend.sessions.send({ id, to: "user", body, requestId, delivery: "queue", when: "now" }).catch((error: unknown) => {
			options.report(`Safety could not mail the person: ${messageOf(error)}`);
		});
	};

	const alertOf = (outage: Open): Notice => async (tend) => {
		const since = isoOf(outage.since);
		const failed = String(outage.failed);
		await mail(tend, outage.caller, `${options.stationId}-outage-${String(outage.since)}`, `Safety cannot review checks: ${outage.cause} Since ${since}, ${failed} checks were answered unavailable.`);
		await tend.reports.file({
			title: "Safety cannot review checks",
			tried: `Safety asked its reviewer about ${failed} checks since ${since}.`,
			happened: `Every one was answered unavailable: ${outage.cause}`,
			expected: "Safety's reviewer reviews each check, or the person hears at once that it cannot.",
			evidence: [`station ${options.stationId}`, "Safety cannot review checks"],
		}).catch((error: unknown) => { options.report(`Safety's outage could not be reported: ${messageOf(error)}`); });
	};

	const recoveryOf = (outage: Open, caller: string, at: number): Notice => async (tend) => {
		const minutes = String(Math.round((at - outage.since) / MINUTE_MS));
		await mail(tend, caller, `${options.stationId}-recovered-${String(outage.since)}`, `Safety is reviewing again after ${minutes} minutes.`);
	};

	return {
		failed: (caller: string, cause: string): void => {
			if (open === null) open = { since: options.clock.now(), failed: 0, cause, caller, alerted: false };
			open.failed += 1;
			open.cause = cause;
			open.caller = caller;
		},
		reviewed: (caller: string | null): void => {
			if (open === null) return;
			if (open.alerted) notices.push(recoveryOf(open, caller ?? open.caller, options.clock.now()));
			open = null;
		},
		flush: (tend: OutageTend): Promise<void> => {
			if (open !== null && !open.alerted && open.failed >= ALERT_AT_FAILED && options.clock.now() - open.since >= options.alertAfterMs) {
				open.alerted = true;
				notices.push(alertOf({ ...open }));
			}
			const due = notices.splice(0);
			sending = sending.then(async () => { for (const notice of due) await notice(tend); });
			return sending;
		},
	};
};
