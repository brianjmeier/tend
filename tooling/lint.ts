import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sourceIssues } from "./source-policy";
import { REPO_ROOT, run } from "./toolchain";

const files = Bun.spawnSync(
  ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { cwd: REPO_ROOT },
);
if (files.exitCode !== 0) throw new Error(files.stderr.toString());
let failed = false;
for (const path of files.stdout.toString().split("\0")) {
  if (!path || /\.(?:woff2|png|webp|jpg|mp4|icns)$/.test(path)) continue;
  const target = join(REPO_ROOT, path);
  if (!lstatSync(target, { throwIfNoEntry: false })?.isFile()) continue;
  const data = readFileSync(target);
  if (data.includes(0)) continue;
  for (const issue of sourceIssues(path, data.toString())) {
    console.error(`✗ ${path}:${issue.line}: ${issue.problem}`);
    failed = true;
  }
}
const code = await run([process.execPath, "lint", "--no-script", "--quiet"]);
process.exitCode = code || (failed ? 1 : 0);
