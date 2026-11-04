import type { ActionCaller, InferActionInput, SessionRef } from "tend";

import { askIsDrawn, type BoardRead } from "./ask-board";
import { callerOf } from "../caller";
import { wearsCommitsOnly } from "../commits-only";
import type { Report } from "./memory";
import { short } from "./facts";
import { admissionRefusal, reportInput, reportOnto, ReportRefused, type RefusedAdmission } from "./report";
import type { Store } from "./store";
import type { PrsDraw } from "./view";

const LATE_KINDS: readonly string[] = ["reviewed", "nothing", "failed"];
const LATE_LANES: readonly string[] = ["review", "self-review"];
const isLateAdmission = (admission: RefusedAdmission): boolean =>
	admission.kind === "unknown" || (admission.kind === "stale" && (admission.staleness.why === "closed" || admission.staleness.why === "replaced"));

export type ReportTend = { readonly board: { readonly read: BoardRead }; readonly draw: (draw: PrsDraw) => Promise<void> };
export type ReportCalled = { readonly caller: ActionCaller; readonly sessions: readonly { readonly id: string; readonly refs?: readonly SessionRef[] }[] };

export type ReportActionDeps<T extends ReportTend, C extends ReportCalled> = {
	readonly storeOf: (tend: T, ctx: C) => Promise<Store>;
	readonly drawOf: (standing: Store) => PrsDraw;
	readonly file: (session: string, report: Report) => Promise<void>;
};

export const reportAction = <T extends ReportTend, C extends ReportCalled>({ storeOf, drawOf, file }: ReportActionDeps<T, C>) => ({
	description: "File the outcome of your work on the pull request: committed, escalate, reviewed, question, nothing or failed. The station acts on it on its next tick.",
	input: reportInput,
	run: async (tend: T, input: InferActionInput<typeof reportInput>, ctx: C) => {
		const caller = callerOf(ctx.caller);
		if (caller.kind !== "agent") throw new Error("Only a worker files a report.");
		const standing = await storeOf(tend, ctx);
		const late = async (refusal: Error) => {
			const last = standing.lastAssignmentOf(caller.sessionId);
			if (last === null || !LATE_LANES.includes(last.lane) || !LATE_KINDS.includes(input.kind)) throw refusal;
			if (input.pr !== undefined && input.pr !== last.pr) throw new Error(`This session worked on #${last.pr}.`);
			const report: Report = { ...(await reportOnto(standing, last.pr, input, last.lane, { canGuide: standing.canGuide, askDrawn: () => askIsDrawn(tend.board.read, caller.sessionId), isCommitsOnly: wearsCommitsOnly(ctx.sessions, caller.sessionId) })), assignmentId: last.assignmentId };
			const round = standing.currentRoundFor(caller.sessionId, report);
			if (round !== null) {
				await file(round.session.id, { ...report, assignmentId: round.assignmentId });
				await standing.retireRound(round.session);
				return { accepted: true, pr: round.pr, note: `#${round.pr}'s head is still the ${short(round.head)} you reviewed, so this review settles the current self-review round; its newer reviewer was retired.` };
			}
			const recorded = await standing.recordLate(caller.sessionId, report);
			if (recorded === null) throw refusal;
			return { accepted: true, recorded: true, pr: recorded.pr, note: `#${recorded.pr} ${recorded.isMerged ? "merged" : "moved on"} before this report arrived: it is kept as the PR's record, and nothing posts.` };
		};
		const subject = standing.subjectOfSession(caller.sessionId);
		if (subject === null) {
			console.warn(`[prs] a ${input.kind} report from session ${caller.sessionId} found no pull request remembering it.`);
			return late(new Error(`No pull request remembers session ${caller.sessionId}: this session holds no PR on this station, so this ${input.kind} report has nowhere to settle. Ask a person to press Fix or Review on its PR.`));
		}
		const { pr, lane } = subject;
		if (input.pr !== undefined && input.pr !== pr) throw new Error(`This session works on #${pr}.`);
		const current = standing.assignmentOfSession(caller.sessionId);
		const filed = await reportOnto(standing, pr, input, lane, { canGuide: standing.canGuide, askDrawn: () => askIsDrawn(tend.board.read, caller.sessionId), isCommitsOnly: wearsCommitsOnly(ctx.sessions, caller.sessionId) }).catch(async (error: unknown) => {
			await tend.draw(drawOf(standing));
			throw error;
		});
		const report: Report = current === null ? filed : { ...filed, assignmentId: current.assignmentId, ...(current.isHeld ? { phase: "continuation" as const } : {}) };
		const admission = standing.reportAdmission(caller.sessionId, report);
		if (admission.kind === "held") {
			await file(caller.sessionId, report);
			return { accepted: true, pr, note: "kept; it settles after the next read of GitHub" };
		}
		if (admission.kind === "unknown" || admission.kind === "stale" || admission.kind === "refused") {
			const refusal = admissionRefusal(pr, admission);
			if (refusal.marksPr) {
				await standing.actions.refuse(pr, refusal.why);
				await tend.draw(drawOf(standing));
			}
			if (isLateAdmission(admission)) return late(new ReportRefused(refusal.why));
			throw new ReportRefused(refusal.why);
		}
		if (admission.kind === "duplicate") return { accepted: true, pr };
		await file(caller.sessionId, report);
		return { accepted: true, pr };
	},
});
