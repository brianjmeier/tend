import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { $ } from "bun";

import { ensurePinnedBun, REPO_ROOT, run, withBunOnPath } from "./toolchain";

export const LOGS = ".cache/tend/verify/latest";

export type Command = readonly string[];
export type Step = { readonly name: string; readonly command: Command };
export type Outcome = {
  readonly name: string;
  readonly code: number;
  readonly ms: number;
  readonly detail: string;
  readonly logPath: string;
  readonly output: string;
};

export const outputOf = async (
  command: Command,
): Promise<{ readonly code: number; readonly output: string }> => {
  const ran = await $`${[...command]} < /dev/null`
    .cwd(REPO_ROOT)
    .env(withBunOnPath())
    .nothrow()
    .quiet();
  return { code: ran.exitCode, output: `${ran.stdout}${ran.stderr}` };
};

/** Bun's own totals, added up over every `bun test` a step ran. */
const testTotals = (lines: readonly string[]): string | null => {
  const sum = (kind: RegExp): number =>
    lines.reduce(
      (total, line) =>
        total + Number((kind.exec(line)?.[1] ?? "0").replaceAll(",", "")),
      0,
    );
  const files = sum(/^Ran\s+\d[\d,]*\s+tests\s+across\s+(\d[\d,]*)\s+files?\./);
  const pass = sum(/^(\d[\d,]*)\s+pass$/);
  const fail = sum(/^(\d[\d,]*)\s+fail$/);
  const skip = sum(/^(\d[\d,]*)\s+skip$/);
  if (files === 0 && pass === 0 && fail === 0) return null;
  const said = (count: number): string => count.toLocaleString("en-US");
  return `${said(pass)} pass, ${said(fail)} fail${skip > 0 ? `, ${skip} skip` : ""} (${said(files)} files)`;
};

export const summaryOf = (output: string, code: number): string => {
  const lines = output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const totals = testTotals(lines);
  if (totals !== null) return totals;
  const sealed = lines.filter((line) =>
    /^(mac|ios|open|overlay|layout|force quit[\w ]*): /.test(line),
  );
  if (sealed.length > 0) return sealed.join(" · ");
  // Cargo gives a total for each test program, and the last one is often empty.
  const cargo = [
    ...output.matchAll(/^test result: .*?(\d+) passed; (\d+) failed/gm),
  ];
  if (cargo.length > 0) {
    const sum = (at: 1 | 2): number =>
      cargo.reduce((total, found) => total + Number(found[at]), 0);
    return `${sum(1)} passed, ${sum(2)} failed`;
  }
  const failed =
    code === 0
      ? undefined
      : lines.find((line) => /^✗|error:|Error:/.test(line));
  return (failed ?? lines.at(-1) ?? "").replace(/^✓\s*/, "").slice(0, 120);
};

export const durationWords = (ms: number): string =>
  ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`;

export const failureExcerpt = (output: string): string => {
  const lines = output.split("\n").filter((line) => line.trim() !== "");
  const failing = lines.filter((line) =>
    /^\(fail\)|^✗|^error\b|^Error:|\bfail\b|FAIL|NOT sealed|NOT laid out|NOT kept|\|\s*red\s*\|$|:\s*red$/.test(
      line.trim(),
    ),
  );
  return (failing.length > 0 ? failing.slice(0, 30) : lines.slice(-30)).join(
    "\n",
  );
};

/** Run one step into its own log, and say in a line how it ended. */
export const runStep = async ({ name, command }: Step): Promise<Outcome> => {
  const started = performance.now();
  const { code, output } = await outputOf(command);
  const ms = performance.now() - started;
  const logPath = join(LOGS, `${name.replaceAll(" ", "-")}.log`);
  await mkdir(join(REPO_ROOT, LOGS), { recursive: true });
  await writeFile(join(REPO_ROOT, logPath), output);
  const detail = summaryOf(output, code);
  console.log(
    `  ${code === 0 ? "PASS" : "FAIL"}  ${name.padEnd(14)} ${durationWords(ms).padStart(7)}  ${detail}`,
  );
  return { name, code, ms, detail, logPath, output };
};

const BUN = process.execPath;

/** What every change must pass. With no name, `bun run check` runs these together. */
const EVERY_CHANGE: Readonly<Record<string, Command>> = {
  types: [BUN, "check", "--no-script"],
  // Without --quiet the warnings push the errors out of what lint prints.
  lint: [BUN, "lint", "--no-script", "--quiet"],
  format: [BUN, "fmt", "--no-script", "--check"],
  deps: [BUN, "tooling/check-deps.ts"],
};

const CHECKS: Readonly<Record<string, Command>> = {
  ...EVERY_CHANGE,
  words: [BUN, "tooling/check-words.ts"],
  clippy: [
    ...["bash", "-c"],
    "bun run build:page && cargo clippy --manifest-path native/shell/Cargo.toml --all-targets -- -D warnings",
  ],
};

const checkStep = (name: string): Step => ({
  name: `check ${name}`,
  command: CHECKS[name]!,
});

export const everyChange = Object.keys(EVERY_CHANGE).map(checkStep);
export const words = checkStep("words");

if (import.meta.main) {
  await ensurePinnedBun();
  const names = process.argv.slice(2);
  const unknown = names.filter((name) => !Object.hasOwn(CHECKS, name));
  if (unknown.length > 0) {
    console.error(
      `There is no check named ${unknown.join(" or ")}. Run bun run check, or name any of: ${Object.keys(CHECKS).join(", ")}`,
    );
    process.exitCode = 2;
  } else if (names.length === 1)
    process.exitCode = await run(CHECKS[names[0]!]!);
  else {
    const steps = names.length === 0 ? everyChange : names.map(checkStep);
    const failed = (await Promise.all(steps.map(runStep))).filter(
      (one) => one.code !== 0,
    );
    for (const { name, output } of failed)
      process.stderr.write(`\n--- ${name} ---\n${output}`);
    if (failed.length > 0) process.exitCode = 1;
  }
}
