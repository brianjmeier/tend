import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [tree, tendRepo] = Bun.argv.slice(2);
if (!tree || !tendRepo) throw new Error("Expected the setup tree and Tend repository.");
cpSync(join(tendRepo, "node_modules/bun-types"), join(tree, "types/vendor/bun"), { recursive: true });
const configPath = join(tree, "tsconfig.json");
const config = JSON.parse(readFileSync(configPath, "utf8"));
config.compilerOptions.types = [...new Set([...config.compilerOptions.types, "bun"])];
config.compilerOptions.rootDirs = ["./stations/workers/prs", "./stations/prs"];
config.exclude = ["**/*.test.ts", "**/*.test.tsx", "**/test-dom.ts"];
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
