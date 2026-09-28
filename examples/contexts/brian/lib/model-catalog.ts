/**
 * The routes a lane may launch with: a same-program live conversation's catalog,
 * filtered by the profile's policy, and the check a requested model and
 * thinking level pass before a launch is accepted.
 */
import { messageOf } from "./errors";
import { THINKING_LEVELS, type WorkerAdmission } from "./delegation-admission";
import { diagnosticText, modelsFromInfo } from "./worker-diagnostics";
import type { WorkerContext, WorkerTend } from "./worker-tend";

export const createModelCatalog = ({ isAdmittedRoute, policy }: Pick<WorkerAdmission, "isAdmittedRoute" | "policy">) => {
	const models = async (tend: WorkerTend, ctx: WorkerContext, input: { program?: string; sessionId?: string } = {}) => {
		const named = input.sessionId === undefined ? undefined : ctx.sessions.find((s) => s.id === input.sessionId);
		const program = input.program ?? named?.conversation?.program ?? policy.defaultProgram;
		const session = program === undefined ? undefined : input.sessionId === undefined
			? ctx.sessions.find((s) => s.alive && s.conversation?.program === program)
			: named?.alive && named.conversation?.program === program ? named : undefined;
		if (!session || !tend.sessions.agentInfo)
			return {
				status: "unavailable" as const,
				...(program === undefined ? {} : { sourceProgram: program }),
				code: "model_catalog_unavailable",
				retryable: false,
				message:
					`Model discovery needs a live ${program ?? "selected-program"} conversation in this context. Open one and retry models; do not guess a route.`,
			};
		try {
			const info = await tend.sessions.agentInfo({ id: session.id, program });
			if (info.status !== "ok" || info.sourceProgram !== program || info.sourceSessionId !== session.id) {
				return {
					status: "unavailable" as const, sourceProgram: program,
					code: "model_catalog_unavailable", retryable: true,
					message: "The selected program's live model catalog could not be verified. Retry models before choosing a value.",
				};
			}
			const discovered = modelsFromInfo(info);
			return {
				status: "ok" as const,
				sourceProgram: program,
				sourceSessionId: session.id,
				hasModelCatalog: discovered.length > 0,
				models: discovered.filter((m) => isAdmittedRoute(m.id, program)),
				thinkingLevels: info.thinkingLevels,
			};
		} catch (error) {
			return {
				status: "unavailable" as const,
				...(program === undefined ? {} : { sourceProgram: program }),
				code: "model_catalog_unavailable",
				retryable: true,
				message: diagnosticText(messageOf(error)),
			};
		}
	};

	const validateModel = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		program: string | undefined,
		model?: string,
		level?: string,
	) => {
		if (level !== undefined && !THINKING_LEVELS.includes(level))
			throw new Error("Unsupported thinking level. Use off, minimal, low, medium, high, or xhigh.");
		if (!model || !tend.sessions.agentInfo) return;
		const catalog = await models(tend, ctx, { program });
		// Discovery is an extra check when a live conversation can supply it,
		// never a prerequisite for the first PR/Worker lane or for recovery.
		// accept() and runLaunch() still enforce route syntax and profile policy;
		// The selected program validates its configuration at launch when no
		// live catalog exists. A populated catalog filtered empty by policy is
		// still authoritative and cannot become an admission bypass.
		if (catalog.status !== "ok" || !catalog.hasModelCatalog) return;
		const selected = catalog.models.find((m) => m.id === model);
		if (!selected)
			throw new Error(
				"Unknown or disallowed configured model. Call actions.workers.models and use its exact id.",
			);
		if (selected.reasoning === false && level !== undefined && level !== "off")
			throw new Error(
				"The selected model declares no reasoning support; choose thinkingLevel off.",
			);
	};

	return { models, validateModel };
};

export type ModelCatalog = ReturnType<typeof createModelCatalog>;
