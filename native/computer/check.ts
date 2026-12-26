import { mkdirSync } from "node:fs";
import { join, relative } from "node:path";

import { $ } from "bun";

/**
 * Compile the computer-use program, run its own tests, and see it refuse a caller that is not the daemon.
 * Asked for its `types`, it only has Swift type-check every file, which takes seconds and builds nothing.
 */
const root = join(import.meta.dir, "../..");
const out = join(root, ".cache/computer");
const isTypesOnly = process.argv.includes("types");
// An older Swift, as GitHub's runners have it, gives up on what takes this one long.
const SLOW_MS = 60;
const SHARED = ["Computer.swift", "Panels.swift", "Acting.swift"];

const swift = async (sources: readonly string[], to: string | null) => {
  const into =
    to === null
      ? ["-typecheck"]
      : [
          ...["-Xlinker", "-weak_framework"],
          ...["-Xlinker", "LightweightCodeRequirements"],
          ...["-o", join(out, to)],
        ];
  const { exitCode, stderr } =
    await $`swiftc ${into} -parse-as-library -target arm64-apple-macosx14.0 -Xfrontend -warn-long-expression-type-checking=${SLOW_MS} ${sources.map((name) => join(import.meta.dir, name))}`
      .nothrow()
      .quiet();
  return { isFine: exitCode === 0, said: stderr.toString() };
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

/** What is wrong with one program, after all that Swift said of it. */
const faultsOf = async (
  name: string,
  sources: readonly string[],
): Promise<readonly string[]> => {
  const { isFine, said } = await swift(
    [...SHARED, ...sources],
    isTypesOnly ? null : name,
  );
  process.stderr.write(said);
  const slow = slowIn(said);
  return [
    ...(slow.length === 0
      ? []
      : [
          `Swift takes too long to type-check these. Split them, or give their closures types:\n${slow.join("\n")}`,
        ]),
    ...(isFine ? [] : [`${name} does not compile`]),
  ];
};
/** A guard that lets an expression through that is slow on purpose guards nothing. */
const faultsOfTheGuard = async (): Promise<readonly string[]> => {
  const { isFine, said } = await swift(["fixtures/Slow.swift"], null);
  if (slowIn(said).some((one) => one.includes("fixtures/Slow.swift:2 ")))
    return [];
  if (!isFine) return [`Swift could not check fixtures/Slow.swift.\n${said}`];
  return [
    `An expression that is slow on purpose went through. Swift said:\n${said}`,
  ];
};
if (!isTypesOnly) mkdirSync(out, { recursive: true });
const faults = (
  await Promise.all([
    faultsOfTheGuard(),
    faultsOf("tests", ["Tests.swift"]),
    faultsOf("tend-computer", ["Bar.swift", "Main.swift"]),
  ])
).flat();
if (faults.length > 0) throw new Error(faults.join("\n"));
if (isTypesOnly) process.exit(0);

await $`${join(out, "tests")}`;
const answer = await $`${join(out, "tend-computer")} < ${Buffer.from("{}")}`
  .nothrow()
  .quiet();
if (
  answer.exitCode === 0 ||
  !`${answer.stdout}${answer.stderr}`.includes("only runs from the Tend daemon")
)
  throw new Error("the program answered a caller that is not the daemon");
