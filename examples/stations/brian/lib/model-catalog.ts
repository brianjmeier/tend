import { messageOf } from "./errors";
import { THINKING_LEVELS, type WorkerAdmission } from "./delegation-admission";
import { diagnosticText, modelsFromInfo, recordOf } from "./worker-diagnostics";
import type { WorkerStation, WorkerTend } from "./worker-tend";

const LISTED_IDS = 8;

const tokensOf = (id: string): readonly string[] => id.toLowerCase().split(/[/._-]+/).filter(Boolean);

const closestFirst = (asked: string, ids: readonly string[]): readonly string[] => {
	const wanted = new Set(tokensOf(asked));
	const shared = (id: string): number => tokensOf(id).filter((token) => wanted.has(token)).length;
	return ids.map((id, index) => ({ id, index, score: shared(id) })).sort((a, b) => b.score - a.score || a.index - b.index).map(({ id }) => id);
};

const refusalOf = (model: string, program: string, ids: readonly string[], isAdmitted: boolean): string => {
	const why = isAdmitted ? `${program} offers no model by that id` : `this profile does not admit it for ${program}`;
	const ordered = closestFirst(model, ids);
	const rest = ordered.length - LISTED_IDS;
	const more = rest > 0 ? ` (${String(rest)} more: actions.workers.models lists them all)` : "";
	return `Unknown or disallowed configured model "${model}": ${why}. Its exact ids: ${ordered.slice(0, LISTED_IDS).join(", ")}${more}. Ask the person which of these to use; never pick a different model yourself.`;
};

export const createModelCatalog =({ isAdmittedRoute }: Pick<WorkerAdmission, "isAdmittedRoute">) => {
	const models = async (tend: WorkerTend, ctx: WorkerStation, input: { program?: string; sessionId?: string } = {}) => {
		const named = input.sessionId === undefined ? undefined : ctx.sessions.find((s) => s.id === input.sessionId);
		const program = input.program ?? named?.conversation?.program;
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
			const catalog = typeof age.updatedAt === "string" && typeof age.stale === "boolean"
				? { updatedAt: age.updatedAt, stale: age.stale } : undefined;
			return {
				status: "ok" as const,
				sourceProgram: program,
				...(fromSession ? { sourceSessionId: session.id } : {}),
				...(catalog === undefined ? {} : { catalog }),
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
		if (catalog.status !== "ok" || !catalog.hasModelCatalog) return;
		const ids = catalog.models.map((m) => m.id);
		if (catalog.models.some((m) => m.resolves === model && m.id !== model))
			throw new Error(`"${model}" is not a model ${catalog.sourceProgram!} offers; pass one of: ${ids.join(", ")}.`);
		const selected = catalog.models.find((m) => m.id === model);
		if (!selected) throw new Error(refusalOf(model, catalog.sourceProgram!, ids, isAdmittedRoute(model, catalog.sourceProgram)));
		if (selected.reasoning === false && level !== undefined && level !== "off")
			throw new Error(
				"The selected model declares no reasoning support; choose thinkingLevel off.",
			);
	};

	return { models, validateModel };
};

export type ModelCatalog = ReturnType<typeof createModelCatalog>;
