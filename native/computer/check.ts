import { mkdirSync } from "node:fs";
import { join, relative } from "node:path";

import { $ } from "bun";

/** Compile the computer-use program, run its own tests, and see it refuse a caller that is not the daemon. */
const root = join(import.meta.dir, "../..");
const out = join(root, ".cache/computer");
mkdirSync(out, { recursive: true });
// An older Swift, as GitHub's runners have it, gives up on what takes this one long.
const SLOW_MS = 60;
const swift = async (sources: readonly string[], to: string) => {
  const { exitCode, stderr } =
    await $`swiftc -parse-as-library -target arm64-apple-macosx14.0 -Xlinker -weak_framework -Xlinker LightweightCodeRequirements -Xfrontend -warn-long-expression-type-checking=${SLOW_MS} ${sources.map((name) => join(import.meta.dir, name))} -o ${join(out, to)}`
      .nothrow()
      .quiet();
  return { isBuilt: exitCode === 0, said: stderr.toString() };
};
/** Where Swift took too long to type-check an expression, or gave up on it. */
const slowIn = (said: string): readonly string[] =>
  [
    ...said.matchAll(
      /^(.+\.swift:\d+):\d+: (?:warning: expression took (\d+)ms to type-check|error: the compiler is unable to type-check this expression)/gm,
    ),
  ].map(
    ([, at, ms]) =>
      `${relative(root, at!)} ${ms === undefined ? "was given up" : `took ${ms} ms`}`,
  );

const compile = async (
  sources: readonly string[],
  to: string,
): Promise<void> => {
  const { isBuilt, said } = await swift(sources, to);
  const slow = slowIn(said);
  if (slow.length > 0)
    throw new Error(
      `Swift takes too long to type-check these. Split them, or give their closures types:\n${slow.join("\n")}`,
    );
  process.stderr.write(said);
  if (!isBuilt) throw new Error(`${to} does not compile`);
};
/** A guard that lets an expression through that is slow on purpose guards nothing. */
const refusesSlow = async (): Promise<void> => {
  const { said } = await swift(["fixtures/Slow.swift"], "slow");
  if (!slowIn(said).some((one) => one.includes("fixtures/Slow.swift:2")))
    throw new Error(
      `An expression that is slow on purpose went through. Swift said:\n${said}`,
    );
};
await Promise.all([
  refusesSlow(),
  compile(
    ["Computer.swift", "Panels.swift", "Acting.swift", "Tests.swift"],
    "tests",
  ),
  compile(
    [
      "Computer.swift",
      "Panels.swift",
      "Acting.swift",
      "Bar.swift",
      "Main.swift",
    ],
    "tend-computer",
  ),
]);
await $`${join(out, "tests")}`;
const answer = await $`${join(out, "tend-computer")} < ${Buffer.from("{}")}`
  .nothrow()
  .quiet();
if (
  answer.exitCode === 0 ||
  !`${answer.stdout}${answer.stderr}`.includes("only runs from the Tend daemon")
)
  throw new Error("the program answered a caller that is not the daemon");
