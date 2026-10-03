import { omit } from "./decode";
import { messageOf } from "./errors";
import { diagnosticText, resultFromTranscript, type WorkerResult } from "./worker-diagnostics";
import { isRetired } from "./worker-lifecycle";
import type { RosterEntry, WorkerRoster } from "./worker-roster";
import { mailboxAfter } from "./worker-mailbox";
import { laneAtRest, laneWorking, reconciledEntries } from "./worker-projection";
import type { Seen, WorkerStation, WorkerSession, WorkerTend } from "./worker-tend";

export type MailFailure = { slot: string; message: string };

type RestScan = {
	slot: string;
	sessionId: string;
	supervisor: string;
	goal: string;
	previousRevision: number | undefined;
	revision: number;
	reported: boolean;
	result?: WorkerResult;
};
type CompletionMail = RestScan & {
	restNotifiedAt: string;
	recovery: boolean;
};

const supervisedLane = (
	entry: RosterEntry,
	sessions: Seen,
): entry is RosterEntry & { sessionId: string; supervisor: string } =>
	entry.role === "background" &&
	!isRetired(entry) &&
	entry.sessionId !== undefined &&
	sessions.has(entry.sessionId) &&
	entry.supervisor !== null &&
	sessions.has(entry.supervisor);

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
	session: WorkerSession | undefined,
	scan: RestScan,
): boolean =>
	entry.role === "background" &&
	entry.supervisor === scan.supervisor &&
	entry.archived !== true &&
	entry.sessionId === scan.sessionId &&
	laneAtRest(session) &&
	entry.restNotifiedAt === undefined &&
	(entry.restNotifiedRevision ?? 0) === (scan.previousRevision ?? 0);

const isOwedCompletionMail = (
	entry: RosterEntry,
	session: WorkerSession | undefined,
): entry is RosterEntry & { restNotifiedAt: string } =>
	laneAtRest(session) && entry.restNotifiedAt !== undefined && entry.completionMailedAt === undefined;

const isTheClaim = (entry: RosterEntry, claim: CompletionMail): boolean =>
	entry.restNotifiedAt === claim.restNotifiedAt &&
	entry.restNotifiedRevision === claim.revision &&
	entry.completionMailedAt === undefined;

const isSuccessEnvelope = (claim: CompletionMail): boolean =>
	claim.reported && claim.result?.status !== "failed" && claim.result?.status !== "cancelled";

const howItRested = (result: WorkerResult | undefined): string => {
	if (result?.status === "failed") return "failed";
	if (result?.status === "cancelled") return "was cancelled";
	return "came to rest without reporting";
};

const hasFailed = (result: WorkerResult | undefined): result is WorkerResult =>
	result?.status === "failed" || result?.status === "cancelled";

const completionMailBody = (claim: CompletionMail): string => {
	const lane = `Worker lane "${claim.goal}" (${claim.slot}; session ${claim.sessionId})`;
	const sentence = `${lane} ${howItRested(claim.result)}. Completion claim ${claim.restNotifiedAt}.`;
	if (!hasFailed(claim.result)) return sentence;
	return `${sentence}\n\n${JSON.stringify({ workerId: claim.slot, sessionId: claim.sessionId, result: claim.result, diagnostics: "actions.workers.logs", recovery: "Inspect the result before retrying; invalid requests require a corrected configuration." })}`;
};

const isUnclaimedRest = (
	entry: RosterEntry,
	sessions: Seen,
): entry is RosterEntry & { sessionId: string; supervisor: string } =>
	entry.role === "background" &&
	entry.supervisor !== null &&
	entry.archived !== true &&
	entry.sessionId !== undefined &&
	laneAtRest(sessions.get(entry.sessionId)) &&
	entry.restNotifiedAt === undefined;

const withoutRestCycle = (entry: RosterEntry): RosterEntry => {
	const remaining = omit(entry, "restNotifiedAt", "result", "completionReported", "completionMailedAt");
	return entry.result?.status === "cancelled" ? omit(remaining, "cancelRequestedAt") : remaining;
};

export const createSupervisorMail = ({ roster, now }: { roster: WorkerRoster; now: () => string }) => {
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

	const scanRests = async (
		tend: WorkerTend,
		sessions: Seen,
		entries: readonly RosterEntry[],
	): Promise<RestScan[]> => {
		const scans: RestScan[] = [];
		for (const entry of entries.filter((entry) => isUnclaimedRest(entry, sessions))) {
			const previousRevision = entry.restNotifiedRevision;
			const mailbox = await mailboxAfter(tend, entry.supervisor, previousRevision ?? 0);
			const reported = mailbox.messages.some(
				(message) => message.from.kind === "agent" && message.from.sessionId === entry.sessionId,
			);
			scans.push({
				result: await restResultOf(tend, entry, reported),
				slot: entry.slot,
				sessionId: entry.sessionId,
				supervisor: entry.supervisor,
				goal: entry.goal,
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
	): Promise<WorkerResult> => {
		const result = await transcriptResultOf(tend, entry, reported);
		if (entry.result?.status === "cancelled" && entry.cancelRequestedAt) {
			return { ...result, status: "cancelled", summary: "Worker stopped after cancellation." };
		}
		return result;
	};

	const transcriptResultOf = async (
		tend: WorkerTend,
		entry: RosterEntry & { sessionId: string },
		reported: boolean,
	): Promise<WorkerResult> => {
		try {
			const snapshot = await tend.sessions.transcript({ id: entry.sessionId });
			const result = resultFromTranscript(snapshot, now(), reported);
			return {
				...result,
				...(result.model === undefined && entry.recipe?.model !== undefined ? { model: entry.recipe.model } : {}),
				...(result.thinkingLevel === undefined && entry.recipe?.thinkingLevel !== undefined
					? { thinkingLevel: entry.recipe.thinkingLevel }
					: {}),
			};
		} catch (error) {
			return {
				status: "unknown",
				at: now(),
				summary: `Worker rested; diagnostics unavailable: ${diagnosticText(messageOf(error))}`,
			};
		}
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
				const scan = scansBySlot.get(entry.slot);
				if (scan !== undefined && isTheRestScanned(entry, session, scan)) {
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
				if (supervisedLane(entry, sessions) && isOwedCompletionMail(entry, session)) {
					mails.push({
						slot: entry.slot,
						sessionId: entry.sessionId,
						supervisor: entry.supervisor,
						goal: entry.goal,
						previousRevision: undefined,
						revision: entry.restNotifiedRevision ?? 0,
						reported: entry.completionReported ?? false,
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

	const mailCompletions = async (
		tend: WorkerTend,
		sessions: Seen,
		mails: readonly CompletionMail[],
	): Promise<MailFailure[]> => {
		const failures: MailFailure[] = [];
		for (const claim of mails) {
			const failure = await mailOneCompletion(tend, sessions, claim);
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


	return { mailLaunchFailures, scanRests, claimRests, mailCompletions };
};
