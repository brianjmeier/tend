import { availableParallelism, loadavg } from "node:os";

export type Machine = {
  readonly cores: () => number;
  readonly minuteLoad: () => number;
  readonly use: "dedicated" | "shared";
};

export type Run = "suite" | "lane";

export const MOST: { readonly [R in Run]: number } = { suite: 8, lane: 2 };

export type Chosen = { readonly parallel: number; readonly words: string };

export const chosen = (machine: Machine, run: Run): Chosen => {
  const cores = machine.cores();
  const load = machine.minuteLoad();
  const busy = machine.use === "dedicated" ? 1 : Math.max(1, Math.ceil(load));
  const parallel = Math.max(1, Math.min(MOST[run], cores - busy));
  return {
    parallel,
    words: `bun test runs ${parallel} at a time: ${cores} cores, ${load.toFixed(1)} load over the last minute, at most ${MOST[run]} for the ${run}`,
  };
};

const realMachine: Machine = {
  cores: availableParallelism,
  minuteLoad: () => loadavg()[0]!,
  use:
    process.env.RUNNER_ENVIRONMENT === "github-hosted" ? "dedicated" : "shared",
};

const runOf = (word: string | undefined): Run => {
  if (word === "suite" || word === "lane") return word;
  throw new Error(`the first word names the run, suite or lane, not ${word}`);
};

const BROWSER_TESTS = ".browser.test.ts";

export const batches = (
  use: Machine["use"],
  args: readonly string[],
): readonly (readonly string[])[] => {
  if (use === "shared" || !args.includes("./apps") || !args.includes("./tests"))
    return [args];
  if (args.includes("--path-ignore-patterns=**/tests/tracer/**")) {
    const shard = args.find((arg) => arg.startsWith("--shard="));
    if (!shard) return [args];
    const suite = [...args, `--path-ignore-patterns=**/*${BROWSER_TESTS}`];
    return shard.startsWith("--shard=1/") ? [[BROWSER_TESTS], suite] : [suite];
  }
  return [
    args.filter((arg) => arg !== "./tests"),
    args.filter((arg) => !arg.startsWith("./") || arg === "./tests"),
  ];
};

if (import.meta.main) {
  const [word, ...args] = process.argv.slice(2);
  const { parallel, words } = chosen(realMachine, runOf(word));
  console.log(words);
  for (const batch of batches(realMachine.use, args)) {
    const workers = batch.includes(BROWSER_TESTS) ? 1 : parallel;
    const tests = Bun.spawn(
      [process.execPath, "test", `--parallel=${workers}`, ...batch],
      { stdio: ["inherit", "inherit", "inherit"] },
    );
    const result = await tests.exited;
    if (result !== 0) process.exit(result);
  }
}
