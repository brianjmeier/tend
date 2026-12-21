import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { parseArgs } from "node:util";
import { ask, inventory } from "./agent";
import { exercise } from "./garden";
import { grade, selected, type RecordOfTrial } from "./grade";
import { scenarios, type Scenario } from "./scenarios";

type Entry =
  | { scenario: Scenario; round: number; record: RecordOfTrial }
  | { scenario: Scenario; round: number; error: string };
type Summary = {
  variant: Scenario["variant"];
  passed: boolean;
  savingOpened: boolean;
  checks: ReturnType<typeof grade>["checks"];
};

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    model: { type: "string" },
    id: { type: "string" },
    repeat: { type: "string" },
    out: { type: "string" },
    replay: { type: "string" },
    jobs: { type: "string" },
  },
});
const { replay } = values;
if (replay && Object.keys(values).some((k) => k !== "replay"))
  throw new Error("Use --replay alone with a saved directory.");
const folder = resolve(
  replay ?? values.out ?? ".cache/listeners/" + Date.now(),
);
const write = (path: string, data: unknown) =>
  writeFileSync(join(folder, path), JSON.stringify(data, null, 2), {
    flag: "wx",
    mode: 0o600,
  });
const read = (path: string) =>
  JSON.parse(readFileSync(join(folder, path), "utf8"));
const reports: Summary[] = [];
let errors = 0;
const score = (e: Entry) => {
  const label = e.scenario.id + " #" + e.round;
  if ("error" in e) {
    errors++;
    console.error("ERROR", label, e.error);
    return;
  }
  const { passed, savingOpened, first, checks, checked, recipients } = grade(
    e.scenario,
    e.record,
  );
  reports.push({ variant: e.scenario.variant, passed, savingOpened, checks });
  const missed = recipients
    ? Object.entries(recipients)
        .filter(([, ok]) => !ok)
        .map(([k]) => k)
    : [];
  const blocked = [
    ...e.record.evidence.blocked,
    ...(e.record.transfer?.blocked ?? []),
  ];
  console.log(
    passed ? "PASS" : "FAIL",
    label,
    "first=" + first,
    "saving=" + savingOpened,
    "checked=" + checked,
    Object.entries(checks)
      .filter(([, ok]) => !ok)
      .map(([k]) => k)
      .join(","),
    ...(missed.length ? ["recipient=" + missed.join(",")] : []),
    ...(blocked.length ? ["blocked=" + blocked.join(",")] : []),
  );
};

if (replay) {
  const manifest = read("manifest.json");
  for (const item of manifest.trials) {
    const e: Entry = read(item.file);
    if (
      e.round !== item.round ||
      JSON.stringify(item.scenario) !== JSON.stringify(e.scenario)
    )
      throw new Error("Unexpected trial " + item.file);
    score(e);
  }
} else {
  const repeat = Number(values.repeat ?? 1),
    jobs = Number(values.jobs ?? 1);
  if (![repeat, jobs].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new Error("Use positive integers for --repeat and --jobs.");
  const model = values.model ?? "haiku";
  const picked = scenarios.filter((s) => s.id.includes(values.id ?? ""));
  if (!picked.length) throw new Error("No matching scenarios");
  const setup = await inventory();
  const trials = Array.from({ length: repeat }, (_, i) =>
    picked.map((s) => ({
      file: s.id + "-" + (i + 1) + ".json",
      scenario: s,
      round: i + 1,
    })),
  ).flat();
  mkdirSync(dirname(folder), { recursive: true });
  mkdirSync(folder, { mode: 0o700 });
  const git = Bun.spawnSync(["git", "rev-parse", "HEAD"], {
    cwd: import.meta.dir,
  });
  write("manifest.json", {
    model,
    build: git.exitCode === 0 ? git.stdout.toString().trim() : null,
    skills: setup.skills,
    tools: setup.tools,
    trials,
  });
  console.log("Recording", trials.length, "trials in", folder);
  const queue = [...trials];
  async function worker() {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const { file, scenario, round } = item;
      let entry: Entry;
      try {
        const answer = await ask(scenario, model, setup);
        const source = selected(answer.evidence);
        const transfer =
          source && source.every === scenario.every
            ? await exercise(scenario, source)
            : null;
        entry = { scenario, round, record: { ...answer, transfer } };
      } catch (error) {
        entry = { scenario, round, error: String(error) };
      }
      write(file, entry);
      score(entry);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(jobs, trials.length) }, worker),
  );
}
for (const group of ["natural", "noisy", "control", "named"]) {
  const lines = reports.filter((r) => r.variant === group);
  if (lines.length)
    console.log(
      group,
      lines.filter((r) => r.passed).length + "/" + lines.length,
      "passed,",
      lines.filter((r) => r.savingOpened).length,
      "opened saving",
    );
}
if (reports.length) {
  const misses = new Map<string, number>();
  for (const { checks } of reports)
    for (const [name, ok] of Object.entries(checks))
      if (!ok) misses.set(name, (misses.get(name) ?? 0) + 1);
  console.log("Failed checks", Object.fromEntries([...misses].sort()));
}
console.log(errors, "run errors");
if (errors || reports.some((r) => !r.passed) || !reports.length)
  process.exitCode = 1;
