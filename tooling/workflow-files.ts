import { resolve } from "node:path";
import { z } from "zod";

/** The workflows under .github, as the tests about them read them. */

const FOLDER = resolve(import.meta.dir, "../.github/workflows");

const step = z.looseObject({
  id: z.string().optional(),
  name: z.string().optional(),
  if: z.string().optional(),
  uses: z.string().optional(),
  run: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
  with: z.record(z.string(), z.unknown()).optional(),
});
const job = z.looseObject({
  needs: z
    .union([z.string(), z.array(z.string())])
    .default([])
    .transform((names) => [names].flat()),
  if: z.string().optional(),
  uses: z.string().optional(),
  secrets: z.unknown().optional(),
  permissions: z.unknown().optional(),
  environment: z.string().optional(),
  "runs-on": z.string().optional(),
  "timeout-minutes": z.number().optional(),
  outputs: z.record(z.string(), z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  strategy: z
    .looseObject({
      matrix: z.record(z.string(), z.unknown()),
      "fail-fast": z.boolean().optional(),
    })
    .optional(),
  steps: z.array(step).default([]),
});
const workflow = z.looseObject({
  on: z.record(z.string(), z.unknown()),
  permissions: z.record(z.string(), z.string()).optional(),
  concurrency: z
    .looseObject({
      group: z.string(),
      "cancel-in-progress": z.union([z.boolean(), z.string()]),
    })
    .optional(),
  env: z.record(z.string(), z.string()).default({}),
  jobs: z.record(z.string(), job),
});

export type WorkflowStep = z.infer<typeof step>;
export type WorkflowJob = z.infer<typeof job>;
export type WorkflowJobs = Readonly<Record<string, WorkflowJob>>;
export type Workflow = z.infer<typeof workflow> & { readonly text: string };

export const workflowNames: readonly string[] = [
  ...new Bun.Glob("*.yml").scanSync(FOLDER),
]
  .map((file) => file.replace(/\.yml$/, ""))
  .sort();

export const workflowNamed = async (name: string): Promise<Workflow> => {
  const text = await Bun.file(`${FOLDER}/${name}.yml`).text();
  return { ...workflow.parse(Bun.YAML.parse(text)), text };
};

/** Everything a job runs, in order. */
export const runsOf = (one: WorkflowJob | undefined): string => {
  if (one === undefined) throw new Error("the workflow has no such job");
  return one.steps.map(({ run }) => run ?? "").join("\n");
};

/** Every job that has to pass before this one starts. */
export const lineageOf = (
  jobs: WorkflowJobs,
  name: string,
): readonly string[] =>
  (jobs[name]?.needs ?? []).flatMap((one) => [one, ...lineageOf(jobs, one)]);

export const holdsSecrets = (one: unknown): boolean =>
  JSON.stringify(one).includes("secrets.");
