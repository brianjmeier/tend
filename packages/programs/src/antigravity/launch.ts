import { FileError, type World } from "../../../world/src/index";
import { onDaemon, type Daemon, type Vars } from "../environment";
import { fieldsOf, isFields, type Fields } from "../fields";
import {
  renderGuidance,
  type Hook,
  type LaunchPlan,
  type LaunchRefusal,
  type Takes,
} from "../index";
import { invalid, missing, placesRefusal } from "../launch-refusals";
import { CLIENT } from "../acp/session";
import { antigravityRemoteMcps, userGeminiHome } from "./mcp";

export const ACP = "acp";

export const INITIALIZE = {
  protocolVersion: 1,
  clientCapabilities: {
    fs: { readTextFile: false, writeTextFile: false },
    terminal: false,
    elicitation: { form: {} },
  },
  clientInfo: CLIENT,
};

export const DISABLE_TELEMETRY = "--disable-telemetry";

const GEMINI_DIR_FLAG = "--gemini-dir";

const MIN_VERSION = [1, 5, 1] as const;

export const GATED_ASK = [
  "read_file(*)",
  "write_file(*)",
  "read_url(*)",
  "execute_url(*)",
  "command(*)",
  "mcp(*)",
] as const;

export const toolsAt = (server: string): string => `\`mcp_${server}_<tool>\``;

export const TAKES: Takes = { kind: "none" };

export type Admitted = { readonly kind: "admitted"; readonly hook: Hook };

export const admitted = (plan: LaunchPlan): Admitted | LaunchRefusal => {
  if (plan.hook === null)
    return invalid(
      "Antigravity is gated by its own permission asks, which Tend's hook answers, so every launch takes a hook",
    );
  if (plan.route.credential.kind !== "own") {
    const kind =
      plan.route.credential.kind === "home" ? "account home" : "key tag";
    return invalid(
      `Antigravity signs in in its own keyring, so it runs on its own sign-in, not on the ${kind} ${plan.route.credential.name}`,
    );
  }
  return (
    placesRefusal(plan, plan.hook) ?? { kind: "admitted", hook: plan.hook }
  );
};

export const geminiDir = (plan: LaunchPlan): string => `${plan.folder}/gemini`;

export const skillsFolder = (plan: LaunchPlan): string =>
  `${plan.folder}/skills`;

const appDataDir = (homes: string): string => `${homes}/antigravity/app-data`;

export const launchArgs = (plan: LaunchPlan): readonly string[] => [
  ACP,
  DISABLE_TELEMETRY,
  GEMINI_DIR_FLAG,
  geminiDir(plan),
];

export const launchEnv = (plan: LaunchPlan, daemon: Daemon): Vars =>
  onDaemon(daemon, [
    ["GEMINI_HOME", geminiDir(plan)],
    ["AGY_CLI_DISABLE_AUTO_UPDATE", "true"],
  ]);

export const hookEnv = (hook: Hook, daemon: Daemon): Vars =>
  onDaemon(daemon, Object.entries(hook.env));

export const mcpServers = (
  plan: LaunchPlan,
  server: string,
): readonly Fields[] => [
  {
    name: server,
    command: plan.mcp.command,
    args: [...plan.mcp.args],
    env: Object.entries(plan.mcp.env).map(([name, value]) => ({ name, value })),
  },
];

const parseVersion = (
  version: string | null,
): readonly [number, number, number] | null => {
  if (version === null) return null;
  const found = /^(?:v|agy_acp_server_)?(\d+)\.(\d+)\.(\d+)\b/.exec(
    version.trim(),
  );
  return found === null
    ? null
    : [Number(found[1]), Number(found[2]), Number(found[3])];
};

export const versionRefusal = (
  version: string | null,
): LaunchRefusal | null => {
  const parsed = parseVersion(version);
  if (parsed === null) return null;
  const differs = parsed.findIndex((part, at) => part !== MIN_VERSION[at]);
  if (differs >= 0 && parsed[differs]! < MIN_VERSION[differs]!) {
    return missing(
      `Antigravity ${parsed.join(".")} is older than ${MIN_VERSION.join(".")}, which ACP sessions need; update Antigravity CLI`,
    );
  }
  return null;
};

export const supportsSystemPromptAppend = (initialized: Fields): boolean => {
  const antigravity = fieldsOf(
    fieldsOf(fieldsOf(initialized.agentCapabilities)._meta).antigravity,
  );
  return fieldsOf(antigravity.systemPrompt).append === true;
};

export const supportsResume = (initialized: Fields): boolean => {
  const caps = fieldsOf(initialized.agentCapabilities);
  const sessions = fieldsOf(
    caps.sessionCapabilities ?? caps.session_capabilities,
  );
  return isFields(sessions.resume);
};

export const sessionMeta = (plan: LaunchPlan, server: string): Fields => ({
  antigravity: {
    systemPrompt: { append: renderGuidance(plan.guidance, toolsAt(server)) },
    eagerMcpServers: [server],
  },
});

const readJsonObject = async (
  world: World,
  path: string,
): Promise<Fields | null> => {
  try {
    if ((await world.files.size(path)) === null) return {};
    const raw = new TextDecoder().decode(await world.files.read(path)).trim();
    if (raw === "") return {};
    const parsed: unknown = Bun.JSONC.parse(raw);
    return isFields(parsed) ? parsed : null;
  } catch (error) {
    if (error instanceof FileError || error instanceof SyntaxError) return null;
    throw error;
  }
};

const written = async (
  world: World,
  path: string,
  text: string,
): Promise<LaunchRefusal | null> => {
  try {
    await world.files.writePrivate(path, new TextEncoder().encode(text));
    return null;
  } catch (error) {
    if (error instanceof FileError)
      return missing(
        `Antigravity's launch could not write ${path}: ${error.message}`,
      );
    throw error;
  }
};

const asJson = (fields: Fields): string =>
  `${JSON.stringify(fields, null, 2)}\n`;

const writtenJson = async (
  world: World,
  path: string,
  fields: Fields | null,
): Promise<LaunchRefusal | null> =>
  fields === null ? null : written(world, path, asJson(fields));

const linkIfPresent = async (
  world: World,
  target: string,
  at: string,
): Promise<void> => {
  const source = await world.files.kind(target);
  if (source.kind === "missing") return;
  await world.files.symlink(target, at);
};

const mergedSettings = (existing: Fields): Fields => {
  const currentPermissions = fieldsOf(existing.permissions);
  const deny = Array.isArray(currentPermissions.deny)
    ? currentPermissions.deny
    : [];
  const currentAsk = Array.isArray(currentPermissions.ask)
    ? currentPermissions.ask.filter(
        (rule): rule is string => typeof rule === "string",
      )
    : [];
  const ask = [...new Set([...currentAsk, ...GATED_ASK])];
  return {
    ...existing,
    showThinking: true,
    agentMode: "default",
    permissions: {
      ...currentPermissions,
      allow: [],
      ask,
      ...(deny.length === 0 ? {} : { deny }),
    },
  };
};

const mergedSkillsConfig = (
  existing: Fields,
  plan: LaunchPlan,
): Fields | null => {
  const hasExisting = Object.keys(existing).length > 0;
  if (plan.skills.length === 0 && !hasExisting) return null;
  const entries = Array.isArray(existing.entries) ? [...existing.entries] : [];
  if (plan.skills.length > 0) entries.push({ path: skillsFolder(plan) });
  return { ...existing, entries };
};

const filteredMcpConfig = (
  existing: Fields,
  plan: LaunchPlan,
): Fields | null => {
  const servers = fieldsOf(existing.mcpServers);
  const names = Object.keys(servers);
  if (names.length === 0) return null;
  const disabledNames = new Set(plan.withoutMcp.map((one) => one.name));
  const next = Object.fromEntries(
    names
      .filter((name) => !disabledNames.has(name))
      .map((name) => [name, fieldsOf(servers[name])]),
  );
  return { ...existing, mcpServers: next };
};

const USER_LINKS: readonly (readonly string[])[] = [
  ["AGENTS.md"],
  ["GEMINI.md"],
  ["config", "rules"],
  ["config", "skills"],
  ["config", "plugins"],
  ["config", "config.json"],
];

const SESSION_FOLDERS = ["conversations", "brain"];

export const prepared = async (
  world: World,
  plan: LaunchPlan,
  homes: string,
): Promise<LaunchRefusal | null> => {
  const gemini = geminiDir(plan);
  const data = appDataDir(homes);
  const cli = `${gemini}/antigravity-cli`;
  if (plan.withoutMcp.length > 0) {
    const project = await readJsonObject(
      world,
      `${plan.cwd}/.agents/mcp_config.json`,
    );
    if (project === null)
      return invalid(
        "Check .agents/mcp_config.json. Tend could not verify the workspace MCP settings.",
      );
    const duplicate = antigravityRemoteMcps(project.mcpServers).find((one) =>
      plan.withoutMcp.some(
        (off) => off.name === one.name || off.host === one.host,
      ),
    );
    if (duplicate)
      return invalid(
        `Disable the workspace MCP server "${duplicate.name}" in .agents/mcp_config.json before using only Tend for ${duplicate.host}.`,
      );
  }
  try {
    await world.files.remove(plan.folder);
    await world.files.createDirAll(`${gemini}/config`);
    await world.files.createDirAll(cli);
    for (const name of SESSION_FOLDERS) {
      await world.files.createDirAll(`${data}/${name}`);
      await world.files.symlink(`${data}/${name}`, `${cli}/${name}`);
    }
  } catch (error) {
    if (error instanceof FileError)
      return missing(
        `the run's folder ${plan.folder} could not be prepared: ${error.message}`,
      );
    throw error;
  }

  for (const skill of plan.skills) {
    const failed = await written(
      world,
      `${skillsFolder(plan)}/${skill.name}/SKILL.md`,
      skill.body,
    );
    if (failed !== null) return failed;
  }

  const userGemini = userGeminiHome(world);
  try {
    if (userGemini !== null) {
      for (const parts of USER_LINKS) {
        const joined = parts.join("/");
        await linkIfPresent(
          world,
          `${userGemini}/${joined}`,
          `${gemini}/${joined}`,
        );
      }
    }
  } catch (error) {
    if (error instanceof FileError)
      return missing(
        `Antigravity's user configuration could not be linked: ${error.message}`,
      );
    throw error;
  }

  const userSettings =
    userGemini === null
      ? {}
      : await readJsonObject(
          world,
          `${userGemini}/antigravity-cli/settings.json`,
        );
  if (
    userSettings === null ||
    (userSettings.permissions !== undefined &&
      !isFields(userSettings.permissions))
  ) {
    return invalid(
      "Check Antigravity’s settings.json. Tend could not read its permission rules.",
    );
  }
  const wroteSettings = await written(
    world,
    `${cli}/settings.json`,
    asJson(mergedSettings(userSettings)),
  );
  if (wroteSettings !== null) return wroteSettings;

  const userSkills =
    userGemini === null
      ? {}
      : await readJsonObject(world, `${userGemini}/config/skills.json`);
  if (userSkills === null)
    return invalid(
      "Check Antigravity’s config/skills.json. Tend could not read its skills.",
    );
  const wroteSkills = await writtenJson(
    world,
    `${gemini}/config/skills.json`,
    mergedSkillsConfig(userSkills, plan),
  );
  if (wroteSkills !== null) return wroteSkills;

  const userMcp =
    userGemini === null
      ? {}
      : await readJsonObject(world, `${userGemini}/config/mcp_config.json`);
  if (userMcp === null)
    return invalid(
      "Check Antigravity’s config/mcp_config.json. Tend could not read its MCP settings.",
    );
  const wroteMcp = await writtenJson(
    world,
    `${gemini}/config/mcp_config.json`,
    filteredMcpConfig(userMcp, plan),
  );
  if (wroteMcp !== null) return wroteMcp;

  return null;
};
