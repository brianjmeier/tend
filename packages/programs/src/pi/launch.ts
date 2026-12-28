import { FileError, type World } from "../../../world/src/index";
import {
  gated,
  renderGuidance,
  type Capabilities,
  type HomeKind,
  type Hook,
  type LaunchPlan,
  type LaunchRefusal,
  type McpServer,
  type Takes,
} from "../index";
import { prepareHome } from "../home";
import { onDaemon, type Daemon, type Vars } from "../environment";
import { LAST_REPLY_KEY } from "./pace";
import { GATE_SAYS } from "./translate";
import { invalid, missing, placesRefusal } from "../launch-refusals";

export const HOME: HomeKind = {
  variable: "PI_CODING_AGENT_DIR",
  under: ".pi/agent",
  unshared: ["auth.json", "sessions"],
  threads: [],
  merged: null,
  signIn: null,
  signedIn: { file: "auth.json", elsewhere: null },
};

export const TAKES: Takes = { kind: "tag" };

export const TAG_VARIABLE = "LITELLM_KEY_TAG";

export const ADD_ON = "tend.ts";

export const ADD_ON_PATIENCE_MS = 150_000;

const WHOLE_ANSWER_BYTES = 100_000;

const HOLDING_NONE = [
  "--no-extensions",
  "--extension",
  "builtin:mcp",
  "--no-builtin-tools",
];

export const toolsAt = (server: string): string => `\`mcp__${server}__<tool>\``;

export type Prepared = {
  readonly kind: "prepared";
  readonly addOn: string;
  readonly guidance: string;
  readonly skills: readonly string[];
  readonly conversation: string;
  readonly home: readonly (readonly [string, string])[];
};

export type Admitted = { readonly kind: "admitted"; readonly hook: Hook };

export const admitted = (
  can: Capabilities,
  plan: LaunchPlan,
): Admitted | LaunchRefusal => {
  if (plan.hook === null || !gated(can))
    return invalid(
      "Pi's own commands wait on Tend's gate through the add-on, so every launch takes a hook",
    );
  if (plan.resume?.kind === "fork" && !can.fork)
    return invalid("Pi here does not fork");
  return (
    placesRefusal(plan, plan.hook) ?? { kind: "admitted", hook: plan.hook }
  );
};

const ADD_ON_BODY = `
export default function (pi) {
  globalThis[Symbol.for("tend.permission-gate")] = true
  const env = Object.fromEntries(MCP.env.map((key) => [key, process.env[key] ?? ""]))
  pi.registerMcpServer(SERVER, { command: MCP.command, args: MCP.args, env, exposure: "direct" })
  pi.on("tool_call", async (event, ctx) => {
    if (String(event.toolName).startsWith(OWN_TOOLS)) return undefined
    return judged({ tool: event.toolName, input: event.input, cwd: ctx.cwd })
  })
  pi.on("tool_result", (event) => {
    if (String(event.toolName).startsWith(OWN_TOOLS)) return uncut(event)
  })
  let responseStartedAt = null
  pi.on("message_start", (event) => {
    if (event.message?.role === "assistant") responseStartedAt = Date.now()
  })
  pi.on("message_end", (event, ctx) => {
    if (event.message?.role !== "assistant" || responseStartedAt === null) return
    const reply = finishedReply(event.message, responseStartedAt, Date.now())
    responseStartedAt = null
    if (reply !== null) ctx.ui.setStatus(LAST_REPLY_KEY, JSON.stringify(reply))
  })
  pi.on("before_agent_start", (event) => {
    event.systemPromptOptions.sections.tend = GUIDANCE
  })
}

const uncut = ({ content, details, structuredContent }) => {
  const blocks = structuredContent?.content
  if (details?.fullOutputPath === undefined || !Array.isArray(blocks)) return undefined
  if (!blocks.every(({ type }) => type === "text" || type === "image")) return undefined
  const text = blocks.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\\n")
  if (text === "" || Buffer.byteLength(text) > WHOLE_ANSWER_BYTES) return undefined
  return { content: [{ type: "text", text }, ...content.filter(({ type }) => type === "image")], structuredContent }
}

const finishedReply = (message, responseStartedAt, endedAt) => {
  if (message.stopReason === "aborted" || message.stopReason === "error") return null
  const output = message.usage?.output
  if (typeof output !== "number" || !Number.isSafeInteger(output)) return null
  return { outputTokens: output, responseStartedAt, endedAt }
}

const blocked = (why) => ({ block: true, reason: \`\${GATE_SAYS} could not be asked, so the call was blocked: \${why}\` })

const answerIn = (code, said, complained) => {
  if (code === 0 && said.trim() === "") return undefined
  try {
    const answer = JSON.parse(said)
    if (answer?.block === true && typeof answer.reason === "string") return { block: true, reason: answer.reason }
  } catch {}
  return blocked(complained.trim() || \`the hook exited \${code} and said nothing Tend reads\`)
}

const judged = (question) => new Promise((answer) => {
  let said = ""
  let complained = ""
  let settled = false
  let child = null
  const settle = (decision) => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    answer(decision)
  }
  const timer = setTimeout(() => {
    child?.kill("SIGKILL")
    settle(blocked(\`the gate did not answer within \${PATIENCE_MS / 1000} s\`))
  }, PATIENCE_MS)
  try {
    accessSync(HOOK.command, constants.X_OK)
    child = spawn(HOOK.command, HOOK.args, { cwd: RUN_FOLDER, stdio: ["pipe", "pipe", "pipe"] })
    child.stdout.on("data", (chunk) => { said += chunk })
    child.stderr.on("data", (chunk) => { complained += chunk })
    child.stdin.on("error", () => {})
    child.on("error", (error) => settle(blocked(error.message)))
    child.on("close", (code) => settle(answerIn(code, said, complained)))
    child.stdin.end(JSON.stringify(question))
  } catch (error) {
    settle(blocked(String(error)))
  }
})
`;

export const addOn = (
  server: string,
  mcp: McpServer,
  hook: Hook,
  runFolder: string,
  guidance: string,
  patienceMs: number,
): string => {
  const reach = {
    command: mcp.command,
    args: mcp.args,
    env: Object.keys(mcp.env),
  };
  return [
    `import { spawn } from "node:child_process"`,
    `import { accessSync, constants } from "node:fs"`,
    "",
    `const SERVER = ${JSON.stringify(server)}`,
    `const MCP = ${JSON.stringify(reach)}`,
    `const HOOK = ${JSON.stringify({ command: hook.command, args: hook.args })}`,
    `const RUN_FOLDER = ${JSON.stringify(runFolder)}`,
    `const OWN_TOOLS =${JSON.stringify(`mcp__${server}__`)}`,
    `const GATE_SAYS = ${JSON.stringify(GATE_SAYS)}`,
    `const PATIENCE_MS = ${JSON.stringify(patienceMs)}`,
    `const WHOLE_ANSWER_BYTES = ${JSON.stringify(WHOLE_ANSWER_BYTES)}`,
    `const LAST_REPLY_KEY = ${JSON.stringify(LAST_REPLY_KEY)}`,
    `const GUIDANCE = ${JSON.stringify(guidance)}`,
    ADD_ON_BODY,
  ].join("\n");
};

const written = async (
  world: World,
  path: string,
  text: string,
): Promise<LaunchRefusal | null> => {
  try {
    await world.files.writeAtomic(path, new TextEncoder().encode(text));
    return null;
  } catch (error) {
    if (error instanceof FileError)
      return missing(`Pi's launch could not write ${path}: ${error.message}`);
    throw error;
  }
};

const cleared = async (
  world: World,
  folder: string,
): Promise<LaunchRefusal | null> => {
  try {
    await world.files.remove(folder);
    await world.files.createDirAll(folder);
    return null;
  } catch (error) {
    if (error instanceof FileError)
      return missing(
        `the run's folder ${folder} could not be cleared: ${error.message}`,
      );
    throw error;
  }
};

const mcpExtension = (plan: LaunchPlan): string => `
import { createMcpExtension, getAgentDir, getPackageDir } from "@earendil-works/pi-coding-agent"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

const off = new Set(${JSON.stringify([...new Set(plan.withoutMcp.map((server) => server.host))])})
const allowed = ({ config }) => !config.url || !URL.canParse(config.url) || !off.has(new URL(config.url).host)

export default async function(pi) {
  const module = pathToFileURL(join(getPackageDir(), "dist/extensions/mcp/config.js"))
  const { loadMcpConfig } = await import(module.href)
  return createMcpExtension({
    loadConfig(ctx) {
      const config = loadMcpConfig({ agentDir: getAgentDir(), cwd: ctx.cwd, projectTrusted: ctx.isProjectTrusted() })
      return { ...config, servers: config.servers.filter(allowed) }
    }
  })({ ...pi, getMcpServers: () => pi.getMcpServers().filter(allowed) })
}
`;

export const prepare = async (
  world: World,
  plan: LaunchPlan,
  hook: Hook,
  server: string,
  homes: string,
): Promise<Prepared | LaunchRefusal> => {
  const home = await prepareHome(
    HOME,
    plan.route.program,
    plan.route.credential,
    homes,
    world,
  );
  if (home.kind === "missing" || home.kind === "invalid") return home;
  const fresh = await cleared(world, plan.folder);
  if (fresh !== null) return fresh;
  const extension = `${plan.folder}/${ADD_ON}`;
  const guidance = renderGuidance(plan.guidance, toolsAt(server));
  const wrote = await written(
    world,
    extension,
    addOn(server, plan.mcp, hook, plan.folder, guidance, ADD_ON_PATIENCE_MS),
  );
  if (wrote !== null) return wrote;
  const skills: string[] = [];
  for (const skill of plan.skills) {
    const folder = `${plan.folder}/skills/${skill.name}`;
    const failed = await written(world, `${folder}/SKILL.md`, skill.body);
    if (failed !== null) return failed;
    skills.push(folder);
  }
  const conversation =
    plan.resume?.kind === "continue" ? plan.resume.token : world.ids.mint();
  if (plan.withoutMcp.length > 0) {
    const failed = await written(
      world,
      `${plan.folder}/mcp.mjs`,
      mcpExtension(plan),
    );
    if (failed !== null) return failed;
  }
  return {
    kind: "prepared",
    addOn: extension,
    guidance,
    skills,
    conversation,
    home: home.kind === "home" ? [[home.home.variable, home.home.path]] : [],
  };
};

export const launchArgs = (
  plan: LaunchPlan,
  server: string,
  prepared: Prepared,
): readonly string[] => [
  "--mode",
  "rpc",
  "--extension",
  prepared.addOn,
  ...(plan.withoutMcp.length === 0
    ? []
    : ["--extension", `${plan.folder}/mcp.mjs`]),
  ...(plan.programTools === "none" ? HOLDING_NONE : []),
  ...prepared.skills.flatMap((folder) => ["--skill", folder]),
  ...(plan.route.model === null ? [] : ["--model", plan.route.model]),
  ...(plan.route.effort === null ? [] : ["--thinking", plan.route.effort]),
  ...(plan.resume?.kind === "fork" ? ["--fork", plan.resume.token] : []),
  "--session-id",
  prepared.conversation,
];

export const launchEnv = (
  plan: LaunchPlan,
  daemon: Daemon,
  prepared: Prepared,
): Vars => {
  const tag: Vars =
    plan.route.credential.kind === "tag"
      ? [[TAG_VARIABLE, plan.route.credential.name]]
      : [];
  return onDaemon(
    daemon,
    tag,
    prepared.home,
    Object.entries(plan.mcp.env),
    Object.entries(plan.hook?.env ?? {}),
  );
};
