import { createHash } from "node:crypto";
import { isSessionNotFound } from "tend";
import { omit } from "./decode";
import { titleFromDisplayName } from "./display-name";
import { messageOf } from "./errors";
import { goalTitle } from "./text";
import { diagnosticText, finalMessageOf, interruptedByRestart, resultFromTranscript, type WorkerResult } from "./worker-diagnostics";
import { isRetired } from "./worker-lifecycle";
import { providerStepOf, RETRY_NOTE, RETRY_WINDOW_MS, switchedRouteLine, type Fallbacks, type ProviderRetry, type ProviderStep, type RetriesSpent } from "./provider-retry";
import { flaggedOf, isWokenAt } from "./rested-work";
import type { CheckMonitor, PrMonitor, TimerMonitor } from "./worker-monitors";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import { mailboxAfter } from "./worker-mailbox";
import { answeredGone, type SessionAwait } from "./session-gone";
import { laneAtRest, laneWorking, reconciledEntries } from "./worker-projection";
import type { Seen, WorkerStation, WorkerSession, WorkerTend } from "./worker-tend";

export type MailFailure = { slot: string; message: string };

export type WaitingMonitor = Pick<CheckMonitor, "sessionId" | "enabled" | "when" | "paused"> | Pick<TimerMonitor | PrMonitor, "sessionId" | "kind">;

type Stop = "rested" | "interrupted" | "archived" | "left" | "never-started";

export const NEVER_STARTED_GRACE_MS = 5 * 60_000;

export type RestScan = {
	stop: Stop;
	slot: string;
	sessionId: string;
	supervisor: string;
	goal: string;
	title: string;
	previousRevision: number | undefined;
	revision: number;
	reported: boolean;
	finalMessage: string | null;
	restedWith: string | null;
	result?: WorkerResult;
	retry?: ProviderRetry;
	spent?: RetriesSpent;
};
type TranscriptRest = { result: WorkerResult; finalMessage: string | null; interrupted: boolean };
type CompletionMail = RestScan & {
	restNotifiedAt: string;
	recovery: boolean;
};

export const supervisorsAway = async (
	tend: { sessions: { await?: SessionAwait } },
	entries: readonly RosterEntry[],
	sessions: readonly Pick<WorkerSession, "id">[],
): Promise<ReadonlySet<string>> => {
	const sessionAwait = tend.sessions.await;
	if (sessionAwait === undefined) return new Set();
	const here = new Set(sessions.map((session) => session.id));
	const asked = new Set(entries.flatMap((entry) => (entry.supervisor !== null && !isRetired(entry) && !here.has(entry.supervisor) ? [entry.supervisor] : [])));
	const living = await Promise.all([...asked].map(async (id) => ((await answeredGone(sessionAwait, id)) ? [] : [id])));
	return new Set(living.flat());
};

const supervisorStands = (supervisor: string, sessions: Seen, away: ReadonlySet<string>): boolean =>
	sessions.has(supervisor) || away.has(supervisor);

const supervisedLane = (
	entry: RosterEntry,
	sessions: Seen,
	away: ReadonlySet<string>,
): entry is RosterEntry & { sessionId: string; supervisor: string } =>
	entry.role === "background" &&
	entry.sessionId !== undefined &&
	entry.supervisor !== null &&
	supervisorStands(entry.supervisor, sessions, away);

const neverStarted = (session: WorkerSession | undefined): boolean =>
	session?.alive === true && session.conversation?.status === "idle" && session.conversation.revision === 0;

export const laneTitleOf = (entry: RosterEntry & { sessionId: string }, sessions: Seen): string => {
	const session = sessions.get(entry.sessionId);
	return session === undefined
		? entry.named?.title ?? goalTitle(entry.goal)
		: titleFromDisplayName(session.displayName);
};

const isArmed = (monitor: WaitingMonitor): boolean =>
	!("when" in monitor) || (monitor.enabled && monitor.paused === undefined && monitor.when !== "never");

const owesItsSupervisor = (child: RosterEntry): boolean => {
	if (child.launchFailure !== undefined) return child.launchFailureMailedAt === undefined;
	if (child.sessionId === undefined) return child.archived !== true;
	return child.completionMailedAt === undefined;
};

const isParked = (
	entry: RosterEntry & { sessionId: string },
	entries: readonly RosterEntry[],
	monitors: readonly WaitingMonitor[],
): boolean =>
	monitors.some((monitor) => monitor.sessionId === entry.sessionId && isArmed(monitor)) ||
	entries.some(
		(child) => child.role === "background" && child.supervisor === entry.sessionId && owesItsSupervisor(child),
	);

const isOwedLaunchFailureMail = (
	entry: RosterEntry,
	sessions: Seen,
	away: ReadonlySet<string>,
): entry is RosterEntry & { supervisor: string; launchFailure: { at: string; message: string } } =>
	entry.launchFailure !== undefined &&
	entry.launchFailureMailedAt === undefined &&
	entry.supervisor !== null &&
	!isRetired(entry) &&
	supervisorStands(entry.supervisor, sessions, away);

const isTheRestScanned = (
	entry: RosterEntry,
	scan: RestScan,
	stop: Stop | undefined,
): boolean =>
	entry.role === "background" &&
	entry.supervisor === scan.supervisor &&
	entry.sessionId === scan.sessionId &&
	stop !== undefined &&
	entry.restNotifiedAt === undefined &&
	(entry.restNotifiedRevision ?? 0) === (scan.previousRevision ?? 0);

const isOwedCompletionMail = (entry: RosterEntry): entry is RosterEntry & { restNotifiedAt: string } =>
	entry.restNotifiedAt !== undefined && entry.completionMailedAt === undefined;

const isTheClaim = (entry: RosterEntry, claim: CompletionMail): boolean =>
	entry.restNotifiedAt === claim.restNotifiedAt &&
	entry.restNotifiedRevision === claim.revision &&
	entry.completionMailedAt === undefined;

const isSuccessEnvelope = (claim: CompletionMail): boolean =>
	claim.reported && claim.restedWith === null && claim.result?.status !== "failed" && claim.result?.status !== "cancelled";

const failureOf = (claim: Pick<RestScan, "result" | "revision">): readonly unknown[] =>
	hasFailed(claim.result) ? [claim.result.status, claim.result.summary, claim.revision] : [];

const restMessageOf = (claim: Pick<RestScan, "stop" | "finalMessage" | "restedWith" | "result" | "revision">): string =>
	createHash("sha256").update(JSON.stringify([claim.stop, claim.finalMessage, ...(claim.restedWith === null ? [] : [claim.restedWith]), ...failureOf(claim)])).digest("hex").slice(0, 16);

const howItStopped = (stop: Stop, result: WorkerResult | undefined): string => {
	if (stop === "interrupted") return "was interrupted by a daemon restart and has not resumed; send it mail to continue it";
	if (stop === "archived") return "was archived before reporting";
	if (stop === "left") return "left this station before reporting";
	if (stop === "never-started") return "has not started its first turn";
	if (result?.status === "failed") return "failed";
	if (result?.status === "cancelled") return "was cancelled";
	return "came to rest without reporting";
};

const hasFailed = (result: WorkerResult | undefined): result is WorkerResult =>
	result?.status === "failed" || result?.status === "cancelled";

const RETRY_MINUTES = RETRY_WINDOW_MS / 60_000;
const RECOVERY_OF_FAILURE: Readonly<Record<string, string>> = {
	"rate_limit:true": "The provider kept rate-limiting, not refusing the request. Wait, then mail the Worker to carry on, or move it to another model.",
	"provider:true": "The provider kept failing, not the request. Mail the Worker to carry on once the provider answers again, or move it to another model.",
	"authentication:false": "The provider refused the credentials. Fix the account or key before retrying; retrying as it is fails the same way.",
	"invalid_request:false": "The provider refused the request as invalid. Correct the configuration before retrying.",
	"budget:false": "The account's budget is spent. Raise the budget or move the Worker to another model before retrying.",
	"provider:false": "The provider refused the request. Inspect the result and actions.workers.logs before retrying.",
};
const UNCLASSIFIED_RECOVERY = "Inspect the result and actions.workers.logs before retrying.";

const retriedLine = (spent: RetriesSpent): string => {
	const tried = `Tend retried for ${RETRY_MINUTES} minutes on each of ${spent.routes.join(", ")}.`;
	return spent.hasFallbacks ? tried : `${tried} That model has no fallbacks in Workers settings (fallbacks).`;
};

const recoveryOf = (result: WorkerResult, spent: RetriesSpent | undefined): string => {
	const recovery = RECOVERY_OF_FAILURE[`${result.error?.category ?? ""}:${String(result.error?.retryable ?? false)}`] ?? UNCLASSIFIED_RECOVERY;
	return spent === undefined ? recovery : `${retriedLine(spent)} ${recovery}`;
};

const completionMailBody = (claim: CompletionMail): string => {
	const body = stopMailBody(claim);
	return claim.restedWith === null ? body : `Worker lane "${claim.title}" rested with ${claim.restedWith}.\n\n${body}`;
};

const stopMailBody = (claim: CompletionMail): string => {
	const lane = `Worker lane "${claim.title}" (${claim.slot}; session ${claim.sessionId})`;
	if (claim.stop === "rested" && !hasFailed(claim.result) && claim.finalMessage !== null) {
		const rest = claim.reported ? "finished" : "came to rest";
		return `${lane} ${rest}. Its last message:\n\n${claim.finalMessage}\n\nCompletion claim ${claim.restNotifiedAt}.`;
	}
	const sentence = `${lane} ${howItStopped(claim.stop, claim.result)}. Completion claim ${claim.restNotifiedAt}.`;
	if (!hasFailed(claim.result)) return sentence;
	return `${sentence}\n\n${JSON.stringify({ workerId: claim.slot, sessionId: claim.sessionId, result: claim.result, ...(claim.spent === undefined ? {} : { routesTried: claim.spent.routes }), diagnostics: "actions.workers.logs", recovery: recoveryOf(claim.result, claim.spent) })}`;
};

const withoutRestCycle = (entry: RosterEntry): RosterEntry => {
	const remaining = omit(entry, "restNotifiedAt", "result", "completionReported", "completionMailedAt");
	return entry.result?.status === "cancelled" ? omit(remaining, "cancelRequestedAt") : remaining;
};

const isTemporaryFailure = (scan: RestScan): boolean =>
	scan.stop === "rested" && scan.result?.status === "failed" && scan.result.error?.retryable === true;

export const createSupervisorMail = ({
	roster,
	now,
	monitors,
	fallbacks,
}: {
	roster: WorkerRoster;
	now: () => string;
	monitors: () => Promise<readonly WaitingMonitor[]>;
	fallbacks: Fallbacks;
}) => {
	const unstartedSince = new Map<string, number>();
	let gone: ReadonlySet<string> = new Set();

	const confirmedGone = async (tend: WorkerTend, entries: readonly RosterEntry[], sessions: Seen, away: ReadonlySet<string>): Promise<ReadonlySet<string>> => {
		const absent = entries.flatMap((entry) =>
			supervisedLane(entry, sessions, away) && !sessions.has(entry.sessionId) && entry.archived !== true && entry.completionMailedAt === undefined
				? [entry.sessionId]
				: [],
		);
		const confirmed = new Set<string>();
		for (const sessionId of absent) {
			try {
				await tend.sessions.messages({ id: sessionId, afterRevision: 0, limit: 1 });
			} catch (error) {
				if (isSessionNotFound(error)) confirmed.add(sessionId);
			}
		}
		return confirmed;
	};

	const noteUnstarted = (entries: readonly RosterEntry[], sessions: Seen): void => {
		const unstarted = new Set(
			entries.flatMap((entry) =>
				entry.sessionId !== undefined && neverStarted(sessions.get(entry.sessionId)) ? [entry.sessionId] : [],
			),
		);
		for (const sessionId of unstartedSince.keys()) if (!unstarted.has(sessionId)) unstartedSince.delete(sessionId);
		for (const sessionId of unstarted) if (!unstartedSince.has(sessionId)) unstartedSince.set(sessionId, Date.parse(now()));
	};

	const stopOf = (entry: RosterEntry, sessions: Seen): Stop | undefined => {
		if (entry.sessionId === undefined) return undefined;
		const session = sessions.get(entry.sessionId);
		if (session === undefined) {
			if (entry.archived === true) return "archived";
			return gone.has(entry.sessionId) ? "left" : undefined;
		}
		if (laneAtRest(session)) return "rested";
		const since = unstartedSince.get(entry.sessionId);
		if (since !== undefined && Date.parse(now()) - since >= NEVER_STARTED_GRACE_MS) return "never-started";
		return undefined;
	};

	const mailLaunchFailures = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
		away: ReadonlySet<string>,
	): Promise<MailFailure[]> => {
		const notifications: MailFailure[] = [];
		const owed = entries.filter((entry) => isOwedLaunchFailureMail(entry, sessions, away));
		for (const failed of owed) {
			const body = `Worker delegation "${failed.goal}" (${failed.slot}) failed before it started: ${failed.launchFailure.message}. Failure claim ${failed.launchFailure.at}.`;
			try {
				await tend.sessions.send({ id: failed.supervisor, body, delivery: "steer", when: "now", tags: ["launch-failure"], requestId: `launch-failure-${failed.slot}-${Date.parse(failed.launchFailure.at)}` });
				await roster.patch(failed.slot, (entry) =>
					entry.launchFailure?.at === failed.launchFailure.at &&
					entry.launchFailureMailedAt === undefined
						? { ...entry, launchFailureMailedAt: now() }
						: entry,
				);
			} catch (error) {
				notifications.push({ slot: failed.slot, message: messageOf(error) });
			}
		}
		return notifications;
	};

	const isOwedLeavingFailureMail = (
		entry: RosterEntry,
		sessions: Seen,
	): entry is RosterEntry & {
		leaving: { at: string; reach: "worker" | "tree"; by: { kind: "session"; sessionId: string } };
		leavingFailure: { at: string; message: string };
	} =>
		entry.leavingFailure !== undefined &&
		entry.leavingFailureMailedAt === undefined &&
		!isRetired(entry) &&
		entry.leaving?.by?.kind === "session" &&
		sessions.has(entry.leaving.by.sessionId);

	const mailLeavingFailures = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
	): Promise<MailFailure[]> => {
		const notifications: MailFailure[] = [];
		const owed = entries.filter((entry) => isOwedLeavingFailureMail(entry, sessions));
		for (const failed of owed) {
			const body = `Worker "${failed.goal}" (${failed.slot}) could not leave: ${failed.leavingFailure.message}. Tend retries its archive on every pass and keeps its clone until it goes. Leaving claim ${failed.leavingFailure.at}.`;
			try {
				await tend.sessions.send({ id: failed.leaving.by.sessionId, body, delivery: "steer", when: "now", tags: ["leaving-failure"], requestId: `leaving-failure-${failed.slot}-${Date.parse(failed.leavingFailure.at)}` });
				await roster.patch(failed.slot, (entry) =>
					entry.leavingFailure?.at === failed.leavingFailure.at &&
					entry.leavingFailureMailedAt === undefined
						? { ...entry, leavingFailureMailedAt: now() }
						: entry,
				);
			} catch (error) {
				notifications.push({ slot: failed.slot, message: messageOf(error) });
			}
		}
		return notifications;
	};

	const scanRests = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
		away: ReadonlySet<string>,
	): Promise<RestScan[]> => {
		noteUnstarted(entries, sessions);
		gone = await confirmedGone(tend, entries, sessions, away);
		const waiting = await monitors();
		const scans: RestScan[] = [];
		const stopped = entries.flatMap((entry) => {
			if (!supervisedLane(entry, sessions, away) || entry.restNotifiedAt !== undefined) return [];
			const stop = stopOf(entry, sessions);
			return stop === undefined || isWokenAt(entry, sessions.get(entry.sessionId)) || isParked(entry, entries, waiting) ? [] : [{ entry, stop }];
		});
		for (const { entry, stop } of stopped) {
			const previousRevision = entry.restNotifiedRevision;
			const mailbox = await mailboxAfter(tend, entry.supervisor, previousRevision ?? 0);
			const reported = mailbox.messages.some(
				(message) => message.from.kind === "agent" && message.from.sessionId === entry.sessionId,
			);
			const rest = await restResultOf(tend, entry, reported, sessions);
			const interrupted = stop === "rested" && rest.interrupted && rest.result.status !== "cancelled";
			scans.push({
				stop: interrupted ? "interrupted" : stop,
				result: interrupted ? { ...rest.result, status: "unknown", summary: "Worker was interrupted by a daemon restart." } : rest.result,
				finalMessage: rest.finalMessage,
				restedWith: flaggedOf(entry),
				slot: entry.slot,
				sessionId: entry.sessionId,
				supervisor: entry.supervisor,
				goal: entry.goal,
				title: laneTitleOf(entry, sessions),
				previousRevision,
				revision: mailbox.revision,
				reported,
				...(entry.providerRetry === undefined ? {} : { retry: entry.providerRetry }),
			});
		}
		return scans;
	};

	const restResultOf = async (
		tend: WorkerTend,
		entry: RosterEntry & { sessionId: string },
		reported: boolean,
		sessions: Seen,
	): Promise<TranscriptRest> => {
		const rest = await transcriptResultOf(tend, entry, reported, sessions);
		if (entry.result?.status === "cancelled" && entry.cancelRequestedAt) {
			return { ...rest, result: { ...rest.result, status: "cancelled", summary: "Worker stopped after cancellation." } };
		}
		return rest;
	};

	const transcriptResultOf = async (
		tend: WorkerTend,
		entry: RosterEntry & { sessionId: string },
		reported: boolean,
		sessions: Seen,
	): Promise<TranscriptRest> => {
		try {
			const snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			const turnEnd = sessions.get(entry.sessionId)?.conversation?.turnEnd;
			const result = resultFromTranscript(turnEnd === undefined ? snapshot : { ...snapshot, turnEnd }, now(), reported);
			return {
				result: {
					...result,
					...(result.model === undefined && entry.recipe?.model !== undefined ? { model: entry.recipe.model } : {}),
					...(result.thinkingLevel === undefined && entry.recipe?.thinkingLevel !== undefined
						? { thinkingLevel: entry.recipe.thinkingLevel }
						: {}),
				},
				finalMessage: finalMessageOf(snapshot),
				interrupted: interruptedByRestart(snapshot),
			};
		} catch (error) {
			return {
				result: {
					status: "unknown",
					at: now(),
					summary: `Worker rested; diagnostics unavailable: ${diagnosticText(messageOf(error))}`,
				},
				finalMessage: null,
				interrupted: false,
			};
		}
	};

	const claimRests = (
		ctx: WorkerStation,
		sessions: Seen,
		scans: readonly RestScan[],
		away: ReadonlySet<string>,
	): Promise<CompletionMail[]> => {
		const scansBySlot = new Map(scans.map((scan) => [scan.slot, scan]));
		return roster.mutate((current) => {
			const repaired = reconciledEntries(current, ctx.sessions, away);
			const mails: CompletionMail[] = [];
			const entries = repaired.map((entry): RosterEntry => {
				const sessionId = entry.sessionId;
				const session = sessionId === undefined ? undefined : sessions.get(sessionId);
				if (entry.restNotifiedAt !== undefined && laneWorking(session)) {
					return withoutRestCycle(entry);
				}
				const stop = stopOf(entry, sessions);
				const scan = scansBySlot.get(entry.slot);
				if (scan !== undefined && isTheRestScanned(entry, scan, stop)) {
					const restNotifiedAt = now();
					const claimed: RosterEntry = {
						...entry,
						restNotifiedAt,
						restNotifiedRevision: scan.revision,
						completionReported: scan.reported,
						...(scan.result ? { result: scan.result } : {}),
					};
					if (entry.restNotifiedMessage === restMessageOf(scan)) {
						return { ...claimed, completionMailedAt: restNotifiedAt };
					}
					mails.push({ ...scan, restNotifiedAt, recovery: false });
					return claimed;
				}
				if (stop !== undefined && supervisedLane(entry, sessions, away) && isOwedCompletionMail(entry)) {
					mails.push({
						stop,
						slot: entry.slot,
						sessionId: entry.sessionId,
						supervisor: entry.supervisor,
						goal: entry.goal,
						title: laneTitleOf(entry, sessions),
						previousRevision: undefined,
						revision: entry.restNotifiedRevision ?? 0,
						reported: entry.completionReported ?? false,
						finalMessage: null,
						restedWith: flaggedOf(entry),
						...(entry.result ? { result: entry.result } : {}),
						restNotifiedAt: entry.restNotifiedAt,
						recovery: true,
					});
				}
				return entry;
			});
			return { entries, result: mails };
		});
	};

	const withRecoveredMessage = async (tend: WorkerTend, claim: CompletionMail): Promise<CompletionMail> => {
		if (!claim.recovery || claim.stop !== "rested" || claim.finalMessage !== null) return claim;
		try {
			const snapshot = await tend.sessions.transcript({ id: claim.sessionId });
			if (interruptedByRestart(snapshot) && !hasFailed(claim.result)) return { ...claim, stop: "interrupted" };
			return { ...claim, finalMessage: finalMessageOf(snapshot) };
		} catch {
			return claim;
		}
	};

	const mailCompletions = async (
		tend: WorkerTend,
		sessions: Seen,
		mails: readonly CompletionMail[],
		away: ReadonlySet<string>,
	): Promise<MailFailure[]> => {
		const failures: MailFailure[] = [];
		for (const claim of mails) {
			const failure = await mailOneCompletion(tend, sessions, away, await withRecoveredMessage(tend, claim));
			if (failure !== undefined) failures.push(failure);
		}
		return failures;
	};

	const mailOneCompletion = async (
		tend: WorkerTend,
		sessions: Seen,
		away: ReadonlySet<string>,
		claim: CompletionMail,
	): Promise<MailFailure | undefined> => {
		const stillOwed = (entry: RosterEntry): boolean =>
			entry.slot === claim.slot &&
			supervisedLane(entry, sessions, away) &&
			entry.sessionId === claim.sessionId &&
			entry.supervisor === claim.supervisor &&
			isTheClaim(entry, claim);
		const actionable = await roster.mutate((current) => ({
			entries: current,
			result: current.some(
				(entry) => stillOwed(entry) && (entry.completionReported ?? false) === claim.reported,
			),
		}));
		if (!actionable) return undefined;
		if (isSuccessEnvelope(claim)) {
			return stamped(claim, "completion report stamp failed", (entry) =>
				isTheClaim(entry, claim) ? { ...entry, completionMailedAt: now(), restNotifiedMessage: restMessageOf(claim) } : entry,
			);
		}
		try {
			await tend.sessions.send({ id: claim.supervisor, body: completionMailBody(claim), delivery: "steer", when: "now", tags: ["rest-notice"], requestId: `rest-notice-${claim.slot}-${Date.parse(claim.restNotifiedAt)}` });
		} catch (error) {
			return { slot: claim.slot, message: await withClaimRolledBack(claim, messageOf(error)) };
		}
		const completionMailedAt = now();
		return stamped(claim, "completion mail stamp failed", (entry) =>
			stillOwed(entry) ? { ...entry, completionMailedAt, restNotifiedMessage: restMessageOf(claim) } : entry,
		);
	};

	const stamped = async (
		claim: CompletionMail,
		refusal: string,
		change: (entry: RosterEntry) => RosterEntry,
	): Promise<MailFailure | undefined> => {
		try {
			await roster.patch(claim.slot, change);
			return undefined;
		} catch (error) {
			return { slot: claim.slot, message: `${refusal}: ${messageOf(error)}` };
		}
	};

	const withClaimRolledBack = async (claim: CompletionMail, message: string): Promise<string> => {
		if (claim.recovery) return message;
		try {
			await roster.patch(claim.slot, (entry) => {
				if (!isTheClaim(entry, claim)) return entry;
				const retryable = omit(entry, "restNotifiedAt", "restNotifiedRevision", "completionReported");
				return claim.previousRevision === undefined
					? retryable
					: { ...retryable, restNotifiedRevision: claim.previousRevision };
			});
			return message;
		} catch (rollbackError) {
			return `${message}; claim rollback failed: ${messageOf(rollbackError)}`;
		}
	};

	const keepRetry = (scan: RestScan, retry: ProviderRetry | undefined): Promise<void> =>
		roster.patch(scan.slot, (entry) => {
			if (entry.sessionId !== scan.sessionId) return entry;
			return retry === undefined ? omit(entry, "providerRetry") : { ...entry, providerRetry: retry };
		});

	const resume = (tend: WorkerTend, scan: RestScan, revision: number): Promise<unknown> =>
		tend.sessions.send({ id: scan.sessionId, body: RETRY_NOTE, delivery: "steer", when: "now", tags: ["provider-retry"], requestId: `provider-retry-${scan.slot}-${revision}` });

	const STEP_TAKEN: { [K in ProviderStep["kind"]]: (tend: WorkerTend, scan: RestScan, step: Extract<ProviderStep, { kind: K }>, revision: number) => Promise<RestScan | null> } = {
		wait: async (_tend, scan, step) => {
			await keepRetry(scan, step.retry);
			return null;
		},
		resume: async (tend, scan, step, revision) => {
			await resume(tend, scan, revision);
			await keepRetry(scan, step.retry);
			return null;
		},
		switch: async (tend, scan, step, revision) => {
			await tend.sessions.configure({ id: scan.sessionId, setting: "model", value: step.to });
			await tend.sessions.send({ id: scan.supervisor, body: switchedRouteLine(scan.title, step.from, step.to), delivery: "steer", when: "now", tags: ["route-switch"], requestId: `route-switch-${scan.slot}-${revision}` });
			await resume(tend, scan, revision);
			await keepRetry(scan, step.retry);
			return null;
		},
		"give-up": async (_tend, scan, step) => {
			await keepRetry(scan, undefined);
			return { ...omit(scan, "retry"), spent: step.spent };
		},
	};

	const takeStep = <K extends ProviderStep["kind"]>(tend: WorkerTend, scan: RestScan, step: Extract<ProviderStep, { kind: K }>, revision: number): Promise<RestScan | null> =>
		(STEP_TAKEN[step.kind] as (tend: WorkerTend, scan: RestScan, step: Extract<ProviderStep, { kind: K }>, revision: number) => Promise<RestScan | null>)(tend, scan, step, revision);

	/** Holds back a rest that ended on a temporary provider failure: the
	 *  station retries the same session, then switches it to its next
	 *  fallback route, and only once both are spent lets the rest through to
	 *  its supervisor. Any other rest clears the run of failures. */
	const retryProviderFailures = async (
		tend: WorkerTend,
		sessions: Seen,
		scans: readonly RestScan[],
	): Promise<{ scans: RestScan[]; failures: MailFailure[] }> => {
		const released: RestScan[] = [];
		const failures: MailFailure[] = [];
		for (const scan of scans) {
			const standing = scan.retry;
			try {
				if (!isTemporaryFailure(scan)) {
					if (standing !== undefined) await keepRetry(scan, undefined);
					released.push(omit(scan, "retry"));
					continue;
				}
				const revision = sessions.get(scan.sessionId)?.conversation?.revision ?? 0;
				const step = providerStepOf(standing, { at: Date.parse(now()), revision, route: scan.result?.model }, fallbacks);
				const through = await takeStep(tend, scan, step, revision);
				if (through !== null) released.push(through);
			} catch (error) {
				failures.push({ slot: scan.slot, message: `provider retry failed: ${messageOf(error)}` });
			}
		}
		return { scans: released, failures };
	};

	return { mailLaunchFailures, mailLeavingFailures, scanRests, retryProviderFailures, claimRests, mailCompletions };
};
