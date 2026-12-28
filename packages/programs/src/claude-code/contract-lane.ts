import { ModelId } from "../../../protocol/src/index";
import { NO_SIGNS } from "../spent";
import type { Env, World } from "../../../world/src/index";
import { realWorld } from "../../../world/src/real";
import { programClauses, type ProgramSubject } from "../contract";
import { type LaunchPlan, type McpServer } from "../index";
import { CLAUDE_CODE, claudeCode } from "./index";

const STEERING = [
  "a message steered into a running turn is read once in that run, which ends once, and the next prompt is taken",
  "a stop while its run waits on the person ends that run at once, and nothing steered into the run runs, then or after",
  "a stop that meets a steer still being handed over ends the run once, and the steer runs neither in it nor after it",
  "a delivery mode mid-turn is taken exactly when the port advertises it",
] as const;

const TOKEN = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

const NO_TOOLS_SERVER = `
let buffer = "";
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let at = buffer.indexOf("\\n"); at >= 0; at = buffer.indexOf("\\n")) {
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    const asked = line ? JSON.parse(line) : {};
    if (asked.id === undefined) return;
    if (asked.method === "initialize") send({ jsonrpc: "2.0", id: asked.id, result: { protocolVersion: asked.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stand-in", version: "0" } } });
    else if (asked.method === "tools/list") send({ jsonrpc: "2.0", id: asked.id, result: { tools: [] } });
    else send({ jsonrpc: "2.0", id: asked.id, result: {} });
  }
});
`;

const ALLOWS = "cat >/dev/null; exit 0";

const ASKING =
  "When a message tells you to ask the person, ask it with your AskUserQuestion tool, offering Yes and No, and wait for the answer. When a message tells you to say a word, say it.";

const helper = (command: string, args: readonly string[]): McpServer => ({
  command,
  args,
  env: { TEND_TENDY_TOKEN: TOKEN },
});

const withoutKeys = (real: Env): Env => ({
  vars: () =>
    Object.fromEntries(
      Object.entries(real.vars()).filter(
        ([name]) => name !== "ANTHROPIC_API_KEY",
      ),
    ),
  var: (name) => (name === "ANTHROPIC_API_KEY" ? null : real.var(name)),
});

const lane = async (executable: string): Promise<number> => {
  const real = realWorld();
  const world = { ...real, env: withoutKeys(real.env) };
  const made = `/tmp/tend-steer-lane-${real.ids.mint()}`;
  await real.files.createDirAll(`${made}/work`);
  await real.files.createDirAll(`${made}/run`);
  const root = await real.files.canonicalize(made);
  const program = claudeCode(world, {
    name: CLAUDE_CODE,
    executable,
    homes: `${root}/homes`,
    spent: NO_SIGNS,
  });
  const route = {
    program: CLAUDE_CODE,
    credential: { kind: "own" } as const,
    model: ModelId.spelled("haiku"),
    effort: null,
  };
  const plan: LaunchPlan = {
    cwd: `${root}/work`,
    folder: `${root}/run`,
    guidance: { items: [ASKING] },
    skills: [],
    route,
    mcp: helper(process.execPath, ["-e", NO_TOOLS_SERVER]),
    hook: helper("/bin/sh", ["-c", ALLOWS, "hook"]),
    resume: null,
    server: "tend_0123456789abcdef",
    withoutMcp: [],
    valuesAt: `${root}/secrets/run-1.env`,
    programTools: "all",
    project: null,
  };
  const subject = {
    program,
    routes: [route, route] as const,
    world,
    base: root,
  };
  try {
    return (await clauses(subject, plan, real)) === 0 ? 0 : 1;
  } finally {
    await real.files.remove(root);
  }
};

const clauses = async (
  subject: ProgramSubject,
  plan: LaunchPlan,
  real: World,
): Promise<number> => {
  let failed = 0;
  for (const name of STEERING) {
    const clause = programClauses[name];
    if (clause === undefined)
      throw new Error(`the contract has no clause named ${name}`);
    const ends: AbortController[] = [];
    const started = real.clock.now();
    try {
      await clause({ subject, plan, ends });
      process.stdout.write(
        `pass (${Math.round((real.clock.now() - started) / 1000)} s): ${name}\n`,
      );
    } catch (error) {
      failed += 1;
      process.stdout.write(
        `FAIL: ${name}\n  ${error instanceof Error ? error.message : String(error)}\n`,
      );
    } finally {
      for (const end of ends) end.abort();
    }
  }
  return failed;
};

const [executable] = process.argv.slice(2);
if (executable === undefined || !executable.startsWith("/")) {
  process.stderr.write(
    "usage: bun contract-lane.ts </absolute/path/to/claude>\n",
  );
  process.exit(2);
}
process.exit(await lane(executable));
