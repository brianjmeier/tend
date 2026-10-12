import { omit } from "./decode";
import { titleFromDisplayName } from "./display-name";
import { messageOf } from "./errors";
import { goalTitle } from "./text";
import { diagnosticText, finalMessageOf, resultFromTranscript, type WorkerResult } from "./worker-diagnostics";
import { isRetired } from "./worker-lifecycle";
import type { MonitorRecord } from "./worker-monitors";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import { mailboxAfter } from "./worker-mailbox";
import { laneAtRest, laneWorking, reconciledEntries } from "./worker-projection";
import type { Seen, WorkerStation, WorkerSession, WorkerTend } from "./worker-tend";

export type MailFailure = { slot: string; message: string };

export type WaitingMonitor = Pick<MonitorRecord, "sessionId" | "enabled" | "when" | "paused">;

type Stop = "rested" | "archived" | "left" | "never-started";

export const NEVER_STARTED_GRACE_MS = 5 * 60_000;

type RestScan = {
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
	result?: WorkerResult;
};
type CompletionMail = RestScan & {
	restNotifiedAt: string;
	recovery: boolean;
};

export type LeadCarry = {
	slot: string;
	sessionId: string;
	goal: string;
	title: string;
	lead: string;
	relayAt: string;
	finalMessage: string | null;
};

export type LeadCarryMail = LeadCarry & { leadCarriedAt: string };

const supervisedLane = (
	entry: RosterEntry,
	sessions: Seen,
): entry is RosterEntry & { sessionId: string; supervisor: string } =>
	entry.role === "background" &&
	entry.sessionId !== undefined &&
	entry.supervisor !== null &&
	sessions.has(entry.supervisor);

const neverStarted = (session: WorkerSession | undefined): boolean =>
	session?.alive === true && session.conversation?.status === "idle" && session.conversation.revision === 0;

const laneTitleOf = (entry: RosterEntry & { sessionId: string }, sessions: Seen): string => {
	const session = sessions.get(entry.sessionId);
	return session === undefined
		? entry.named?.title ?? goalTitle(entry.goal)
		: titleFromDisplayName(session.displayName);
};

const isArmed = (monitor: WaitingMonitor): boolean =>
	monitor.enabled && monitor.paused === undefined && monitor.when !== "never";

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
): entry is RosterEntry & { supervisor: string; launchFailure: { at: string; message: string } } =>
	entry.launchFailure !== undefined &&
	entry.launchFailureMailedAt === undefined &&
	entry.supervisor !== null &&
	!isRetired(entry) &&
	sessions.has(entry.supervisor);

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
	claim.reported && claim.result?.status !== "failed" && claim.result?.status !== "cancelled";

const howItStopped = (stop: Stop, result: WorkerResult | undefined): string => {
	if (stop === "archived") return "was archived before reporting";
	if (stop === "left") return "left this station before reporting";
	if (stop === "never-started") return "has not started its first turn";
	if (result?.status === "failed") return "failed";
	if (result?.status === "cancelled") return "was cancelled";
	return "came to rest without reporting";
};

const hasFailed = (result: WorkerResult | undefined): result is WorkerResult =>
	result?.status === "failed" || result?.status === "cancelled";

const completionMailBody = (claim: CompletionMail): string => {
	const lane = `Worker lane "${claim.title}" (${claim.slot}; session ${claim.sessionId})`;
	if (claim.stop === "rested" && !hasFailed(claim.result) && claim.finalMessage !== null) {
		return `${lane} finished. Its last message:\n\n${claim.finalMessage}\n\nCompletion claim ${claim.restNotifiedAt}.`;
	}
	const sentence = `${lane} ${howItStopped(claim.stop, claim.result)}. Completion claim ${claim.restNotifiedAt}.`;
	if (!hasFailed(claim.result)) return sentence;
	return `${sentence}\n\n${JSON.stringify({ workerId: claim.slot, sessionId: claim.sessionId, result: claim.result, diagnostics: "actions.workers.logs", recovery: "Inspect the result before retrying; invalid requests require a corrected configuration." })}`;
};

const withoutRestCycle = (entry: RosterEntry): RosterEntry => {
	const remaining = omit(entry, "restNotifiedAt", "result", "completionReported", "completionMailedAt");
	return entry.result?.status === "cancelled" ? omit(remaining, "cancelRequestedAt") : remaining;
};

export const createSupervisorMail = ({
	roster,
	now,
	monitors,
	leadOf,
}: {
	roster: WorkerRoster;
	now: () => string;
	monitors: () => Promise<readonly WaitingMonitor[]>;
	leadOf: (sessions: Seen) => string | null;
}) => {
	const unstartedSince = new Map<string, number>();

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
		if (session === undefined) return entry.archived === true ? "archived" : "left";
		if (laneAtRest(session)) return "rested";
		const since = unstartedSince.get(entry.sessionId);
		if (since !== undefined && Date.parse(now()) - since >= NEVER_STARTED_GRACE_MS) return "never-started";
		return undefined;
	};

	const mailLaunchFailures = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
	): Promise<MailFailure[]> => {
		const notifications: MailFailure[] = [];
		const owed = entries.filter((entry) => isOwedLaunchFailureMail(entry, sessions));
		for (const failed of owed) {
			const body = `Worker delegation "${failed.goal}" (${failed.slot}) failed before it started: ${failed.launchFailure.message}. Failure claim ${failed.launchFailure.at}.`;
			try {
				await tend.sessions.send({ id: failed.supervisor, body, delivery: "queue", tags: ["launch-failure"] });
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
				await tend.sessions.send({ id: failed.leaving.by.sessionId, body, delivery: "queue", tags: ["leaving-failure"] });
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
	): Promise<RestScan[]> => {
		noteUnstarted(entries, sessions);
		const waiting = await monitors();
		const scans: RestScan[] = [];
		const stopped = entries.flatMap((entry) => {
			if (!supervisedLane(entry, sessions) || entry.restNotifiedAt !== undefined) return [];
			const stop = stopOf(entry, sessions);
			return stop === undefined || isParked(entry, entries, waiting) ? [] : [{ entry, stop }];
		});
		for (const { entry, stop } of stopped) {
			const previousRevision = entry.restNotifiedRevision;
			const mailbox = await mailboxAfter(tend, entry.supervisor, previousRevision ?? 0);
			const reported = mailbox.messages.some(
				(message) => message.from.kind === "agent" && message.from.sessionId === entry.sessionId,
			);
			const rest = await restResultOf(tend, entry, reported);
			scans.push({
				stop,
				result: rest.result,
				finalMessage: rest.finalMessage,
				slot: entry.slot,
				sessionId: entry.sessionId,
				supervisor: entry.supervisor,
				goal: entry.goal,
				title: laneTitleOf(entry, sessions),
				previousRevision,
				revision: mailbox.revision,
				reported,
			});
		}
		return scans;
	};

	const restResultOf = async (
		tend: WorkerTend,
		entry: RosterEntry & { sessionId: string },
		reported: boolean,
	): Promise<{ result: WorkerResult; finalMessage: string | null }> => {
		const rest = await transcriptResultOf(tend, entry, reported);
		if (entry.result?.status === "cancelled" && entry.cancelRequestedAt) {
			return { ...rest, result: { ...rest.result, status: "cancelled", summary: "Worker stopped after cancellation." } };
		}
		return rest;
	};

	const transcriptResultOf = async (
		tend: WorkerTend,
		entry: RosterEntry & { sessionId: string },
		reported: boolean,
	): Promise<{ result: WorkerResult; finalMessage: string | null }> => {
		try {
			const snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			const result = resultFromTranscript(snapshot, now(), reported);
			return {
				result: {
					...result,
					...(result.model === undefined && entry.recipe?.model !== undefined ? { model: entry.recipe.model } : {}),
					...(result.thinkingLevel === undefined && entry.recipe?.thinkingLevel !== undefined
						? { thinkingLevel: entry.recipe.thinkingLevel }
						: {}),
				},
				finalMessage: finalMessageOf(snapshot),
			};
		} catch (error) {
			return {
				result: {
					status: "unknown",
					at: now(),
					summary: `Worker rested; diagnostics unavailable: ${diagnosticText(messageOf(error))}`,
				},
				finalMessage: null,
			};
		}
	};

	const lastMessageOf = async (tend: WorkerTend, sessionId: string): Promise<string | null> => {
		try {
			return finalMessageOf(await tend.sessions.transcript({ id: sessionId }));
		} catch {
			return null;
		}
	};

	const scanLeadCarries = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
	): Promise<LeadCarry[]> => {
		const lead = leadOf(sessions);
		if (lead === null) return [];
		const owed = entries.filter(
			(entry): entry is RosterEntry & { sessionId: string; leadRelayAt: string } =>
				entry.sessionId !== undefined &&
				entry.leadRelayAt !== undefined &&
				entry.leadCarriedAt === undefined &&
				stopOf(entry, sessions) === "rested",
		);
		const carries: LeadCarry[] = [];
		for (const entry of owed) {
			carries.push({
				slot: entry.slot,
				sessionId: entry.sessionId,
				goal: entry.goal,
				title: laneTitleOf(entry, sessions),
				lead,
				relayAt: entry.leadRelayAt,
				finalMessage: await lastMessageOf(tend, entry.sessionId),
			});
		}
		return carries;
	};

	const claimRests = (
		ctx: WorkerStation,
		sessions: Seen,
		scans: readonly RestScan[],
	): Promise<CompletionMail[]> => {
		const scansBySlot = new Map(scans.map((scan) => [scan.slot, scan]));
		return roster.mutate((current) => {
			const repaired = reconciledEntries(current, ctx.sessions);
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
					mails.push({ ...scan, restNotifiedAt, recovery: false });
					return {
						...entry,
						restNotifiedAt,
						restNotifiedRevision: scan.revision,
						completionReported: scan.reported,
						...(scan.result ? { result: scan.result } : {}),
					};
				}
				if (stop !== undefined && supervisedLane(entry, sessions) && isOwedCompletionMail(entry)) {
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

	const isTheCarry = (entry: RosterEntry, carry: LeadCarry, stop: Stop | undefined): boolean =>
		stop === "rested" && entry.leadRelayAt === carry.relayAt && entry.leadCarriedAt === undefined;

	const claimLeadCarries = (
		ctx: WorkerStation,
		sessions: Seen,
		carries: readonly LeadCarry[],
	): Promise<LeadCarryMail[]> => {
		const carriesBySlot = new Map(carries.map((carry) => [carry.slot, carry]));
		return roster.mutate((current) => {
			const repaired = reconciledEntries(current, ctx.sessions);
			const claimed: LeadCarryMail[] = [];
			const entries = repaired.map((entry): RosterEntry => {
				const carry = carriesBySlot.get(entry.slot);
				if (carry === undefined || !isTheCarry(entry, carry, stopOf(entry, sessions))) return entry;
				const leadCarriedAt = now();
				claimed.push({ ...carry, leadCarriedAt });
				return { ...entry, leadCarriedAt };
			});
			return { entries, result: claimed };
		});
	};

	const withRecoveredMessage = async (tend: WorkerTend, claim: CompletionMail): Promise<CompletionMail> => {
		if (!claim.recovery || claim.stop !== "rested" || claim.finalMessage !== null) return claim;
		try {
			return { ...claim, finalMessage: finalMessageOf(await tend.sessions.transcript({ id: claim.sessionId })) };
		} catch {
			return claim;
		}
	};

	const mailCompletions = async (
		tend: WorkerTend,
		sessions: Seen,
		mails: readonly CompletionMail[],
	): Promise<MailFailure[]> => {
		const failures: MailFailure[] = [];
		for (const claim of mails) {
			const failure = await mailOneCompletion(tend, sessions, await withRecoveredMessage(tend, claim));
			if (failure !== undefined) failures.push(failure);
		}
		return failures;
	};

	const mailOneCompletion = async (
		tend: WorkerTend,
		sessions: Seen,
		claim: CompletionMail,
	): Promise<MailFailure | undefined> => {
		const stillOwed = (entry: RosterEntry): boolean =>
			entry.slot === claim.slot &&
			supervisedLane(entry, sessions) &&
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
				isTheClaim(entry, claim) ? { ...entry, completionMailedAt: now() } : entry,
			);
		}
		try {
			await tend.sessions.send({ id: claim.supervisor, body: completionMailBody(claim), delivery: "queue", tags: ["rest-notice"] });
		} catch (error) {
			return { slot: claim.slot, message: await withClaimRolledBack(claim, messageOf(error)) };
		}
		const completionMailedAt = now();
		return stamped(claim, "completion mail stamp failed", (entry) =>
			stillOwed(entry) ? { ...entry, completionMailedAt } : entry,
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


	const leadCarryMailBody = (carry: LeadCarry): string => {
		const lane = `Worker lane "${carry.title}" (${carry.slot}; session ${carry.sessionId})`;
		if (carry.finalMessage === null) return `${lane} rested after your relay, with no last message to read. Relay claim ${carry.relayAt}.`;
		return `${lane} rested after your relay. Its last message:\n\n${carry.finalMessage}\n\nRelay claim ${carry.relayAt}.`;
	};

	const withLeadCarryRolledBack = async (carry: LeadCarryMail, message: string): Promise<string> => {
		try {
			await roster.patch(carry.slot, (entry) =>
				entry.leadCarriedAt === carry.leadCarriedAt ? omit(entry, "leadCarriedAt") : entry,
			);
			return message;
		} catch (rollbackError) {
			return `${message}; claim rollback failed: ${messageOf(rollbackError)}`;
		}
	};

	const mailOneLeadCarry = async (
		tend: WorkerTend,
		carry: LeadCarryMail,
	): Promise<MailFailure | undefined> => {
		try {
			await tend.sessions.send({ id: carry.lead, body: leadCarryMailBody(carry), delivery: "queue", tags: ["lead-carry"] });
			return undefined;
		} catch (error) {
			return { slot: carry.slot, message: await withLeadCarryRolledBack(carry, messageOf(error)) };
		}
	};

	const mailLeadCarries = async (
		tend: WorkerTend,
		carried: readonly LeadCarryMail[],
	): Promise<MailFailure[]> => {
		const failures: MailFailure[] = [];
		for (const carry of carried) {
			const failure = await mailOneLeadCarry(tend, carry);
			if (failure !== undefined) failures.push(failure);
		}
		return failures;
	};


	return { mailLaunchFailures, mailLeavingFailures, scanRests, claimRests, mailCompletions, scanLeadCarries, claimLeadCarries, mailLeadCarries };
};
