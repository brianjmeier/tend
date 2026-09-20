/**
 * The routes a lane may launch with: the live conversation's catalog,
 * filtered by the profile's policy, and the check a requested model and
 * thinking level pass before a launch is accepted.
 */
import { messageOf } from "./errors";
import { THINKING_LEVELS, type WorkerAdmission } from "./delegation-admission";
import { diagnosticText, modelsFromInfo } from "./worker-diagnostics";
import type { WorkerContext, WorkerTend } from "./worker-tend";

export const createModelCatalog = ({ isAdmittedRoute }: Pick<WorkerAdmission, "isAdmittedRoute">) => {
	const models = async (tend: WorkerTend, ctx: WorkerContext, sessionId?: string) => {
		const session =
			ctx.sessions.find((s) => s.id === sessionId && s.alive) ??
			(sessionId === undefined ? ctx.sessions.find((s) => s.alive) : undefined);
		if (!session || !tend.sessions.agentInfo)
			return {
				status: "unavailable" as const,
				code: "model_catalog_unavailable",
				retryable: false,
				message:
					"Model discovery needs a live conversation in this context. Open one and retry models; do not guess a route.",
			};
		try {
			const info = await tend.sessions.agentInfo({ id: session.id });
			return {
				status: "ok" as const,
				sourceSessionId: session.id,
				models: modelsFromInfo(info).filter((m) => isAdmittedRoute(m.id)),
				thinkingLevels: info.thinkingLevels,
			};
		} catch (error) {
			return {
				status: "unavailable" as const,
				code: "model_catalog_unavailable",
				retryable: true,
				message: diagnosticText(messageOf(error)),
			};
		}
	};

	const validateModel = async (
		tend: WorkerTend,
		ctx: WorkerContext,
		model?: string,
		level?: string,
	) => {
		if (level && !THINKING_LEVELS.includes(level))
			throw new Error("Unsupported thinking level. Use off, minimal, low, medium, high, or xhigh.");
		if (!model || !tend.sessions.agentInfo) return;
		const catalog = await models(tend, ctx);
		// Discovery is an extra check when a live conversation can supply it,
		// never a prerequisite for the first PR/Worker lane or for recovery.
		// accept() and runLaunch() still enforce route syntax and profile policy;
		// Pi validates the selected model when starting the new conversation.
		if (catalog.status !== "ok") return;
		const selected = catalog.models.find((m) => m.id === model);
		if (!selected)
			throw new Error(
				"Unknown or disallowed configured model. Call actions.workers.models and use its exact id.",
			);
		if (selected.reasoning === false && level && level !== "off")
			throw new Error(
				"The selected model declares no reasoning support; choose thinkingLevel off.",
			);
	};

	return { models, validateModel };
};

export type ModelCatalog = ReturnType<typeof createModelCatalog>;
