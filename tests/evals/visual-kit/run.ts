import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  gradeTrial,
  type NoteAttempt,
  type TrialGrade,
  type TrialRecord,
} from "./grade";
import { EVAL_SCENARIOS, type EvalScenario } from "./scenarios";
import { readerQuestion } from "./walkthrough-grade";
import { askClaude, askPi, askReader } from "./models";
import { WALKTHROUGH_GUIDANCE } from "./walkthrough-prompt";

type Config = "full" | "tools-only" | "baseline";
type Prompt = "current" | "candidate";

const argOf = (flag: string, fallback: string): string => {
  const index = process.argv.indexOf(flag);
  if (index < 0) return fallback;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--"))
    throw new Error(`Missing value for ${flag}`);
  return value;
};

const model = argOf("--model", "haiku");
const readerModel = argOf(
  "--reader",
  model.startsWith("pi:") ? "haiku" : model,
);
if (readerModel.startsWith("pi:"))
  throw new Error("--reader takes a Claude Code model");
const repeat = Number(argOf("--repeat", "1"));
if (!Number.isSafeInteger(repeat) || repeat < 1)
  throw new Error("Expected a positive integer for --repeat");
const config = argOf("--config", "full") as Config;
const limit = Number(argOf("--limit", String(EVAL_SCENARIOS.length)));
const compare = process.argv.includes("--compare");
const candidate = process.argv.includes("--candidate");
if (candidate && compare)
  throw new Error("Use either --compare or --candidate");
const filter = argOf("--id", compare || candidate ? "walkthrough-" : "");
const out = argOf("--out", "");
const replay = argOf("--replay", "");
if (out && replay)
  throw new Error("Use --out for a new run or --replay for a saved one");
if (!["full", "tools-only", "baseline"].includes(config))
  throw new Error(`Unknown config: ${config}`);

const ROOT = resolve(import.meta.dir, "../../..");
const MCP_SCRIPT = resolve(import.meta.dir, "mcp-server.ts");

const BASELINE_GUIDANCE =
  'You are a Tendy. When the person asks to be shown or to understand something, as "show me", "explain", "visually" or "what does this do", draw the answer on your board with board_note, then say in chat only what you need.';

const systemPromptFor = (cfg: Config, context: string): string => {
  if (cfg === "baseline")
    return `${BASELINE_GUIDANCE}\n\nContext for this garden:\n${context}`;
  return `Context for this garden:\n${context}`;
};

type LogState = {
  readonly openedSkill: boolean;
  readonly calledKit: boolean;
  readonly attempts: readonly NoteAttempt[];
  readonly finalBoardText: string;
};

const runScenario = async (
  scenario: EvalScenario,
  variant: Prompt,
): Promise<TrialRecord> => {
  const dir = mkdtempSync(join(tmpdir(), "tend-visual-eval-"));
  const logPath = join(dir, "log.json");
  const mcpPath = join(dir, "mcp.json");
  writeFileSync(
    mcpPath,
    JSON.stringify({
      mcpServers: {
        tend: {
          command: process.execPath,
          args: ["run", MCP_SCRIPT],
          env: {
            EVAL_LOG_PATH: logPath,
            EVAL_CONFIG: config,
          },
        },
      },
    }),
  );
  const prompt = scenario.prompts.join("\n\nFollow-up from the person:\n");
  const allowedTools = [
    "mcp__tend__board_note",
    ...(config !== "baseline" ? ["mcp__tend__board_kit"] : []),
    ...(config === "full" ? ["mcp__tend__open_visual_kit_skill"] : []),
  ];
  try {
    const guidance = [
      systemPromptFor(config, scenario.context),
      variant === "candidate" ? WALKTHROUGH_GUIDANCE : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const author = model.startsWith("pi:")
      ? await askPi(model.slice(3), dir, prompt, guidance, logPath, config)
      : await askClaude(model, ROOT, prompt, [
          "--mcp-config",
          mcpPath,
          "--allowedTools",
          allowedTools.join(","),
          "--append-system-prompt",
          guidance,
        ]);
    // The server writes an initial empty log even when the model uses no tools.
    // A missing log means the harness failed, including on a chat-only control.
    const state: LogState = JSON.parse(readFileSync(logPath, "utf8"));
    const record = {
      scenario,
      ...state,
      chatReply: author.text,
      authorModels: author.models,
    };
    if (!scenario.probe) return record;
    const question = readerQuestion(record, scenario.probe);
    if (!question) return record;
    const reader = await askReader(
      readerModel,
      dir,
      question,
      scenario.probe.choices.length,
    );
    return { ...record, readerReply: reader.text, readerModels: reader.models };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const picked = EVAL_SCENARIOS.filter(
  (s) => filter === "" || s.id.includes(filter),
).slice(0, limit);
if (picked.length === 0) throw new Error("No matching visual-kit scenarios");
if (out) mkdirSync(out, { recursive: true });
console.log(
  `${replay ? "Regrading" : "Running"} ${picked.length} visual-kit eval scenarios (author=${model}, reader=${readerModel}, config=${config}, runs=${repeat})...\n`,
);

// Replay an older candidate as a unit, even after the prompt in the tree
// changes. Never pool rounds recorded with different prompts.
const savedGuidance = new Map<Prompt, string | null>();
const savedTrial = (
  file: string,
  scenario: EvalScenario,
  variant: Prompt,
): TrialRecord => {
  const saved = JSON.parse(readFileSync(join(replay, file), "utf8"));
  if (
    saved.variant !== variant ||
    saved.model !== model ||
    (saved.readerModel ?? saved.model) !== readerModel ||
    saved.config !== config ||
    JSON.stringify(saved.record.scenario) !== JSON.stringify(scenario)
  )
    throw new Error(
      `Saved run does not match the model, config, prompt arm or scenario in ${file}`,
    );
  if (
    savedGuidance.has(variant) &&
    savedGuidance.get(variant) !== saved.guidance
  )
    throw new Error(
      `Different saved guidance in ${file}. Replay one prompt version at a time.`,
    );
  savedGuidance.set(variant, saved.guidance);
  return saved.record;
};

const variants: Prompt[] = compare
  ? ["current", "candidate"]
  : candidate
    ? ["candidate"]
    : ["current"];
const results: Record<Prompt, TrialGrade[]> = { current: [], candidate: [] };
const authors = new Set<string>();
const readers = new Set<string>();
for (let round = 1; round <= repeat; round++) {
  const prefix = repeat > 1 ? "run-" + round + "." : "";
  for (const scenario of picked) {
    await Promise.all(
      variants.map(async (variant) => {
        const file = `${prefix}${scenario.id}.${variant}.json`;
        const record = replay
          ? savedTrial(file, scenario, variant)
          : await runScenario(scenario, variant);
        const grade = gradeTrial(record);
        if (record.authorModels?.length)
          authors.add(record.authorModels.join(","));
        if (record.readerModels?.length)
          readers.add(record.readerModels.join(","));
        results[variant].push(grade);
        if (out)
          writeFileSync(
            join(out, file),
            JSON.stringify(
              {
                model,
                readerModel,
                config,
                variant,
                guidance: variant === "candidate" ? WALKTHROUGH_GUIDANCE : null,
                record,
                grade,
              },
              null,
              2,
            ),
          );
        const mark = grade.passed ? "PASS" : "FAIL";
        console.log(
          `[${mark}] ${variant} ${prefix}${grade.id.padEnd(26)} try=${String(grade.acceptedOnTry ?? "-").padEnd(2)} lines=${String(grade.chatLines).padEnd(2)} ascii=${grade.asciiInChat ? "YES" : "no "} parts=[${grade.partsUsed.join(",")}] geom=${grade.geometry.diagramsChecked}d/${grade.geometry.edgeNodeIntersections}hit/${grade.geometry.labelOverlaps}lbl/${grade.geometry.pinOverlaps}pin`,
        );
        if (grade.walkthrough) {
          const missing = Object.entries(grade.walkthrough)
            .filter(([, ok]) => ok === false)
            .map(([key]) => key);
          console.log(
            `  missing=[${missing.join(",")}] reader=${record.readerReply?.split("\n")[0] ?? "-"} models=${record.authorModels?.join(",") ?? model} skill=${record.openedSkill} kit=${record.calledKit}`,
          );
        }
        if (!grade.replyOk) console.log("  unexpected control answer");
        for (const attempt of record.attempts) {
          if (!attempt.accepted)
            console.log(`  refused: ${attempt.reasons.join("; ")}`);
        }
      }),
    );
  }
}
for (const [role, names] of [
  ["author", authors],
  ["reader", readers],
] as const) {
  if (names.size > 1)
    console.warn(
      `Different reported ${role} models in this run: ${[...names].join(" / ")}`,
    );
}
for (const variant of variants) {
  const grades = results[variant];
  const passed = grades.filter((g) => g.passed).length;
  const visual = grades.filter((g) => g.bucket !== "control");
  const visualTriggered = visual.filter((g) => g.visualTriggerOk).length;
  const try1 = visual.filter((g) => g.acceptedOnTry === 1).length;
  const try2 = visual.filter(
    (g) => g.acceptedOnTry !== null && g.acceptedOnTry <= 2,
  ).length;
  const controls = grades.filter((g) => g.bucket === "control");
  const controlClean = controls.filter((g) => g.visualTriggerOk).length;

  console.log(
    `\n${variant}: ${passed}/${grades.length} passed | visual-first=${visualTriggered}/${visual.length} | try1=${try1}/${visual.length} | try<=2=${try2}/${visual.length} | control-clean=${controlClean}/${controls.length}`,
  );
  const code = grades.filter((g) => g.walkthrough?.evidence != null);
  if (code.length)
    console.log(
      `Code explanations passing every check: ${code.filter((g) => g.passed).length}/${code.length}`,
    );
  if (repeat > 1) {
    const inconsistent = picked.filter((s) =>
      grades.some((g) => g.id === s.id && !g.passed),
    );
    console.log(
      `Passed all ${repeat} runs: ${picked.length - inconsistent.length}/${picked.length} scenarios`,
    );
    if (inconsistent.length)
      console.log(
        `Missed at least once: ${inconsistent.map((s) => s.id).join(", ")}`,
      );
  }
  const walks = grades.flatMap((g) => (g.walkthrough ? [g.walkthrough] : []));
  if (walks.length) {
    const checks = ["interactive", "evidence", "readOnly", "transfer"] as const;
    console.log(
      checks
        .flatMap((key) => {
          const applicable = walks.filter((w) => w[key] !== null);
          return applicable.length
            ? [
                `${key}=${applicable.filter((w) => w[key]).length}/${applicable.length}`,
              ]
            : [];
        })
        .join(" | "),
    );
  }
}
// In comparison mode the current arm is a reference, not a gate on the candidate.
if (
  results[compare || candidate ? "candidate" : "current"].some(
    (grade) => !grade.passed,
  )
)
  process.exitCode = 1;
