import { ProgramName } from "../../../protocol/src/index";
import type { SpentSigns } from "../spent";
import { thrownWords, type World } from "../../../world/src/index";
import {
  NONE,
  renderGuidance,
  type Capabilities,
  type CredentialName,
  type Launch,
  type LaunchPlan,
  type LaunchRefusal,
  type Program,
} from "../index";
import { FOUR_IMAGES } from "../attachments";
import { ownCall } from "./hook";
import { accountHome, prepareHome, type Home } from "../home";
import { missing } from "../launch-refusals";
import { WITHOUT } from "../project-settings";
import {
  gateSettings,
  helperEnv,
  HOME,
  launchArgs,
  launchEnv,
  apiEnvironment,
  type ApiConnection,
  modelsEnv,
  pluginFiles,
  refusal,
  toolsAt,
  versionRefusal,
} from "./launch";
import { exchanged, MODELS_CWD } from "../models";
import { heardModels, MODELS_ARGS, modelsAsked } from "./models";
import { began, type Began } from "./opening";
import { handedOver, type Handed } from "./project/handing";
import { readsClaudeProject } from "./project/index";
import { commandsNow } from "./commands";
import { olderNames } from "./older-names";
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
  tellsLost: true,
};

export type ClaudeCodeOptions = {
  readonly api?: (name: CredentialName) => Promise<ApiConnection | null>;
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

export const claudeCode = (
  world: World,
  options: ClaudeCodeOptions,
): Program => {
  return {
    name: options.name,
    kind: "claude-code",
    can: () => CAN,
    limits: () => FOUR_IMAGES,
    launch: async (plan, signal): Promise<Launch> => {
      const credential = plan.route.credential;
      const api =
        credential.kind === "tag" ? await options.api?.(credential.name) : null;
      if (credential.kind === "tag" && options.api && !api)
        return {
          kind: "missing",
          why: "The selected API provider is unavailable on this machine. Check Providers in Settings.",
        };
      const refusing = refusal(CAN, plan, !!api);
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
      const unwritten = await helperEnvWritten(world, plan);
      if (unwritten !== null) return unwritten;
      const { server, project } = plan;
      const read =
        project?.read ??
        (await readsClaudeProject(world, {
          cwd: plan.cwd,
          account: home?.path ?? null,
        }));
      const missed = project?.missed ?? (() => {});
      const { whole, bare } = await handedOver(
        world,
        read,
        project?.use ?? WITHOUT,
        missed,
        { folder: plan.folder, names: plan.skills.map((skill) => skill.name) },
      );
      const { hook } = plan;
      if (hook === null) return refusal(CAN, plan)!;
      const startWith = (handed: Handed): Promise<Began> =>
        began(
          world,
          (word) => {
            const settings = gateSettings(
              server,
              hook,
              plan,
              word,
              plan.withoutMcp,
            );
            const env = [
              ...launchEnv(plan, world.env.vars(), home),
              ...handed.env,
            ];
            return {
              settings,
              command: {
                program: options.executable,
                args: launchArgs(plan, server, settings, handed.args),
                cwd: plan.cwd,
                env: options.api ? apiEnvironment(env, api ?? null) : env,
                stdin: new Uint8Array(),
              },
            };
          },
          handed.settings,
          signal,
        );
      let handed = whole;
      let begun = await startWith(whole);
      if (
        (begun.kind === "shut" || begun.kind === "ended") &&
        whole !== bare &&
        !signal.aborted
      ) {
        const { why } = begun;
        handed = bare;
        begun = await startWith(bare);
        if (begun.kind === "open")
          missed(`Claude Code did not start with it: ${why}`);
      }
      if (begun.kind === "lost" || begun.kind === "ended")
        return { kind: "lost", why: begun.why };
      if (begun.kind === "unsaid")
        return missing(`Claude Code was not started: ${begun.why}`);
      if (begun.kind === "shut")
        return missing(
          `Claude Code was not started, because Tend's gate would not have been in force there: ${begun.why}`,
        );
      if (begun.kind === "not-found")
        return missing(`Claude Code is not at ${begun.program}`);
      if (begun.kind === "denied")
        return missing(`Claude Code at ${begun.program} may not be run`);
      if (begun.kind === "other") return missing(begun.why);
      const { piped } = begun;
      if (begun.refused.length > 0)
        missed(
          `Claude Code did not take these settings of it: ${begun.refused.join(", ")}`,
        );
      if (begun.unanswered.length > 0)
        missed(
          `Claude Code did not say in time whether it took these settings of it: ${begun.unanswered.join(", ")}`,
        );
      const at = toolsAt(server);
      const launched = {
        guidance: renderGuidance(plan.guidance, at),
        toolsAt: at,
        mcp: plan.mcp,
        hook: plan.hook,
      };
      const older =
        handed.renames.size === 0
          ? null
          : olderNames(begun.lines, handed.renames, world.clock);
      const running = runningOver(
        piped,
        older?.lines ?? begun.lines,
        handed.agents,
        launched,
        options.spent,
        () => commandsNow(world, piped.group.id, signal),
        world.clock,
        world.ids,
        signal,
      );
      if (older === null) return { kind: "running", running };
      await older.known;
      return {
        kind: "running",
        running: {
          ...running,
          deliver: (delivery) => running.deliver(older.spelled(delivery)),
        },
      };
    },
    translate,
    ownCall,
    models: async (signal, credential) => {
      const api =
        credential?.kind === "tag"
          ? await options.api?.(credential.name)
          : null;
      if (credential?.kind === "tag" && !api)
        return {
          kind: "unavailable",
          why: "This API provider is no longer available.",
        };
      const env = modelsEnv(world.env.vars());
      const base = options.api ? apiEnvironment(env, api ?? null) : env;
      const scoped =
        credential?.kind === "home"
          ? [
              ...base.filter(([name]) => name !== HOME.variable),
              [
                HOME.variable,
                accountHome(options.homes, options.name, credential.name),
              ] as const,
            ]
          : base;
      return exchanged(
        world,
        {
          who: "Claude Code",
          command: {
            program: options.executable,
            args: MODELS_ARGS,
            cwd: MODELS_CWD,
            env: scoped,
            stdin: new Uint8Array(),
          },
          asked: [modelsAsked()],
          hear: heardModels,
        },
        signal,
      );
    },
  };
};
