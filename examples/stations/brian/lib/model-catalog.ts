/**
 * The routes a lane may launch with: a same-program live conversation's catalog
 * or its station's resting cache, filtered by the profile's policy, and the check a requested model and
 * thinking level pass before a launch is accepted.
 */
import { messageOf } from "./errors";
import { THINKING_LEVELS, type WorkerAdmission } from "./delegation-admission";
import { diagnosticText, modelsFromInfo, recordOf } from "./worker-diagnostics";
import type { WorkerStation, WorkerTend } from "./worker-tend";

export const createModelCatalog = ({ isAdmittedRoute, policy }: Pick<WorkerAdmission, "isAdmittedRoute" | "policy">) => {
	const models = async (tend: WorkerTend, ctx: WorkerStation, input: { program?: string; sessionId?: string } = {}) => {
		const named = input.sessionId === undefined ? undefined : ctx.sessions.find((s) => s.id === input.sessionId);
		const program = input.program ?? named?.conversation?.program ?? policy.defaultProgram;
		const session = program === undefined ? undefined : input.sessionId === undefined
			? ctx.sessions.find((s) => s.alive && s.conversation?.program === program)
			: named?.alive && named.conversation?.program === program ? named : undefined;
		const fromSession = session !== undefined && tend.sessions.agentInfo !== undefined;
		const fromStation = !fromSession && program !== undefined && ctx.id !== undefined && tend.stations?.models !== undefined;
		if (!fromSession && !fromStation)
			return {
				status: "unavailable" as const,
				...(program === undefined ? {} : { sourceProgram: program }),
				code: "model_catalog_unavailable",
				retryable: false,
				message:
					`No model catalog is available for ${program ?? "the selected program"} in this station. Retry models when its cache is available; do not guess a value.`,
			};
		try {
			const info = fromSession
				? await tend.sessions.agentInfo!({ id: session.id, program })
				: await tend.stations!.models({ stationId: ctx.id!, program: program! });
			if (info.status !== "ok" || info.sourceProgram !== program ||
				(fromSession ? info.sourceSessionId !== session.id : info.sourceSessionId !== undefined)) {
				return {
					status: "unavailable" as const, sourceProgram: program,
					code: "model_catalog_unavailable", retryable: true,
					message: "The selected program's model catalog could not be verified. Retry models before choosing a value.",
				};
			}
			const discovered = modelsFromInfo(info);
			const age = recordOf(recordOf(info.models).catalog);
			const catalog = typeof age.updatedAt === "string" && typeof age.stale === "boolean" && typeof age.selectable === "boolean"
				? { updatedAt: age.updatedAt, stale: age.stale, selectable: age.selectable } : undefined;
			return {
				status: "ok" as const,
				sourceProgram: program,
				...(fromSession ? { sourceSessionId: session.id } : {}),
				...(catalog === undefined ? {} : { catalog }),
				selectable: catalog?.selectable !== false,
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
		ctx: WorkerStation,
		program: string | undefined,
		model?: string,
		level?: string,
	) => {
		if (level !== undefined && !THINKING_LEVELS.includes(level))
			throw new Error("Unsupported thinking level. Use off, minimal, low, medium, high, or xhigh.");
		if (!model || (!tend.sessions.agentInfo && !tend.stations?.models)) return;
		const catalog = await models(tend, ctx, { program });
		// Discovery is an extra check when a live conversation or cache can supply it,
		// never a prerequisite for the first PR/Worker lane or for recovery.
		// accept() and runLaunch() still enforce route syntax and profile policy;
		// The selected program validates its configuration at launch when no
		// live catalog exists. A populated catalog filtered empty by policy is
		// still authoritative and cannot become an admission bypass.
		if (catalog.status !== "ok" || !catalog.hasModelCatalog || !catalog.selectable) return;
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
