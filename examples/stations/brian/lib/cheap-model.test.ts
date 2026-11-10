import { expect, test } from "bun:test";

import { createCheapModel, DEFAULT_CHEAP_MODEL, type PricedModel } from "./cheap-model";
import type { ManagedCommandRunner } from "./managed-command";

const FLASH = "litellm/fireworks/global/deepseek-v4-1-flash";
const LUNA = "litellm/openai/us/gpt-5.6-luna";
const OPUS = "litellm/anthropic/us/claude-opus-5-5";
const UNPRICED = "litellm/somewhere/new-model";

const CATALOG: readonly PricedModel[] = [
	{ value: FLASH, cost: { input: 0.14 } },
	{ value: LUNA, cost: { input: 0.3 } },
	{ value: OPUS, cost: { input: 5 } },
	{ value: UNPRICED },
];

const recording = (stdout = "answer\n") => {
	const calls: string[][] = [];
	const runner: ManagedCommandRunner = { run: async (argv) => { calls.push([...argv]); return { exitCode: 0, stdout, stderr: "" }; } };
	return { calls, runner };
};

const ask = { system: "be brief", prompt: "hello", timeoutMs: 1_000 };

test("a job whose model costs more than the cap is refused in words naming the model and the cap, and nothing runs", async () => {
	const { calls, runner } = recording();
	const cheap = createCheapModel({ runner, prices: async () => CATALOG, models: { commentTriage: OPUS } });
	expect(await cheap.ask({ job: "commentTriage", ...ask })).toEqual({ trouble: `model ${OPUS} costs $5.00 per 1M input tokens; commentTriage allows at most $0.50.` });
	expect(calls).toEqual([]);
});

test("a job's own cap can only lower the shared one", async () => {
	const { runner } = recording();
	const lower = createCheapModel({ runner, prices: async () => CATALOG, models: { naming: LUNA }, caps: { naming: 0.2 } });
	expect(await lower.ask({ job: "naming", ...ask })).toEqual({ trouble: `model ${LUNA} costs $0.30 per 1M input tokens; naming allows at most $0.20.` });
	const higher = createCheapModel({ runner, prices: async () => CATALOG, models: { naming: OPUS }, caps: { naming: 10 } });
	expect(await higher.ask({ job: "naming", ...ask })).toEqual({ trouble: `model ${OPUS} costs $5.00 per 1M input tokens; naming allows at most $0.50.` });
});

test("a model the catalog prices nowhere is refused", async () => {
	const { calls, runner } = recording();
	const cheap = createCheapModel({ runner, prices: async () => CATALOG, models: { naming: UNPRICED } });
	expect(await cheap.ask({ job: "naming", ...ask })).toEqual({ trouble: `model ${UNPRICED} reports no price per 1M input tokens; naming allows only priced models up to $0.50.` });
	const missing = createCheapModel({ runner, prices: async () => CATALOG, models: { naming: "litellm/not/listed" } });
	expect(await missing.ask({ job: "naming", ...ask })).toEqual({ trouble: "model litellm/not/listed reports no price per 1M input tokens; naming allows only priced models up to $0.50." });
	expect(calls).toEqual([]);
});

test("a catalog that cannot be read refuses the call and says why", async () => {
	const { calls, runner } = recording();
	const cheap = createCheapModel({ runner, prices: async () => { throw new Error("no catalog yet"); }, models: { naming: FLASH } });
	expect(await cheap.ask({ job: "naming", ...ask })).toEqual({ trouble: `model ${FLASH} has no price that could be read: no catalog yet` });
	expect(calls).toEqual([]);
});

test("a priced model runs once through pi with the system prompt, the prompt and the timeout, and answers its text", async () => {
	const seen: { argv: string[]; timeoutMs: number | undefined }[] = [];
	const runner: ManagedCommandRunner = { run: async (argv, options) => { seen.push({ argv: [...argv], timeoutMs: options?.timeoutMs }); return { exitCode: 0, stdout: "the answer\n", stderr: "" }; } };
	const cheap = createCheapModel({ runner, prices: async () => CATALOG, models: { naming: FLASH } });
	expect(await cheap.ask({ job: "naming", ...ask })).toEqual({ text: "the answer\n" });
	expect(seen).toHaveLength(1);
	expect(seen[0]!.argv.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
	expect(seen[0]!.argv.slice(4)).toEqual([FLASH, "be brief", "hello"]);
	expect(seen[0]!.timeoutMs).toBe(1_000);
});

test("each job reaches its own configured model, and a job with none falls to the default cheap model", async () => {
	const { calls, runner } = recording();
	const cheap = createCheapModel({ runner, prices: async () => CATALOG, models: { naming: LUNA, commentTriage: FLASH } });
	await cheap.ask({ job: "naming", ...ask });
	await cheap.ask({ job: "commentTriage", ...ask });
	expect(calls.map((argv) => argv[4])).toEqual([LUNA, FLASH]);
	const defaulted = recording();
	await createCheapModel({ runner: defaulted.runner, prices: async () => [{ value: DEFAULT_CHEAP_MODEL, cost: { input: 0.14 } }], models: {} }).ask({ job: "commentTriage", ...ask });
	expect(defaulted.calls.map((argv) => argv[4])).toEqual([DEFAULT_CHEAP_MODEL]);
});

test("a model the catalog lists under another name it resolves to is priced by that row", async () => {
	const { calls, runner } = recording();
	const cheap = createCheapModel({ runner, prices: async () => [{ value: "flash", resolves: FLASH, cost: { input: 0.14 } }], models: { naming: FLASH } });
	expect(await cheap.ask({ job: "naming", ...ask })).toEqual({ text: "answer\n" });
	expect(calls).toHaveLength(1);
});

test("a failed run, a nonzero exit and a provider's answer come back as trouble in plain words", async () => {
	const failing: ManagedCommandRunner = { run: async () => { throw new Error("/bin/sh timed out after 1000ms"); } };
	expect(await createCheapModel({ runner: failing, prices: async () => CATALOG, models: { naming: FLASH } }).ask({ job: "naming", ...ask }))
		.toEqual({ trouble: "pi call failed: /bin/sh timed out after 1000ms" });
	const provider: ManagedCommandRunner = { run: async () => ({ exitCode: 1, stdout: "", stderr: 'Error: 429: {"error":{"type":"budget_exceeded","message":"Key over budget"}}' }) };
	expect(await createCheapModel({ runner: provider, prices: async () => CATALOG, models: { naming: FLASH } }).ask({ job: "naming", ...ask }))
		.toEqual({ trouble: "pi call exited 1: the model provider answered 429 (budget exceeded): Key over budget" });
});

const HAIKU = "claude-haiku-5-5";
const OVER_BUDGET = 'Error: 429: {"error":{"type":"budget_exceeded","message":"Key over budget"}}';

const keyOverBudget = (claude: { exitCode: number; stdout: string; stderr: string }) => {
	const calls: string[][] = [];
	const runner: ManagedCommandRunner = {
		run: async (argv) => {
			calls.push([...argv]);
			return argv[3]!.endsWith("-fallback") ? claude : { exitCode: 1, stdout: "", stderr: OVER_BUDGET };
		},
	};
	return { calls, cheap: createCheapModel({ runner, prices: async () => CATALOG, models: { naming: FLASH }, fallback: HAIKU }) };
};

test("a key over its budget asks the fallback model through Claude Code once, with the same words, and answers its text", async () => {
	const { calls, cheap } = keyOverBudget({ exitCode: 0, stdout: "haiku says\n", stderr: "" });
	expect(await cheap.ask({ job: "naming", ...ask })).toEqual({ text: "haiku says\n" });
	expect(calls).toHaveLength(2);
	expect(calls[1]!.slice(3)).toEqual(["tend-naming-fallback", HAIKU, "be brief", "hello"]);
	expect(calls[1]![2]).toContain("claude");
});

test("when the fallback fails too the ask is trouble naming both, so nothing is guessed", async () => {
	const { cheap } = keyOverBudget({ exitCode: 1, stdout: "", stderr: "usage limit reached" });
	expect(await cheap.ask({ job: "naming", ...ask })).toEqual({ trouble: "pi call exited 1: the model provider answered 429 (budget exceeded): Key over budget; claude-haiku-5-5 through Claude Code exited 1: usage limit reached" });
});

test("trouble other than an over-budget key never reaches the fallback", async () => {
	const calls: string[][] = [];
	const runner: ManagedCommandRunner = { run: async (argv) => { calls.push([...argv]); return { exitCode: 1, stdout: "", stderr: 'Error: 500: {"error":{"message":"boom"}}' }; } };
	await createCheapModel({ runner, prices: async () => CATALOG, models: { naming: FLASH }, fallback: HAIKU }).ask({ job: "naming", ...ask });
	expect(calls).toHaveLength(1);
});
