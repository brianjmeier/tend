import {
  existsSync,
  mkdirSync,
  readFileSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import {
  bytes,
  digest,
  hash,
  read,
  requireEvidence,
  same,
  save,
} from "./files";
import { loadRole, type Inventory } from "./role";
import { author, type Settings, type Turn } from "./models";
import { validateTrace, type Trace } from "./trace";
import { scored, type Result, type Grade, type Rubric } from "./replay";
import type { Suite, Arm, Options } from "./suite";

type Entry = {
  id: string;
  suite: string;
  role: string;
  carries?: readonly string[];
  version: number;
  arm: Arm;
  round: number;
  scenario: { id: string };
  scenarioDigest: string;
  inventory: string;
  group: string;
  probes: string[];
  prompts: readonly string[];
  brief: string;
};
type Plan = {
  schema: 1;
  run: string;
  build: string;
  started: string;
  bun: string;
  settings: Settings;
  rubric: Rubric;
  inventories: Record<string, Inventory>;
  trials: Entry[];
};
type RecordOfRun = {
  id: string;
  plan: string;
  trace: Trace;
  image: string | null;
  launch?: string;
  turns?: Turn[];
  record?: unknown;
  grade?: Grade;
  error?: string;
  partial?: unknown;
};
type Manifest = {
  plan: string;
  results: { id: string; file: string; sha: string }[];
};
export function fresh(root: string) {
  mkdirSync(dirname(root), { recursive: true });
  mkdirSync(root, { mode: 0o700 });
}
function validate(
  item: Entry,
  suite: Suite,
  r: RecordOfRun,
  inventory: Inventory,
) {
  requireEvidence(
    r.turns?.length === item.prompts.length && r.launch && r.record,
    "incomplete session",
  );
  for (const turn of r.turns)
    requireEvidence(
      typeof turn.text === "string" &&
        turn.models.length &&
        turn.opened.every((name) =>
          inventory.skills.some((s) => s.name === name),
        ),
      "invalid terminal response",
    );
  validateTrace(r.trace, item.prompts.length);
  requireEvidence(
    r.trace.every((e) => !("operation" in e) || e.role === item.role),
    "wrong author role",
  );
  suite.validate(item.scenario, r.record, item.probes, !!r.image);
}
export async function run(
  suites: Suite[],
  root: string,
  settings: Settings,
  options: Options,
  jobs: number,
) {
  const git = Bun.spawnSync(["git", "rev-parse", "HEAD"], {
    cwd: import.meta.dir,
  });
  if (git.exitCode !== 0) throw new Error("Unknown build");
  const plan: Plan = {
    schema: 1,
    run: crypto.randomUUID(),
    started: new Date().toISOString(),
    bun: Bun.version,
    build: git.stdout.toString().trim(),
    settings,
    rubric: "v2",
    inventories: {},
    trials: [],
  };
  const tasks = [];
  for (const suite of suites) {
    const inventory = await loadRole(suite.role, suite.carries);
    const filter =
      options.id ??
      (options.compare || options.candidate ? "walkthrough-" : "");
    const cases = suite.scenarios
      .filter((s) => s.id.includes(filter))
      .slice(0, Number(options.limit ?? suite.scenarios.length));
    for (let round = 1; round <= Number(options.repeat ?? 1); round++)
      for (const scenario of cases)
        for (const arm of suite.arms(options)) {
          const offered = {
            skills: inventory.skills.filter((k) => k.name !== arm.omitSkill),
            tools: inventory.tools.filter(
              (t) => !arm.onlyTool || t.call === arm.onlyTool,
            ),
          };
          const key = digest(offered);
          plan.inventories[key] = offered;
          const { launch, group, probes } = suite.plan(scenario, arm);
          const id = [suite.name, scenario.id, arm.name, round].join("/");
          const item = {
            id,
            suite: suite.name,
            role: suite.role.id,
            ...(suite.carries.length ? { carries: suite.carries } : {}),
            version: suite.version,
            arm,
            round,
            scenario,
            scenarioDigest: digest(scenario),
            inventory: key,
            group,
            probes,
            prompts: launch.prompts,
            brief: launch.brief,
          };
          tasks.push({ item, suite, launch, offered, index: tasks.length });
          plan.trials.push(item);
        }
  }
  if (
    !tasks.length ||
    new Set(tasks.map((t) => t.item.id)).size !== tasks.length
  )
    throw new Error("Empty or duplicate trial selection");
  fresh(root);
  const manifest: Manifest = {
    plan: save(root, "plan.json", plan),
    results: [],
  };
  const queue = tasks.slice();
  async function worker() {
    for (let task = queue.shift(); task; task = queue.shift()) {
      const { item, suite, launch, offered, index } = task;
      const file = "trial-" + index + ".json";
      const tmp = mkdtempSync(join(tmpdir(), "tend-"));
      const image = join(tmp, "reader.jpg");
      const r: RecordOfRun = {
        id: item.id,
        plan: manifest.plan,
        trace: [],
        image: null,
      };
      try {
        const session = await author(
          tmp,
          suite.role,
          offered,
          item.scenario.id,
          launch,
          settings,
        );
        r.launch = session.launch;
        r.turns = session.turns;
        r.trace = session.trace;
        r.record = await suite.capture(item.scenario, {
          author: session,
          settings,
          dir: tmp,
          image,
          probes: item.probes,
          inventory: offered,
        });
        if (existsSync(image))
          r.image = save(root, file + ".jpg", readFileSync(image));
        validate(item, suite, r, offered);
        r.grade = suite.grade(item.scenario, r.record, plan.rubric);
      } catch (error) {
        r.error = String(error);
        const log = join(tmp, "evidence.json");
        if (existsSync(log)) r.partial = readFileSync(log, "utf8");
        if (!r.image && existsSync(image))
          r.image = save(root, file + ".jpg", readFileSync(image));
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
      manifest.results[index] = { id: item.id, file, sha: save(root, file, r) };
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(jobs, tasks.length) }, worker),
  );
  save(root, "manifest.json", manifest);
  save(root, "seal.json", { sha: hash(bytes(root, "manifest.json")) });
}

export function replay(
  suites: Suite[],
  root: string,
  selection?: string,
  comparison?: Rubric,
): Result[] {
  const seal = read(root, "seal.json");
  requireEvidence(seal.sha, "missing run seal");
  const manifest: Manifest = read(root, "manifest.json", seal.sha);
  requireEvidence(manifest.plan, "missing plan digest");
  const plan: Plan = read(root, "plan.json", manifest.plan);
  requireEvidence(
    plan.schema === 1 &&
      plan.run &&
      plan.build &&
      ["v2", "0.0.20"].includes(plan.rubric) &&
      plan.trials.length === manifest.results.length,
    "invalid plan",
  );
  const seen = new Set<string>();
  // Validate the entire recording before any grade, even for a filtered report.
  const entries = plan.trials.map((item, i) => {
    const suite = suites.find((s) => s.name === item.suite);
    const m = manifest.results[i]!;
    const inventory = plan.inventories[item.inventory];
    requireEvidence(
      suite &&
        suite.role.id === item.role &&
        same(suite.carries, item.carries ?? []) &&
        suite.version === item.version &&
        inventory &&
        digest(inventory) === item.inventory &&
        digest(item.scenario) === item.scenarioDigest,
      "fixture or inventory mismatch",
    );
    requireEvidence(
      item.id ===
        [suite.name, item.scenario.id, item.arm.name, item.round].join("/") &&
        !seen.has(item.id) &&
        item.id === m.id &&
        m.file === "trial-" + i + ".json" &&
        m.sha,
      "trial order or duplicate",
    );
    seen.add(item.id);
    const r: RecordOfRun = read(root, m.file, m.sha);
    requireEvidence(
      r.id === item.id && r.plan === manifest.plan && !!r.error !== !!r.grade,
      "invalid terminal state",
    );
    if (r.image) bytes(root, m.file + ".jpg", r.image);
    else
      requireEvidence(
        !existsSync(join(root, m.file + ".jpg")),
        "unexpected image",
      );
    if (!r.error) validate(item, suite, r, inventory);
    return { suite, item, r };
  });
  return entries
    .filter(({ item }) => !selection || selection === item.suite)
    .map(({ suite, item, r }) => {
      const result: Result = {
        id: item.id,
        round: item.round,
        suite: item.suite,
        group: item.group + " " + item.arm.name,
        model: plan.settings.model,
        observed: [...new Set(r.turns?.flatMap((t) => t.models))],
        rubric: plan.rubric,
        opened: r.turns?.flatMap((t) => t.opened) ?? [],
        blocked: [],
        reference: item.arm.reference,
      };
      if (r.error) return { ...result, error: r.error };
      return scored(
        {
          ...result,
          blocked: suite.blocked(r.record),
          grade: suite.grade(item.scenario, r.record, plan.rubric),
        },
        r.grade,
        comparison && comparison !== plan.rubric
          ? suite.grade(item.scenario, r.record, comparison)
          : undefined,
        comparison,
      );
    });
}
