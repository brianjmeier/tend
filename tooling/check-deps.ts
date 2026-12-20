import { resolve } from "node:path";

import { checkBoundaries } from "./check-boundaries";
import {
  checkErrorModel,
  checkRuntimeOwnership,
  collectDaemonSources,
  errorModelAllowances,
  pendingOwners,
  standaloneRuntimes,
} from "./check-runtime-ownership";
import { checkTree, nodeTreeFiles } from "./check-tree";

const root = resolve(import.meta.dir, "..");

const [sources, tree, boundaries] = await Promise.all([
  collectDaemonSources(),
  checkTree(root, nodeTreeFiles),
  checkBoundaries(root),
]);

const runtimeViolations = [
  ...checkRuntimeOwnership(sources),
  ...checkErrorModel(sources),
];

let failed = false;

if (runtimeViolations.length > 0) {
  console.error(runtimeViolations.join("\n"));
  failed = true;
} else {
  const carried = errorModelAllowances.reduce(
    (total, allowance) => total + allowance.count,
    0,
  );
  console.log(
    `Daemon runtime ownership checked across ${sources.length} daemon modules (${standaloneRuntimes.length} standalone runtimes, ${pendingOwners.length} pending owners; error model rules A, B and D, ${carried} carried sites in ${errorModelAllowances.length} allowances).`,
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
