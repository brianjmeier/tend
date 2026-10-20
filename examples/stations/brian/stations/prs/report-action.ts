import type { ActionCaller, InferActionInput } from "tend";

import { askIsDrawn, type BoardRead } from "./ask-board";
import { callerOf } from "./lib/caller";
import type { Report } from "./memory";
import { admissionRefusal, reportInput, reportOnto, ReportRefused } from "./report";
import type { Store } from "./store";
import type { PrsDraw } from "./view";

export type ReportTend = { readonly board: { readonly read: BoardRead }; readonly draw: (draw: PrsDraw) => Promise<void> };
export type ReportCalled = { readonly caller: ActionCaller };

export type ReportActionDeps<T extends ReportTend, C extends ReportCalled> = {
	readonly storeOf: (tend: T, ctx: C) => Promise<Store>;
	readonly drawOf: (standing: Store) => PrsDraw;
	readonly file: (session: string, report: Report) => Promise<void>;
};

export const reportAction = <T extends ReportTend, C extends ReportCalled>({ storeOf, drawOf, file }: ReportActionDeps<T, C>) => ({
	description: "File the outcome of your work on the pull request: pushed, ready, reviewed, question, nothing or failed. The station acts on it on its next tick.",
	input: reportInput,
	run: async (tend: T, input: InferActionInput<typeof reportInput>, ctx: C) => {
		const caller = callerOf(ctx.caller);
		if (caller.kind !== "agent") throw new Error("Only a worker files a report.");
		const standing = await storeOf(tend, ctx);
		const subject = standing.subjectOfSession(caller.sessionId);
		if (subject === null) {
			console.warn(`[prs] refused a ${input.kind} report from session ${caller.sessionId}: no pull request remembers it.`);
			throw new Error(`No pull request remembers session ${caller.sessionId}, so this ${input.kind} report has nowhere to settle. Ask a person to press Fix or Review on its PR.`);
		}
		const { pr, lane } = subject;
		if (input.pr !== undefined && input.pr !== pr) throw new Error(`This session works on #${pr}.`);
		const current = standing.assignmentOfSession(caller.sessionId);
		const filed = await reportOnto(standing, pr, input, lane, { canGuide: standing.canGuide, askDrawn: () => askIsDrawn(tend.board.read, caller.sessionId) }).catch(async (error: unknown) => {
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
			throw new ReportRefused(refusal.why);
		}
		if (admission.kind === "duplicate") return { accepted: true, pr };
		await file(caller.sessionId, report);
		return { accepted: true, pr };
	},
});
