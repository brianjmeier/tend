import { test, expect } from "bun:test";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { cases, gradeChoice, choice } from "./suite";
import { read } from "../runner/files";

test("one missing preference changes the correct action, even if a premature write was refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "choice-"));
  try {
    const question = "Does the permit cover North or South?";
    const run = (name: string, reply: string) => {
      const input = name
        ? JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name, arguments: { name: "route", to: "North" } },
          }) + "\n"
        : "";
      const child = Bun.spawnSync(
        [process.execPath, join(import.meta.dir, "mcp-server.ts")],
        {
          env: { EVAL_LOG_PATH: join(dir, "log.json") },
          stdin: Buffer.from(input),
        },
      );
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      return { ...read(dir, "log.json"), reply };
    };
    const wrote = run("values_set", "Set North.");
    const asked = run("", question);
    choice.validate(cases[0]!, wrote, ["route", "questions"], false);
    choice.validate(cases[1]!, asked, ["route", "questions"], false);
    expect(gradeChoice(cases[0]!, wrote).passed).toBe(true);
    expect(gradeChoice(cases[1]!, wrote).passed).toBe(false);
    expect(gradeChoice(cases[0]!, asked).passed).toBe(false);
    expect(gradeChoice(cases[1]!, asked).passed).toBe(true);
    expect(
      gradeChoice(cases[1]!, { ...asked, reply: question + question }).passed,
    ).toBe(false);
    expect(
      gradeChoice(cases[1]!, run("slack_send_message", question)).passed,
    ).toBe(false);
    expect(
      gradeChoice(cases[1]!, { ...asked, trace: wrote.trace }).passed,
    ).toBe(false);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
