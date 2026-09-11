import { boundedProse } from "./lib/durable-file";
import { messageOf } from "./lib/errors";
import { promptSessionContinuation } from "./lib/session-continuation";
import type { WorkflowProfile } from "./lib/workflow-profile";
import type {
	WorkerContext,
	WorkerDelegation,
	WorkerTend,
	WorkersProjection,
} from "./lib/worker-delegation";
import type { WorkerRoster, RosterEntry } from "./lib/worker-roster";
import type { SoloPrReader, SoloPullRequest } from "./reader";

export interface SoloPrBoard {
	kind: "solo";
	profile: { id: WorkflowProfile["id"]; label: string };
	repository: string;
	prs: SoloPullRequest[];
	workers: WorkersProjection;
	error?: string;
}

export type SoloPrTend = WorkerTend & { draw(board: SoloPrBoard): Promise<unknown> };

export type SoloPrWorkResult = { slot: string; sessionId?: string; reused: boolean };

const rootOrigin = (profile: WorkflowProfile, pr: number) => ({
	kind: "context" as const,
	contextId: profile.state.contextId("prs"),
	goal: `${profile.repositories.pr.name}#${pr}`,
});

const isRootLane = (entry: RosterEntry, profile: WorkflowProfile, pr: number): boolean => {
	const origin = rootOrigin(profile, pr);
	return (
		entry.role === "frontline" &&
		entry.supervisor === null &&
		entry.origin.kind === "context" &&
		entry.origin.contextId === origin.contextId &&
		entry.origin.goal === origin.goal &&
		entry.archived !== true &&
		entry.departed !== true
	);
};

const promptFor = (profile: WorkflowProfile, pr: SoloPullRequest): string =>
	`Own one complete review-and-repair pass for ${profile.repositories.pr.name}#${pr.number} (${pr.url}), branch ${pr.headRefName} at ${pr.headSha}. Read repository instructions and the diff. Independently validate findings; repair confirmed bugs, run appropriate tests, and commit/push only this pull request branch when making a repair. Do not publish a GitHub review, merge, request reviewers, use CodeRabbit, or use organization-specific skills. Collaborators must call actions.${profile.state.contextId("prs")}.delegate; they share this checkout, so avoid concurrent writes. When complete, call actions.${profile.state.contextId("prs")}.report with this PR number and a concise summary.`;

const workspaceCwd = (entry: RosterEntry): string | undefined => entry.workspace?.mode === "foreign" ? undefined : entry.workspace?.cwd;

export const createSoloPrController = ({
	profile,
	workers,
	readerFor,
}: {
	profile: WorkflowProfile;
	workers: { delegation: WorkerDelegation; roster: WorkerRoster };
	readerFor(tend: WorkerTend): SoloPrReader;
}) => {
	if (profile.prs.kind !== "solo") {
		throw new Error("The solo PR controller requires a solo PR profile.");
	}
	let lastPrs: SoloPullRequest[] = [];
	let workTail: Promise<void> = Promise.resolve();

	const observe = async (tend: SoloPrTend, ctx: WorkerContext): Promise<SoloPrBoard> => {
		let error: string | undefined;
		try {
			lastPrs = await readerFor(tend).list();
		} catch (failure) {
			error = messageOf(failure);
		}
		const board: SoloPrBoard = {
			kind: "solo",
			profile: { id: profile.id, label: profile.label },
			repository: profile.repositories.pr.name,
			prs: lastPrs,
			workers: await workers.delegation.reconcile(tend, ctx),
			...(error === undefined ? {} : { error }),
		};
		await tend.draw(board);
		return board;
	};

	const work = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { pr: number },
	): Promise<SoloPrWorkResult> => {
		let release!: () => void;
		const previous = workTail;
		workTail = new Promise<void>((resolve) => {
			release = resolve;
		});
		await previous;
		try {
			const pr = await readerFor(tend).read(input.pr);
			if (pr.state !== "OPEN") throw new Error(`Pull request #${input.pr} is ${pr.state}, not open.`);
			if (pr.isCrossRepository) throw new Error("Fork pull requests cannot be repaired from the base repository checkout.");
			const existing = (await workers.roster.entries()).find((entry) => isRootLane(entry, profile, pr.number));
			if (existing !== undefined) {
				if (existing.launchFailure !== undefined) {
					throw new Error(`Pull request #${pr.number} has a failed pending lane; dismiss it before retrying. ${existing.launchFailure.message}`);
				}
				const projection = await workers.delegation.reconcile(tend, ctx);
				const standing = projection.workers.find((worker) => worker.slot === existing.slot);
				if (standing?.state === "resting" && existing.sessionId !== undefined) {
					await workers.roster.patch(existing.slot, (entry) => {
						const { outcome: _outcome, ...withoutOutcome } = entry;
						return withoutOutcome;
					});
					await promptSessionContinuation(tend.sessions, {
						id: existing.sessionId,
						message: promptFor(profile, pr),
						revive: ctx.sessions.find((session) => session.id === existing.sessionId)?.alive === false,
					});
				}
				return { slot: existing.slot, ...(existing.sessionId === undefined ? {} : { sessionId: existing.sessionId }), reused: true };
			}
			const accepted = await workers.delegation.enqueue(tend, ctx, {
				role: "frontline",
				goal: promptFor(profile, pr),
				origin: rootOrigin(profile, pr.number),
				workspace: { mode: "isolated", repository: profile.repositories.pr.workspace, branch: pr.headRefName },
				model: profile.models.resolve(),
			});
			return { slot: accepted.slot, reused: false };
		} finally {
			release();
		}
	};

	const rootForCaller = async (ctx: WorkerContext, callerSessionId: string): Promise<RosterEntry> => {
		if (!ctx.sessions.some((session) => session.id === callerSessionId)) {
			throw new Error("The caller session is not owned by this PR context.");
		}
		const entry = (await workers.roster.entries()).find(
			(candidate) => candidate.sessionId === callerSessionId && candidate.role === "frontline" && candidate.supervisor === null && candidate.origin.kind === "context" && candidate.origin.contextId === profile.state.contextId("prs") && candidate.archived !== true && candidate.departed !== true,
		);
		if (entry === undefined) throw new Error("The caller does not own a root PR lane in this context.");
		return entry;
	};

	const delegate = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		input: { goal: string; model?: string },
		callerSessionId: string,
	) => {
		const root = await rootForCaller(ctx, callerSessionId);
		const cwd = workspaceCwd(root);
		if (cwd === undefined) throw new Error("The root PR lane has no attached checkout for delegation.");
		return workers.delegation.enqueue(tend, ctx, {
			role: "background",
			goal: input.goal,
			origin: { kind: "session", sessionId: callerSessionId },
			workspace: { mode: "attached", cwd },
			model: profile.models.resolve(input.model),
		});
	};

	const report = async (
		_tend: WorkerTend,
		ctx: WorkerContext,
		input: { pr: number; summary: string },
		callerSessionId: string,
	): Promise<{ pr: number; summary: string }> => {
		const root = await rootForCaller(ctx, callerSessionId);
		if (!isRootLane(root, profile, input.pr)) throw new Error("The caller does not own that pull request lane.");
		const summary = boundedProse(input.summary, "report summary", 4_000);
		await workers.roster.patch(root.slot, (entry) => ({ ...entry, outcome: { at: new Date().toISOString(), summary } }));
		return { pr: input.pr, summary };
	};

	return { observe, work, delegate, report, reconciliation: workers.delegation.reconcile, delegation: workers.delegation };
};
