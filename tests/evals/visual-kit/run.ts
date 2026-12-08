import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { tendGuidance } from "../../../packages/programs/src/index"
import { VISUAL_KIT_SKILL } from "../../../toolkits/board/visual-kit"
import { gradeTrial, type NoteAttempt, type TrialGrade } from "./grade"
import { EVAL_SCENARIOS, type EvalScenario } from "./scenarios"

type Config = "full" | "tools-only" | "baseline"

const argOf = (flag: string, fallback: string): string => {
  const index = process.argv.indexOf(flag)
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1]! : fallback
}

const model = argOf("--model", "haiku")
const config = argOf("--config", "full") as Config
const limit = Number(argOf("--limit", String(EVAL_SCENARIOS.length)))
const filter = argOf("--id", "")

const ROOT = resolve(import.meta.dir, "../../..")
const MCP_SCRIPT = resolve(import.meta.dir, "mcp-server.ts")

const BASELINE_GUIDANCE =
  'You are a Tendy. When the person asks to be shown or to understand something, as "show me", "explain", "visually" or "what does this do", draw the answer on your board with board_note, then say in chat only what you need.'

const systemPromptFor = (cfg: Config, context: string): string => {
  if (cfg === "baseline") return `${BASELINE_GUIDANCE}\n\nContext for this garden:\n${context}`
  const guidance = tendGuidance({
    tools: ["board.note", "board.kit"],
    opening: { kind: "none" },
    skills: cfg === "full" ? [{ name: VISUAL_KIT_SKILL.name, description: `${VISUAL_KIT_SKILL.description} (call mcp__tend__open_visual_kit_skill to open it)` }] : [],
  })
  return `${guidance.items.join("\n\n").replaceAll("`board.note`", "`mcp__tend__board_note`").replaceAll("`board.kit`", "`mcp__tend__board_kit`")}\n\nContext for this garden:\n${context}`
}

type LogState = { readonly openedSkill: boolean; readonly calledKit: boolean; readonly attempts: readonly NoteAttempt[]; readonly finalBoardText: string }

const runScenario = async (scenario: EvalScenario): Promise<TrialGrade> => {
  const dir = mkdtempSync(join(tmpdir(), "tend-visual-eval-"))
  const logPath = join(dir, "log.json")
  const mcpPath = join(dir, "mcp.json")
  writeFileSync(
    mcpPath,
    JSON.stringify({
      mcpServers: {
        tend: {
          command: "bun",
          args: ["run", MCP_SCRIPT],
          env: { EVAL_LOG_PATH: logPath, EVAL_CONFIG: config },
        },
      },
    }),
  )
  const prompt = scenario.prompts.join("\n\nFollow-up from the person:\n")
  const allowedTools = [
    "mcp__tend__board_note",
    ...(config !== "baseline" ? ["mcp__tend__board_kit"] : []),
    ...(config === "full" ? ["mcp__tend__open_visual_kit_skill"] : []),
  ]
  try {
    const proc = Bun.spawn(
      [
        "claude",
        "-p",
        prompt,
        "--model",
        model,
        "--output-format",
        "json",
        "--mcp-config",
        mcpPath,
        "--strict-mcp-config",
        "--tools",
        "",
        "--allowedTools",
        allowedTools.join(","),
        "--append-system-prompt",
        systemPromptFor(config, scenario.context),
      ],
      { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
    )
    const stdout = await new Response(proc.stdout).text()
    const stderr = await new Response(proc.stderr).text()
    await proc.exited
    let chatReply = stdout.trim()
    try {
      const parsed = JSON.parse(stdout) as { readonly result?: string }
      if (typeof parsed.result === "string") chatReply = parsed.result
    } catch {
      if (chatReply === "" && stderr !== "") chatReply = stderr
    }
    let state: LogState = { openedSkill: false, calledKit: false, attempts: [], finalBoardText: "" }
    try {
      state = JSON.parse(readFileSync(logPath, "utf8")) as LogState
    } catch {
      // no tool calls made
    }
    return gradeTrial({
      scenario,
      openedSkill: state.openedSkill,
      calledKit: state.calledKit,
      attempts: state.attempts,
      finalBoardText: state.finalBoardText,
      chatReply,
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const picked = EVAL_SCENARIOS.filter((s) => filter === "" || s.id.includes(filter)).slice(0, limit)
console.log(`Running ${picked.length} visual-kit eval scenarios (model=${model}, config=${config})...\n`)

const grades: TrialGrade[] = []
for (const scenario of picked) {
  const grade = await runScenario(scenario)
  grades.push(grade)
  const mark = grade.passed ? "PASS" : "FAIL"
  console.log(
    `[${mark}] ${grade.id.padEnd(26)} try=${String(grade.acceptedOnTry ?? "-").padEnd(2)} lines=${String(grade.chatLines).padEnd(2)} ascii=${grade.asciiInChat ? "YES" : "no "} parts=[${grade.partsUsed.join(",")}] geom=${grade.geometry.diagramsChecked}d/${grade.geometry.edgeNodeIntersections}hit/${grade.geometry.labelOverlaps}lbl/${grade.geometry.pinOverlaps}pin`,
  )
}

const passed = grades.filter((g) => g.passed).length
const visual = grades.filter((g) => g.bucket !== "control")
const visualTriggered = visual.filter((g) => g.visualTriggerOk).length
const try1 = visual.filter((g) => g.acceptedOnTry === 1).length
const try2 = visual.filter((g) => g.acceptedOnTry !== null && g.acceptedOnTry <= 2).length
const controls = grades.filter((g) => g.bucket === "control")
const controlClean = controls.filter((g) => g.visualTriggerOk).length

console.log(`\nSummary: ${passed}/${grades.length} passed | visual-first=${visualTriggered}/${visual.length} | try1=${try1}/${visual.length} | try<=2=${try2}/${visual.length} | control-clean=${controlClean}/${controls.length}`)
