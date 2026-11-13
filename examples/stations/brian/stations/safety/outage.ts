import type { Tend } from "tend";
import type { KitTimers } from "tend/kit";

import type { ProviderRefusal } from "./lib/provider-refusal";

export type OutageTend = { sessions: Pick<Tend["sessions"], "send">; reports: Pick<Tend["reports"], "file"> };

export type OutageOptions = {
	stationId: string;
	clock: Pick<KitTimers, "now">;
	alertAfterMs: number;
	probeEveryMs: number;
	report: (line: string) => void;
};

type Open = { since: number; failed: number; cause: string; caller: string; alerted: boolean };
type Notice = (tend: OutageTend) => Promise<void>;
type Down = { refusal: ProviderRefusal; alert: string; since: number; told: Set<string>; toldBack: Set<string>; announced: boolean };
type RouteDown = { down: Down; probe: string | null; nextProbeAt: number };
type RouteBack = { down: Down; at: number; line: string };

const MINUTE_MS = 60_000;
const BACK_SHOWN_MS = 60 * MINUTE_MS;
const ALERT_AT_FAILED = 2;
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const remedyOf = (refusal: ProviderRefusal): string => {
	if (refusal.modelMissing) return "Pick another reviewer choice on the Safety page.";
	if (refusal.upstream || !refusal.lasting) return "Safety tries the provider again on its own.";
	return refusal.status === 429 ? "Raise or reset the budget." : "Fix or replace the key.";
};
const alertOf = (refusal: ProviderRefusal): string => `Safety, the namer and Fixers' comment triage are blocked: ${refusal.line}. ${remedyOf(refusal)}`;
const clockOf = (at: number): string => `${new Date(at).toISOString().slice(11, 16)}Z`;
const backOf = (down: Down, at: number): string => {
	const who = down.refusal.key === null ? "The model provider" : `Model key ${down.refusal.key}`;
	const minutes = String(Math.round((at - down.since) / MINUTE_MS));
	return `${who} answers again (down ${clockOf(down.since)}–${clockOf(at)}, ${minutes} min). Safety is reviewing again; Fixers and Reviewers are resuming.`;
};

export const createOutage = (options: OutageOptions) => {
	let open: Open | null = null;
	let route: RouteDown | null = null;
	let back: RouteBack | null = null;
	const notices: Notice[] = [];
	let sending: Promise<void> = Promise.resolve();
	const isoOf = (at: number): string => new Date(at).toISOString();

	const mail = async (tend: OutageTend, id: string, requestId: string, body: string): Promise<void> => {
		await tend.sessions.send({ id, to: "user", body, requestId, delivery: "queue", when: "now" }).catch((error: unknown) => {
			options.report(`Safety could not mail the person: ${messageOf(error)}`);
		});
	};

	const tell = (caller: string): void => {
		if (route === null || route.down.told.has(caller)) return;
		const { down } = route;
		down.told.add(caller);
		notices.push((tend) => mail(tend, caller, `${options.stationId}-route-${String(down.since)}-${caller}`, down.alert));
	};

	const unavailableOf = (outage: Open): Notice => async (tend) => {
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
		refused: (caller: string, refusal: ProviderRefusal): void => {
			const now = options.clock.now();
			const nextProbeAt = now + options.probeEveryMs;
			if (route !== null) route = { ...route, probe: null, nextProbeAt };
			else if (back !== null && now - back.at < options.probeEveryMs) route = { down: back.down, probe: null, nextProbeAt };
			else {
				const alert = alertOf(refusal);
				route = { down: { refusal, alert, since: now, told: new Set(), toldBack: new Set(), announced: false }, probe: null, nextProbeAt };
				options.report(alert);
			}
			route.down.refusal = refusal;
			back = null;
			tell(caller);
		},
		turnedAway: (caller: string): void => { tell(caller); },
		standing: (): string | null => (route === null ? null : `Safety is unavailable: ${route.down.refusal.line}.`),
		alert: (): string | null => route?.down.alert ?? null,
		back: (): string | null => (back !== null && options.clock.now() - back.at < BACK_SHOWN_MS ? back.line : null),
		mayStart: (caller: string): boolean => route === null || route.probe === caller,
		probe: (caller: string): boolean => {
			if (route === null) return true;
			if (route.probe !== null || options.clock.now() < route.nextProbeAt) return false;
			route.probe = caller;
			return true;
		},
		probeEnded: (caller: string): void => {
			if (route === null || route.probe !== caller) return;
			route.probe = null;
			route.nextProbeAt = options.clock.now() + options.probeEveryMs;
		},
		reviewed: (caller: string | null): void => {
			if (route !== null) {
				const { down } = route;
				const at = options.clock.now();
				const line = backOf(down, at);
				if (!down.announced) options.report(line);
				down.announced = true;
				for (const session of down.told) {
					if (down.toldBack.has(session)) continue;
					down.toldBack.add(session);
					notices.push((tend) => mail(tend, session, `${options.stationId}-route-back-${String(down.since)}-${session}`, line));
				}
				back = { down, at, line };
				route = null;
			}
			if (open === null) return;
			if (open.alerted) notices.push(recoveryOf(open, caller ?? open.caller, options.clock.now()));
			open = null;
		},
		flush: (tend: OutageTend): Promise<void> => {
			if (open !== null && !open.alerted && open.failed >= ALERT_AT_FAILED && options.clock.now() - open.since >= options.alertAfterMs) {
				open.alerted = true;
				notices.push(unavailableOf({ ...open }));
			}
			const due = notices.splice(0);
			sending = sending.then(async () => { for (const notice of due) await notice(tend); });
			return sending;
		},
	};
};
