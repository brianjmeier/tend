import { ProgramName } from "../../../protocol/src/index";
import type { SpentSigns } from "../spent";
import { FileError, thrownWords, type World } from "../../../world/src/index";
import {
  NONE,
  renderGuidance,
  type Capabilities,
  type Launch,
  type LaunchPlan,
  type LaunchRefusal,
  type Program,
} from "../index";
import { FOUR_IMAGES } from "../attachments";
import { ownCall } from "./hook";
import { personalHome, prepareHome, type Home } from "../home";
import {
  helperEnv,
  HOME,
  launchArgs,
  launchEnv,
  modelsEnv,
  pluginFiles,
  refusal,
  toolsAt,
  versionRefusal,
} from "./launch";
import { exchanged, MODELS_CWD } from "../models";
import { heardModels, MODELS_ARGS, modelsAsked } from "./models";
import { unapprovedServers, type Unapproved } from "./project-servers";
import { commandsNow } from "./commands";
import { runningOver } from "./running";
import { translate } from "./translate";

export const CLAUDE_CODE = ProgramName.spelled("claude-code");

const CAN: Capabilities = {
  ...NONE,
  steer: true,
  fork: true,
  blockingHook: true,
  compact: true,
  holdsNone: true,
  tellsServer: true,
};

export type ClaudeCodeOptions = {
  readonly name: ProgramName;
  readonly executable: string;
  readonly homes: string;
  readonly spent: SpentSigns;
};

const printedVersion = async (
  world: World,
  options: ClaudeCodeOptions,
  plan: LaunchPlan,
  home: Home | null,
  signal: AbortSignal,
): Promise<LaunchRefusal | null> => {
  const env = launchEnv(plan, world.env.vars(), home);
  const ran = await world.processes.run(
    {
      program: options.executable,
      args: ["--version"],
      cwd: plan.cwd,
      env,
      stdin: new Uint8Array(),
    },
    signal,
  );
  if (ran.exit.kind === "not-started")
    return {
      kind: "missing",
      why: `Claude Code at ${options.executable} did not start: ${ran.exit.why}`,
    };
  return versionRefusal(new TextDecoder().decode(ran.stdout));
};

const skillsWritten = async (
  world: World,
  plan: LaunchPlan,
): Promise<LaunchRefusal | null> => {
  for (const [path, body] of pluginFiles(plan)) {
    try {
      await world.files.writeAtomic(path, new TextEncoder().encode(body));
    } catch (error) {
      return {
        kind: "missing",
        why: `the skills could not be written to ${path}: ${thrownWords(error)}`,
      };
    }
  }
  return null;
};

const helperEnvWritten = async (
  world: World,
  { valuesAt, mcp, hook }: LaunchPlan,
): Promise<LaunchRefusal | null> => {
  try {
    await world.files.writePrivate(
      valuesAt,
      new TextEncoder().encode(helperEnv({ ...mcp.env, ...hook?.env })),
    );
    return null;
  } catch (error) {
    return {
      kind: "missing",
      why: `the values Tend's helper starts with could not be written to ${valuesAt}: ${thrownWords(error)}`,
    };
  }
};

const projectServersOff = async (
  world: World,
  plan: LaunchPlan,
): Promise<Unapproved> => {
  try {
    return await unapprovedServers(
      world.files,
      plan.cwd,
      personalHome(HOME, world.env),
    );
  } catch (error) {
    if (error instanceof FileError)
      return {
        kind: "missing",
        why: `the .mcp.json files above ${plan.cwd} could not be read, so their MCP servers could not be kept off: ${error.message}`,
      };
    throw error;
  }
};

export const claudeCode = (
  world: World,
  options: ClaudeCodeOptions,
): Program => ({
  name: options.name,
  kind: "claude-code",
  can: () => CAN,
  limits: () => FOUR_IMAGES,
  launch: async (plan, signal): Promise<Launch> => {
    const refusing = refusal(CAN, plan);
    if (refusing !== null) return refusing;
    const prepared = await prepareHome(
      HOME,
      plan.route.program,
      plan.route.credential,
      options.homes,
      world,
    );
    if (prepared.kind === "missing" || prepared.kind === "invalid")
      return prepared;
    const home = prepared.kind === "home" ? prepared.home : null;
    const refused =
      (await printedVersion(world, options, plan, home, signal)) ??
      (await skillsWritten(world, plan));
    if (refused !== null) return refused;
    const unapproved = await projectServersOff(world, plan);
    if (unapproved.kind !== "read") return unapproved;
    const unwritten = await helperEnvWritten(world, plan);
    if (unwritten !== null) return unwritten;
    const server = plan.server;
    const started = await world.processes.pipe({
      program: options.executable,
      args: launchArgs(plan, server, unapproved.names),
      cwd: plan.cwd,
      env: launchEnv(plan, world.env.vars(), home),
      stdin: new Uint8Array(),
    });
    if (started.kind === "not-found")
      return {
        kind: "missing",
        why: `Claude Code is not at ${started.program}`,
      };
    if (started.kind === "denied")
      return {
        kind: "missing",
        why: `Claude Code at ${started.program} may not be run`,
      };
    if (started.kind === "other") return { kind: "missing", why: started.why };
    const at = toolsAt(server);
    const launched = {
      guidance: renderGuidance(plan.guidance, at),
      toolsAt: at,
      mcp: plan.mcp,
      hook: plan.hook,
    };
    return {
      kind: "running",
      running: runningOver(
        started.piped,
        launched,
        options.spent,
        () => commandsNow(world, started.piped.group.id, signal),
        world.clock,
        signal,
      ),
    };
  },
  translate,
  ownCall,
  models: (signal) =>
    exchanged(
      world,
      {
        who: "Claude Code",
        command: {
          program: options.executable,
          args: MODELS_ARGS,
          cwd: MODELS_CWD,
          env: modelsEnv(world.env.vars()),
          stdin: new Uint8Array(),
        },
        asked: [modelsAsked()],
        hear: heardModels,
      },
      signal,
    ),
});
