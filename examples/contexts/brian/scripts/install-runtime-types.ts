/** Add the Bun runtime declarations used by this setup's file helpers and
 * monitors to the SDK declarations emitted by Tend. Both are generated from
 * the build's dependencies; this setup maintains no partial Bun API shim. */
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [tree, tendRepo] = Bun.argv.slice(2);
if (!tree || !tendRepo) throw new Error("Expected the setup tree and Tend repository.");
cpSync(join(tendRepo, "node_modules/bun-types"), join(tree, "types/vendor/bun"), { recursive: true });
const configPath = join(tree, "tsconfig.json");
const config = JSON.parse(readFileSync(configPath, "utf8"));
config.compilerOptions.types = [...new Set([...config.compilerOptions.types, "bun"])];
// The controller file is an owned link. Tend projects its sibling imports
// with that file; TypeScript needs the same two directory roots to resolve them.
config.compilerOptions.rootDirs = ["./contexts/workers/prs", "./contexts/prs"];
// UI test dependencies are supplied by scripts/test.ts, not installed in the setup.
config.exclude = ["**/*.test.ts", "**/*.test.tsx", "**/test-dom.ts"];
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
