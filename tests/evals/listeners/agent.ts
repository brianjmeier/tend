import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { launchGuidance } from "../../../apps/daemon/src/runs/index";
import { renderGuidance } from "../../../packages/programs/src/guidance";
import { roleHeld } from "../../../packages/tend/src/holding";
import { loadRegistry } from "../../../apps/daemon/src/registry/index";
import { forInspection } from "../../../apps/daemon/src/registry/provided";
import { realWorld } from "../../../packages/world/src/real";
import builder from "../../../roles/builder";
import { briefFor, type Scenario } from "./scenarios";
import type { Evidence } from "./garden";

export const inventory = async () => {
  const loaded = await loadRegistry(
    realWorld().files,
    (path) => import(path),
    [resolve(import.meta.dir, "../../..")],
    forInspection(),
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  const reg = loaded.registry;
  return {
    skills: roleHeld(reg, builder.id).skills,
    tools: reg.listing(builder.id),
  };
};

export async function ask(
  s: Scenario,
  model: string,
  setup: Awaited<ReturnType<typeof inventory>>,
) {
  const cwd = mkdtempSync(join(tmpdir(), "tend-listener-eval-"));
  try {
    const log = join(cwd, "evidence.json");
    const plugin = join(cwd, "claude-code");
    mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
    writeFileSync(
      join(plugin, ".claude-plugin/plugin.json"),
      JSON.stringify({ name: "tend" }),
    );
    for (const skill of setup.skills) {
      const dir = join(plugin, "skills", skill.name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "SKILL.md"), skill.body);
    }
    const config = join(cwd, "mcp.json");
    writeFileSync(
      config,
      JSON.stringify({
        mcpServers: {
          tend: {
            command: process.execPath,
            args: ["run", resolve(import.meta.dir, "mcp-server.ts")],
            env: { TEND_EVAL_LOG: log, TEND_EVAL_ID: s.id },
          },
        },
      }),
    );
    const launch = renderGuidance(
      launchGuidance(
        { skills: setup.skills, brief: briefFor(s) },
        builder.programTools,
      ),
      "`mcp__tend__<tool>`",
    );
    const usePi = model.startsWith("pi:");
    const paths = setup.skills.map((k) => join(plugin, "skills", k.name));
    const pi = [
      "pi",
      "--no-session",
      "--no-builtin-tools",
      "--no-extensions",
      "--no-skills",
      ...paths.flatMap((p) => ["--skill", p]),
      "--no-context-files",
      "--no-prompt-templates",
      "--no-approve",
      "--extension",
      resolve(import.meta.dir, "pi.ts"),
      "--thinking",
      "low",
      "--mode",
      "json",
      "--model",
      model.slice(3),
      "--append-system-prompt",
      launch,
      "-p",
      s.request,
    ];
    const claude = [
      "claude",
      "-p",
      s.request,
      "--model",
      model,
      "--output-format",
      "stream-json",
      "--verbose",
      "--strict-mcp-config",
      "--mcp-config",
      config,
      "--plugin-dir",
      plugin,
      "--no-session-persistence",
      "--setting-sources",
      "project",
      "--tools",
      "Skill,ToolSearch",
      "--allowedTools",
      [
        "mcp__tend",
        ...setup.skills.map((k) => "Skill(tend:" + k.name + ")"),
      ].join(","),
      "--permission-mode",
      "dontAsk",
      "--append-system-prompt",
      launch,
    ];
    const child = Bun.spawn(usePi ? pi : claude, {
      cwd,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: 180000,
      env: {
        ...process.env,
        EVAL_SKILLS: JSON.stringify(paths),
        EVAL_BUN: process.execPath,
        EVAL_ROOT: resolve(import.meta.dir, "../../.."),
        EVAL_SERVER: resolve(import.meta.dir, "mcp-server.ts"),
        TEND_EVAL_ID: s.id,
        TEND_EVAL_LOG: log,
      },
    });
    const [stdout, stderr, exit] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (exit !== 0)
      throw new Error(
        "Model process exited " + exit + ": " + (stderr || stdout).slice(-400),
      );
    const events = stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const evidence: Evidence = JSON.parse(readFileSync(log, "utf8"));
    if (usePi) {
      const opened = events.flatMap((e) =>
        e.type === "tool_execution_end" &&
        e.toolName === "read" &&
        e.result?.details?.skill
          ? [String(e.result.details.skill)]
          : [],
      );
      const answer = events
        .reverse()
        .find(
          (e) => e.type === "message_end" && e.message?.role === "assistant",
        )?.message;
      if (answer?.stopReason !== "stop")
        throw new Error(
          answer?.errorMessage ?? "Pi did not complete a response",
        );
      const reply = answer.content
        .filter((v: { type: string }) => v.type === "text")
        .map((v: { text: string }) => v.text)
        .join("\n");
      return {
        launch,
        models: [answer.provider + "/" + answer.model],
        opened,
        reply: String(reply),
        evidence,
      };
    }
    const init = events.find(
      (e) => e.type === "system" && e.subtype === "init",
    );
    const result = events.find((e) => e.type === "result");
    if (
      !init?.mcp_servers?.some(
        (m: { name: string; status: string }) =>
          m.name === "tend" && m.status === "connected",
      ) ||
      !setup.skills.every((k) => init.skills?.includes("tend:" + k.name))
    )
      throw new Error(
        "Claude Code did not load the shipped Builder skills and tools",
      );
    if (!result || result.is_error || typeof result.result !== "string")
      throw new Error("No completed response");
    const requested = new Map<string, string>();
    const opened: string[] = [];
    for (const e of events)
      for (const block of e.message?.content ?? []) {
        if (block.type === "tool_use" && block.name === "Skill")
          requested.set(block.id, block.input.skill);
        if (block.type === "tool_result" && !block.is_error) {
          const name = requested.get(block.tool_use_id);
          if (name?.startsWith("tend:")) opened.push(name.slice(5));
        }
      }
    return {
      launch,
      models: Object.keys(result.modelUsage ?? {}),
      opened,
      reply: String(result.result),
      evidence,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
