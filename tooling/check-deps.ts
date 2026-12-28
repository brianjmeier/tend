import { resolve } from "node:path";

import { checkBoundaries } from "./check-boundaries";
import {
  checkErrorModel,
  checkProcessStarts,
  checkRuntimeOwnership,
  collectAgentSources,
  collectDaemonSources,
  standaloneRuntimes,
} from "./check-runtime-ownership";
import { checkTree, nodeTreeFiles } from "./check-tree";

const root = resolve(import.meta.dir, "..");

const [sources, agentSources, tree, boundaries] = await Promise.all([
  collectDaemonSources(),
  collectAgentSources(),
  checkTree(root, nodeTreeFiles),
  checkBoundaries(root),
]);

const runtimeViolations = [
  ...checkRuntimeOwnership(sources),
  ...checkErrorModel(sources),
  ...checkProcessStarts(agentSources),
];

let failed = false;

if (runtimeViolations.length > 0) {
  console.error(runtimeViolations.join("\n"));
  failed = true;
} else {
  console.log(
    `Daemon runtime ownership checked across ${sources.length} daemon modules (${standaloneRuntimes.length} standalone runtimes; error model rules A, B and D).`,
  );
}

if (tree.kind === "missing") {
  console.error(tree.why);
  failed = true;
} else if (tree.violations.length > 0) {
  console.error(tree.violations.join("\n"));
  failed = true;
} else {
  console.log(
    `apps/, packages/, native/, roles/, toolkits/ and tests/ stand alone across ${tree.files} files.`,
  );
}

if (boundaries.missing !== undefined) {
  console.error(boundaries.missing);
  failed = true;
} else if (boundaries.violations.length > 0) {
  console.error(boundaries.violations.join("\n"));
  failed = true;
} else {
  console.log(
    `Architecture boundaries checked across ${boundaries.modules} source modules.`,
  );
}

if (failed) process.exitCode = 1;
