import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { $ } from "bun";

/** Compile the computer-use program, run its own tests, and see it refuse a caller that is not the daemon. */
const root = join(import.meta.dir, "../..");
const out = join(root, ".cache/computer");
mkdirSync(out, { recursive: true });
const compile = (sources: readonly string[], to: string) =>
  $`swiftc -parse-as-library -target arm64-apple-macosx14.0 -Xlinker -weak_framework -Xlinker LightweightCodeRequirements ${sources.map((name) => join(import.meta.dir, name))} -o ${join(out, to)}`;
await Promise.all([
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
