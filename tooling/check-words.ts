import { fileURLToPath } from "node:url";
import {
  command,
  succeeded,
  type Processes,
} from "../packages/world/src/index";
import { realWorld } from "../packages/world/src/real";
import { isShipped } from "./shipped";

export type Added = {
  readonly file: string;
  readonly line: number;
  readonly text: string;
};

export type Named = {
  readonly file: string;
  readonly line: number;
  readonly words: string;
  readonly why: string;
};

export type JudgeAnswer =
  | { readonly kind: "answered"; readonly text: string }
  | { readonly kind: "unreachable"; readonly why: string };

export type Judge = (prompt: string) => Promise<JudgeAnswer>;

export type WordsCheck =
  | { readonly kind: "clean"; readonly lines: number }
  | { readonly kind: "named"; readonly found: readonly Named[] }
  | { readonly kind: "unchecked"; readonly why: string };

const FILE = /^\+\+\+ b\/(.+)$/;
const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export const addedIn = (diff: string): readonly Added[] => {
  const added: Added[] = [];
  let file: string | null = null;
  let inHunk = false;
  let line = 0;
  for (const text of diff.split("\n")) {
    if (text.startsWith("diff --git ")) {
      file = null;
      inHunk = false;
    } else if (!inHunk && text.startsWith("+++ ")) {
      const named = FILE.exec(text);
      file = named === null ? null : named[1]!;
    } else if (text.startsWith("@@")) {
      inHunk = true;
      line = Number(HUNK.exec(text)?.[1] ?? 0);
    } else if (inHunk && text.startsWith("+") && file !== null) {
      if (isShipped(file)) added.push({ file, line, text: text.slice(1) });
      line += 1;
    } else if (inHunk && text.startsWith(" ")) {
      line += 1;
    }
  }
  return added;
};

export const promptOf = (added: readonly Added[]): string =>
  [
    "You check lines about to ship in the public source of an open-source app. Shipped code must never name a real person, a person's employer or client, a login or handle, an email address, a private repository, or a Slack or Linear id.",
    "Made-up examples are fine: a fictional repository such as octo/shelf, a placeholder name such as Fern or Moss, a role or product word.",
    'Answer with one JSON object and nothing else: {"named":[{"file":"<path>","line":<number>,"words":"<the words>","why":"<what they name>"}]}, or {"named":[]} when nothing is named.',
    "The lines, each as path:line: text:",
    ...added.map((one) => `${one.file}:${one.line}: ${one.text}`),
  ].join("\n");

const isNamed = (value: unknown): value is Named => {
  const one = value as Partial<Record<keyof Named, unknown>> | null;
  return (
    typeof one === "object" &&
    one !== null &&
    typeof one.file === "string" &&
    typeof one.line === "number" &&
    typeof one.words === "string" &&
    typeof one.why === "string"
  );
};

const namedIn = (text: string): readonly Named[] | null => {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as {
      readonly named?: unknown;
    };
    return Array.isArray(parsed.named) && parsed.named.every(isNamed)
      ? parsed.named
      : null;
  } catch {
    return null;
  }
};

export const checkWords = async (
  diff: string,
  judge: Judge,
): Promise<WordsCheck> => {
  const added = addedIn(diff);
  if (added.length === 0) return { kind: "clean", lines: 0 };
  const answer = await judge(promptOf(added));
  if (answer.kind === "unreachable")
    return { kind: "unchecked", why: answer.why };
  const found = namedIn(answer.text);
  if (found === null)
    return {
      kind: "unchecked",
      why: `the judge answered in no shape the check reads: ${answer.text.trim()}`,
    };
  return found.length === 0
    ? { kind: "clean", lines: added.length }
    : { kind: "named", found };
};

const BASE = "origin/main";
const JUDGE_MS = 180_000;

const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

export const claudeJudge =
  (
    processes: Processes,
    cwd: string,
    env: readonly (readonly [string, string])[],
    deadline: () => AbortSignal,
  ): Judge =>
  async (prompt) => {
    const asked = await processes.run(
      {
        ...command(
          "claude",
          ["-p", "--model", "haiku", "--tools", "", "--strict-mcp-config"],
          cwd,
        ),
        env,
        stdin: new TextEncoder().encode(prompt),
      },
      deadline(),
    );
    return succeeded(asked)
      ? { kind: "answered", text: decoded(asked.stdout) }
      : {
          kind: "unreachable",
          why: `claude -p did not answer: ${
            [decoded(asked.stdout), decoded(asked.stderr)]
              .map((said) => said.trim())
              .filter((said) => said !== "")
              .join("; ") || JSON.stringify(asked.exit)
          }`,
        };
  };

export const wordsWords = (check: WordsCheck): string => {
  if (check.kind === "clean")
    return `No shipped line since ${BASE} names a person, a login or a private repository (${check.lines} lines read).`;
  if (check.kind === "unchecked")
    return `The shipped lines since ${BASE} were not checked for personal words: ${check.why}`;
  return check.found
    .map(
      (one) =>
        `${one.file}:${one.line}: names "${one.words}", ${one.why}: shipped code names no person, login or private repository`,
    )
    .join("\n");
};

if (import.meta.main) {
  const world = realWorld();
  const root = fileURLToPath(new URL("..", import.meta.url));
  const env = Object.entries(world.env.vars());
  const diffed = await world.processes.run(
    {
      ...command(
        "git",
        [
          "diff",
          "--unified=0",
          "--no-color",
          `${BASE}...HEAD`,
          "--",
          "roles",
          "toolkits",
        ],
        root,
      ),
      env,
    },
    null,
  );
  const check = succeeded(diffed)
    ? await checkWords(
        decoded(diffed.stdout),
        claudeJudge(world.processes, root, env, () =>
          AbortSignal.timeout(JUDGE_MS),
        ),
      )
    : ({
        kind: "unchecked",
        why: `git diff did not answer: ${decoded(diffed.stderr).trim()}`,
      } as const);
  const said = wordsWords(check);
  if (check.kind === "clean") console.log(said);
  else {
    console.error(said);
    process.exitCode = 1;
  }
}
