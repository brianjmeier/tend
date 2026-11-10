import type { ManagedCommandRunner } from "./managed-command";
import { isRecord } from "./decode";
import { messageOf } from "./errors";
import { clip, plainTextOf } from "./text";
import { modelsFromInfo } from "./worker-diagnostics";
import type { WorkerTend } from "./worker-tend";

/** The small one-shot questions stations ask a cheap model. Each job may run its own model; all share the runner and the price check. */
export type CheapJob = "naming" | "commentTriage";

export type CheapAsk = { job: CheapJob; system: string; prompt: string; timeoutMs: number };
export type CheapAnswer = { text: string } | { trouble: string };

export interface CheapModel {
	ask(input: CheapAsk): Promise<CheapAnswer>;
}

/** A catalog row as the daemon's model catalog reports it: `cost.input` is USD per 1M input tokens. */
export type PricedModel = { value: string; resolves?: string; cost?: { input: number } };
export type ModelPrices = () => Promise<readonly PricedModel[]>;

export const DEFAULT_CHEAP_MODEL = "litellm/fireworks/global/deepseek-v4-1-flash";
export const CHEAP_INPUT_CAP = 0.5;
/** Asked through Claude Code when the cheap model's LiteLLM key is over its budget. */
export const CHEAP_FALLBACK_MODEL = "claude-haiku-5-5";

const PI_ONE_SHOT_SCRIPT = `set -u
model=$1
system=$2
prompt=$3
pi_bin=$(command -v pi || true)
[ -n "$pi_bin" ] || pi_bin="$HOME/.npm-global/bin/pi"
if [ ! -x "$pi_bin" ]; then
  printf '%s\\n' "pi is not installed where the namer can see it." >&2
  exit 127
fi
exec "$pi_bin" -p --no-session --no-prompt-templates --no-extensions --no-skills --no-context-files --no-tools --model "$model" --system-prompt "$system" "$prompt"
`;

/** The fallback runs on Claude Code's own sign-in, which the LiteLLM budget does not bill: no tools, no MCP, nothing saved. */
const CLAUDE_ONE_SHOT_SCRIPT = `set -u
model=$1
system=$2
prompt=$3
claude_bin=$(command -v claude || true)
[ -n "$claude_bin" ] || claude_bin="$HOME/.local/bin/claude"
if [ ! -x "$claude_bin" ]; then
  printf '%s\\n' "claude is not installed where the namer can see it." >&2
  exit 127
fi
exec "$claude_bin" -p --model "$model" --no-session-persistence --strict-mcp-config --tools "" --system-prompt "$system" "$prompt"
`;

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

const PROVIDER_ANSWER = /\b([1-5]\d\d): (\{.*\})$/;

const PROVIDER_KIND: Readonly<Record<string, string>> = { budget_exceeded: "budget exceeded" };

const providerAnswerOf = (status: string, body: Record<string, unknown>): string => {
	const detail = isRecord(body.error) ? body.error : body;
	const type = typeof detail.type === "string" ? detail.type : "";
	const kind = PROVIDER_KIND[type] ?? (status === "429" ? "rate limited" : undefined);
	const message = typeof detail.message === "string" ? `: ${collapse(detail.message)}` : "";
	return `the model provider answered ${status}${kind === undefined ? "" : ` (${kind})`}${message}`;
};

const bodyOf = (json: string): unknown => {
	try {
		return JSON.parse(json);
	} catch {
		return undefined;
	}
};

const isOverBudget = (stderr: string): boolean => {
	const answer = collapse(plainTextOf(stderr)).match(PROVIDER_ANSWER);
	const body = answer === null ? undefined : bodyOf(answer[2]!);
	if (answer === null || answer[1] !== "429" || !isRecord(body)) return false;
	const detail = isRecord(body.error) ? body.error : body;
	return detail.type === "budget_exceeded";
};

const troubleOf = (stderr: string): string => {
	const plain = collapse(plainTextOf(stderr));
	const answer = plain.match(PROVIDER_ANSWER);
	const body = answer === null ? undefined : bodyOf(answer[2]!);
	return clip(answer !== null && isRecord(body) ? providerAnswerOf(answer[1]!, body) : plain, 300);
};

const dollars = (amount: number): string => {
	const fixed = amount.toFixed(2);
	return `$${Number(fixed) === amount ? fixed : String(amount)}`;
};

const refusalOf = (job: CheapJob, model: string, cap: number, catalog: readonly PricedModel[]): string | null => {
	const input = catalog.find((row) => row.value === model || row.resolves === model)?.cost?.input;
	if (input === undefined) return `model ${model} reports no price per 1M input tokens; ${job} allows only priced models up to ${dollars(cap)}.`;
	if (input > cap) return `model ${model} costs ${dollars(input)} per 1M input tokens; ${job} allows at most ${dollars(cap)}.`;
	return null;
};

export const createCheapModel = ({
	runner,
	prices,
	models,
	caps = {},
	fallback = null,
}: {
	runner: ManagedCommandRunner;
	prices: ModelPrices;
	models: Partial<Record<CheapJob, string>>;
	caps?: Partial<Record<CheapJob, number>>;
	/** The Claude Code model asked when the pi model's key is over its budget; null fails at once. */
	fallback?: string | null;
}): CheapModel => ({
	ask: async ({ job, system, prompt, timeoutMs }) => {
		const model = models[job] ?? DEFAULT_CHEAP_MODEL;
		const cap = Math.min(caps[job] ?? CHEAP_INPUT_CAP, CHEAP_INPUT_CAP);
		const catalog = await prices().catch((error: unknown) => ({ unread: messageOf(error) }));
		if ("unread" in catalog) return { trouble: `model ${model} has no price that could be read: ${clip(collapse(catalog.unread), 300)}` };
		const refusal = refusalOf(job, model, cap, catalog);
		if (refusal !== null) return { trouble: refusal };
		const result = await runner
			.run(["/bin/sh", "-c", PI_ONE_SHOT_SCRIPT, `tend-${job}`, model, system, prompt], { timeoutMs })
			.catch((error: unknown) => ({ failed: messageOf(error) }));
		if ("failed" in result) return { trouble: `pi call failed: ${clip(collapse(result.failed), 300)}` };
		if (result.exitCode === 0) return { text: result.stdout };
		const trouble = `pi call exited ${result.exitCode}: ${troubleOf(result.stderr)}`;
		if (fallback === null || !isOverBudget(result.stderr)) return { trouble };
		const fellBack = await runner
			.run(["/bin/sh", "-c", CLAUDE_ONE_SHOT_SCRIPT, `tend-${job}-fallback`, fallback, system, prompt], { timeoutMs })
			.catch((error: unknown) => ({ failed: messageOf(error) }));
		if ("failed" in fellBack) return { trouble: `${trouble}; ${fallback} through Claude Code failed: ${clip(collapse(fellBack.failed), 300)}` };
		if (fellBack.exitCode !== 0) return { trouble: `${trouble}; ${fallback} through Claude Code exited ${fellBack.exitCode}: ${clip(collapse(plainTextOf(fellBack.stderr)), 300)}` };
		return { text: fellBack.stdout };
	},
});

/** The prices a station's own model catalog reports for pi, the source the daemon's station price caps read. */
export const stationPrices = (tend: Pick<WorkerTend, "stations">, stationId: string): ModelPrices => async () => {
	if (tend.stations === undefined) throw new Error("this Tend offers no model catalog");
	const info = await tend.stations.models({ stationId, program: "pi" });
	if (info.status !== undefined && info.status !== "ok") throw new Error("the pi model catalog is unavailable");
	return modelsFromInfo(info);
};
