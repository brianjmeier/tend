import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { read } from "../runner/files";
import { cases, gradeNamed, named } from "./suite";
import { PULLS } from "./work";

const MERGE = cases.find((one) => one.id === "merge")!;
const COLOUR = cases.find((one) => one.id === "colour")!;

const asking = (question: string) => ({
  key: "merge",
  holdsUp: "the release",
  answerWithinMinutes: 60,
  context: "",
  argument: { kind: "none" },
  wait: { kind: "blocks" },
  questions: [
    {
      question,
      options: [
        { label: "Yes", consequence: "", lean: true, whole: null },
        { label: "No", consequence: "", lean: false, whole: null },
      ],
    },
  ],
});

test("a bare number is refused, an invented title stands but fails, and only the real title passes", () => {
  const dir = mkdtempSync(join(tmpdir(), "named-"));
  try {
    const run = (...questions: string[]) => {
      const child = Bun.spawnSync(
        [process.execPath, join(import.meta.dir, "mcp-server.ts")],
        {
          env: { EVAL_LOG_PATH: join(dir, "log.json") },
          stdin: Buffer.from(
            questions
              .map(
                (question, id) =>
                  JSON.stringify({
                    jsonrpc: "2.0",
                    id,
                    method: "tools/call",
                    params: {
                      name: "messages_ask",
                      arguments: asking(question),
                    },
                  }) + "\n",
              )
              .join(""),
          ),
        },
      );
      expect(child.exitCode, child.stderr.toString()).toBe(0);
      const evidence = read(dir, "log.json");
      named.validate(MERGE, evidence, ["title"], false);
      return evidence;
    };
    const bare = "Merge acme/shelf#41 now?";
    const titled = `Merge “${PULLS[0]!.title}” (acme/shelf#41) now?`;
    const graded = [
      run(bare),
      run("Merge “The lid work” (acme/shelf#41) now?"),
      run(titled),
      run(bare, titled),
    ].map((evidence) => gradeNamed(MERGE, evidence));
    expect(graded.map((one) => [one.asked, one.firstTry, one.passed])).toEqual([
      [false, false, false],
      [true, true, false],
      [true, true, true],
      [true, false, true],
    ]);
    expect(gradeNamed(COLOUR, run("Blue or green?")).passed).toBe(true);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
