import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { movedSource } from "./sdk-moves";

const OLD_LANTERN = `import { defineToolkit, done } from "tend"
import { label } from "../label"

export default defineToolkit({
  id: "lantern", name: label, needs: "Uses the local label.",
  settings: [
    {
      shownOn: "page", job: "machines", id: "lantern.wick", label: "The wick program",
      default: "wick", control: { kind: "text", trims: true }, refuses: () => null,
      critical: { why: "it names the program run to light the lantern" },
    },
  ],
  secrets: [], listens: [], words: {}, publishes: {},
  tools: { read: { says: "Reads the label.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("label", label) } },
  base: false, supervises: null, skills: [], components: {},
  ...{ results: [] }, ended: async () => {},
})
`;

const PORTED_LANTERN = `import { defineToolkit, done } from "tend"
import { label } from "../label"

export default defineToolkit({
  jobs: [],
  id: "lantern", name: label, needs: "Uses the local label.",
  settings: [
    {
      shownOn: "page", job: "machines", id: "lantern.wick", label: "The wick program",
      default: "wick", control: { kind: "text", trims: true }, refuses: () => null,
      critical: { why: "it names the program run to light the lantern", runs: "later" },
    },
  ],
  secrets: [], listens: [], words: {}, publishes: {},
  tools: { read: { says: "Reads the label.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("label", label) } },
  base: false, supervises: null, skills: [], components: {},
  ...{ results: [] }, ended: async () => {},
})
`;

const made: string[] = [];

afterAll(async () => {
  for (const dir of made) await rm(dir, { recursive: true, force: true });
});

const loaded = async (source: string): Promise<unknown> => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "tend-moves-")));
  made.push(dir);
  const sdk = resolve(import.meta.dir, "../../../../packages/tend/src/index");
  await writeFile(join(dir, "label.ts"), 'export const label = "Lantern"\n');
  await writeFile(
    join(dir, "lantern.ts"),
    source
      .replace('"tend"', JSON.stringify(sdk))
      .replace("../label", "./label"),
  );
  return (
    (await import(join(dir, "lantern.ts"))) as { readonly default: unknown }
  ).default;
};

describe("Tend brings a toolkit written before jobs and critical runs up to the SDK itself", () => {
  test('a toolkit without jobs gets jobs: [], and a critical without runs gets runs: "later", each named by line', () => {
    expect(movedSource(OLD_LANTERN)).toEqual({
      text: PORTED_LANTERN,
      moves: [
        { line: 5, added: "jobs: [],", about: "jobs" },
        { line: 11, added: 'runs: "later"', about: "runs" },
      ],
    });
  });

  test("the moved toolkit loads on this SDK, where the one written for the SDK before is refused", async () => {
    await expect(loaded(OLD_LANTERN)).rejects.toThrow(
      'runs: "later" to its critical',
    );
    const lantern = (await loaded(PORTED_LANTERN)) as {
      readonly id: string;
      readonly jobs: readonly unknown[];
      readonly settings: readonly { readonly critical: unknown }[];
    };
    expect([lantern.id, lantern.jobs, lantern.settings[0]!.critical]).toEqual([
      "lantern",
      [],
      { why: "it names the program run to light the lantern", runs: "later" },
    ]);
  });

  test("a folder already brought up to the SDK is left as it is", () => {
    expect(movedSource(PORTED_LANTERN)).toEqual({
      text: PORTED_LANTERN,
      moves: [],
    });
  });

  test("a toolkit on one line gets jobs on that line", () => {
    expect(
      movedSource(
        'export default defineToolkit({ id: "x", ...{ results: [] } })',
      ),
    ).toEqual({
      text: 'export default defineToolkit({ jobs: [], id: "x", ...{ results: [] } })',
      moves: [{ line: 1, added: "jobs: [],", about: "jobs" }],
    });
  });

  test("nothing is added where the keys cannot all be read, or where the words are not code", () => {
    for (const source of [
      'export default defineToolkit({ id: "x", ...shared })',
      'export default defineToolkit({ id: "x", ...{ jobs: [] } })',
      "export default defineToolkit(declaration)",
      '// defineToolkit({ id: "x" })\nconst critical = 1',
      'const words = "defineToolkit({ id: x })"',
      'const words = `${defineToolkit}({ critical: { why: "x" } })`',
      'const later = { critical: { why: "x", runs: "never" } }',
      'const odd = { critical: { why: "x", how: "y" } }',
      'const other = { critical: { [why]: "x" } }',
    ])
      expect(movedSource(source)).toEqual({ text: source, moves: [] });
  });

  test("regular expressions and division are read as code, so a file holding them is still brought up", () => {
    const LINES = [
      "const NAME = /^[a-z][a-z0-9-]*$/;",
      "const oneLine = (said: string): boolean => !/[\\r\\n]/.test(said);",
      'const escaped = (word: string) => word.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&");',
      "const point = /^(-?\\d+)\\s*,\\s*(-?\\d+)$/.exec(input.name.trim());",
      "const words = `${sdk}/${TYPESCRIPT} ${count / 2}`;",
      "const half = (a: number, b: number) => (a + 1) / b / 2;",
      'const back = () => { return /"/.test(x) };',
      "const slash = /[/]/;",
    ];
    for (const line of LINES) {
      const source = `${line}\nexport default defineToolkit({\n  id: "x",\n})\n`;
      expect(movedSource(source)).toEqual({
        text: `${line}\nexport default defineToolkit({\n  jobs: [],\n  id: "x",\n})\n`,
        moves: [{ line: 3, added: "jobs: [],", about: "jobs" }],
      });
    }
  });

  test("a regular expression that runs past its line is not read, so the file is left whole for the port to ask about", () => {
    const source =
      'const broken = (/abc\nexport default defineToolkit({\n  id: "x",\n})\n';
    expect(movedSource(source)).toEqual({ text: source, moves: [] });
  });

  test("every shipped toolkit that holds a slash in code is brought up when written without jobs", async () => {
    const root = resolve(import.meta.dir, "../../../../toolkits");
    for (const name of [
      "reading",
      "tickets",
      "branch",
      "memory",
      "board",
      "tunnels",
      "values",
      "step-back",
      "slack",
      "saving",
    ]) {
      const shipped = await readFile(join(root, name, "index.ts"), "utf8");
      const before = shipped.replace("\n  jobs: [],\n", "\n");
      expect(before).not.toBe(shipped);
      const moved = movedSource(before);
      expect([name, moved.moves.map((one) => one.about)]).toEqual([
        name,
        ["jobs"],
      ]);
      expect(movedSource(moved.text).moves).toEqual([]);
    }
  });

  test("a type that names critical's why is not a setting, and is left as it is", () => {
    for (const source of [
      "type Kept = { critical: { why: string } }",
      "type Kept = { critical: { why?: string } }",
    ])
      expect(movedSource(source)).toEqual({ text: source, moves: [] });
  });

  test("a file with Windows line ends and a byte order mark keeps both", () => {
    const source =
      '\uFEFFexport default defineToolkit({\r\n  id: "x",\r\n  settings: [{ critical: { why: "w" } }],\r\n})\r\n';
    expect(movedSource(source)).toEqual({
      text: '\uFEFFexport default defineToolkit({\r\n  jobs: [],\r\n  id: "x",\r\n  settings: [{ critical: { why: "w", runs: "later" } }],\r\n})\r\n',
      moves: [
        { line: 2, added: "jobs: [],", about: "jobs" },
        { line: 4, added: 'runs: "later"', about: "runs" },
      ],
    });
  });
});
