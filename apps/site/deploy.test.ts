import { expect, test } from "bun:test";

import { workflowNamed } from "../../tooling/workflow-files";
import scripts from "../../package.json";
import vercel from "./vercel.json";

test("only main deploys, so no branch's own preview reaches it", () => {
  expect(vercel.git.deploymentEnabled).toEqual({ "**": false, main: true });
});

test("CI builds the site with the command its deploy runs", async () => {
  const { jobs } = await workflowNamed("ci");
  expect("build:site" in scripts.scripts).toBe(true);
  expect(vercel.buildCommand).toBe("cd ../.. && bun run build:site");
  expect(jobs["gates"]!.steps.map((step) => step.run)).toContain(
    "bun run build:site",
  );
});
