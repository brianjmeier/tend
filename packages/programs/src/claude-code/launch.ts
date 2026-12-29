import {
  gated,
  renderGuidance,
  type Capabilities,
  type Helper,
  type HomeKind,
  type Hook,
  type LaunchPlan,
  type LaunchRefusal,
  type McpServer,
  type Takes,
} from "../index";
import type { Home } from "../home";
import { onDaemon, type Daemon, type Vars } from "../environment";
import type { Fields } from "../fields";
import { invalid, placesRefusal } from "../launch-refusals";
import { OUR_SOURCE } from "./hook";
import { wordHook } from "./opening";

export const HOME: HomeKind = {
  variable: "CLAUDE_CONFIG_DIR",
  under: ".claude",
  unshared: [
    ".credentials.json",
    ".claude.json",
    ".oauth_refresh*",
    "sessions",
    "shell-snapshots",
    "statsig",
    "todos",
    "policy-limits*",
    "remote-settings*",
    "telemetry",
    "backups",
    ".last-cleanup",
    "cache",
    "stats-cache.json",
    "mcp-needs-auth-cache.json",
    "daemon*",
  ],
  threads: ["projects", "session-env"],
  merged: { file: ".claude.json", keys: ["mcpServers", "projects"] },
  signIn: { login: ["auth", "login"], device: false, logsOff: [] },
  signedIn: {
    file: ".credentials.json",
    elsewhere: { file: ".claude.json", key: "oauthAccount" },
  },
};

export const TAKES: Takes = { kind: "home", home: HOME };

export const GATED_FROM = [2, 1, 295] as const;

export const HOOK_TIMEOUT_SECONDS = 150;

export const toolsAt = (server: string): string => `\`mcp__${server}__<tool>\``;

export const helperEnv = (env: Helper["env"]): string =>
  Object.entries(env)
    .map(([name, value]) => `${name}=${value}\n`)
    .join("");

type Place = Pick<LaunchPlan, "folder" | "valuesAt">;

const READY =
  'cd -- "$1" && while IFS= read -r one; do export "$one"; done <"$2" && shift 2';

const FROM_FOLDER = `${READY} && exec "$@"`;

const UNLESS_OURS = `IFS= read -r call; case $call in *"$1") exit 0;; esac; shift; ${READY} && printf %s "$call" | "$@"`;

const startedBy = (
  script: string,
  given: readonly string[],
  { folder, valuesAt }: Place,
  { command, args }: Pick<Helper, "command" | "args">,
): Pick<Helper, "command" | "args"> => ({
  command: "/usr/bin/env",
  args: [
    "-i",
    "/bin/sh",
    "-c",
    script,
    "sh",
    ...given,
    folder,
    valuesAt,
    command,
    ...args,
  ],
});

export const mcpConfig = (
  server: string,
  mcp: McpServer,
  from: Place,
): string =>
  JSON.stringify({
    mcpServers: {
      [server]: {
        type: "stdio",
        ...startedBy(FROM_FOLDER, [], from, mcp),
        alwaysLoad: true,
      },
    },
  });

export const FOUND_BY_SEARCH = { "anthropic/alwaysLoad": false } as const;

export const MODES = { CLAUDE_CODE_SAFE_MODE: "0", CLAUDE_CODE_SIMPLE: "0" };

const saysOurs = (server: string): string =>
  `"mcp_server":${JSON.stringify({ name: server, source: OUR_SOURCE })}}`;

/** Nothing of a project ever stands in here: where Claude Code refuses one value it drops all of it, and the gate with it. */
export const gateSettings = (
  server: string,
  hook: Hook,
  from: Place,
  word: string,
  without: LaunchPlan["withoutMcp"],
): Fields => {
  const running = (
    script: string,
    given: readonly string[],
    told: readonly string[],
  ) => ({
    type: "command",
    ...startedBy(script, given, from, {
      command: hook.command,
      args: [...hook.args, ...told],
    }),
    timeout: HOOK_TIMEOUT_SECONDS,
    onFailure: "block",
  });
  const deniedMcpServers = without.map(({ name }) => ({ serverName: name }));
  return {
    ...(deniedMcpServers.length === 0 ? {} : { deniedMcpServers }),
    disableAllHooks: false,
    env: MODES,
    hooks: {
      SessionStart: [wordHook(word)],
      PreToolUse: [
        {
          matcher: `^(?!mcp__${server}__)`,
          hooks: [running(FROM_FOLDER, [], [])],
        },
        {
          matcher: `^mcp__${server}__`,
          hooks: [
            running(UNLESS_OURS, [saysOurs(server)], ["--server", server]),
          ],
        },
      ],
    },
  };
};

const gating = (settings: Fields | null): readonly string[] =>
  settings === null
    ? []
    : [
        "--settings",
        JSON.stringify(settings),
        "--dangerously-skip-permissions",
      ];

const builtIn = (plan: LaunchPlan): readonly string[] =>
  plan.programTools === "none" ? ["--tools", ""] : [];

const resumed = (plan: LaunchPlan): readonly string[] => {
  if (plan.resume === null) return [];
  if (plan.resume.kind === "fork")
    return ["--resume", plan.resume.token, "--fork-session"];
  return ["--resume", plan.resume.token];
};

export const PLUGIN_MANIFEST = '{"name":"tend"}';

export const pluginFolder = (plan: LaunchPlan): string | null =>
  plan.skills.length === 0 ? null : `${plan.folder}/claude-code`;

export const pluginFiles = (
  plan: LaunchPlan,
): readonly (readonly [string, string])[] => {
  const folder = pluginFolder(plan);
  if (folder === null) return [];
  return [
    [`${folder}/.claude-plugin/plugin.json`, PLUGIN_MANIFEST],
    ...plan.skills.map((skill): readonly [string, string] => [
      `${folder}/skills/${skill.name}/SKILL.md`,
      skill.body,
    ]),
  ];
};

const plugged = (plan: LaunchPlan): readonly string[] => {
  const folder = pluginFolder(plan);
  return folder === null ? [] : ["--plugin-dir", folder];
};

export const launchArgs = (
  plan: LaunchPlan,
  server: string,
  settings: Fields | null,
  project: readonly string[],
): readonly string[] => [
  "-p",
  "--input-format",
  "stream-json",
  "--output-format",
  "stream-json",
  "--verbose",
  "--include-partial-messages",
  "--replay-user-messages",
  "--append-system-prompt",
  renderGuidance(plan.guidance, toolsAt(server)),
  "--mcp-config",
  mcpConfig(server, plan.mcp, plan),
  "--allowedTools",
  `mcp__${server}`,
  "--permission-prompt-tool",
  "stdio",
  ...builtIn(plan),
  ...gating(settings),
  ...plugged(plan),
  ...project,
  ...(plan.route.model === null ? [] : ["--model", plan.route.model]),
  ...(plan.route.effort === null ? [] : ["--effort", plan.route.effort]),
  ...resumed(plan),
];

const OLD_TENDS_OWN = ["TEND_SOCKET", "TEND_SESSION_TOKEN"];

export const modelsEnv = (daemon: Daemon): Vars =>
  onDaemon(daemon).filter(([name]) => !OLD_TENDS_OWN.includes(name));

const homeOf = (home: Home | null): Vars =>
  home === null ? [] : [[home.variable, home.path]];

const SAYS_SESSION_STATE: Vars = [
  ["CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS", "1"],
];

export const launchEnv = (
  plan: LaunchPlan,
  daemon: Daemon,
  home: Home | null,
): Vars =>
  onDaemon(
    daemon,
    SAYS_SESSION_STATE,
    homeOf(home),
    Object.entries(plan.mcp.env),
    Object.entries(plan.hook?.env ?? {}),
  );

export type ApiConnection = { readonly endpoint: string; readonly key: string };
// The native client receives keys for catalog and model calls only.
// Preserve program-managed logins. A direct key must use its own endpoint.
const providerVariable = (name: string) =>
  name.startsWith("ANTHROPIC_") ||
  name.startsWith("CLAUDE_CODE_USE_") ||
  name.startsWith("CLAUDE_CODE_OAUTH_") ||
  name === "CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST";
export const externallyManaged = (env: Daemon) =>
  Object.keys(env).some((name) => !!env[name] && providerVariable(name));
export const apiEnvironment = (base: Vars, connection: ApiConnection): Vars => [
  ...base.filter(([name]) => !providerVariable(name)),
  ["ANTHROPIC_BASE_URL", connection.endpoint],
  ["ANTHROPIC_API_KEY", connection.key],
  ["CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST", "1"],
];

export const refusal = (
  can: Capabilities,
  plan: LaunchPlan,
  managed = false,
): LaunchRefusal | null => {
  if (plan.hook === null || !gated(can))
    return invalid(
      "Claude Code waits on Tend's gate through its hook, so every launch takes one",
    );
  if (plan.resume?.kind === "fork" && !can.fork)
    return invalid("Claude Code here does not fork");
  if (plan.route.credential.kind === "tag" && !managed)
    return invalid(
      `Claude Code runs on an account home or its own sign-in, not on the key tag ${plan.route.credential.name}`,
    );
  return placesRefusal(plan, plan.hook);
};

const versionOf = (printed: string): readonly number[] | null => {
  const found = /^(\d+)\.(\d+)\.(\d+)\b/.exec(printed.trim());
  return found === null ? null : found.slice(1).map(Number);
};

const older = (
  version: readonly number[],
  than: readonly number[],
): boolean => {
  const differs = version.findIndex((part, at) => part !== than[at]);
  return differs >= 0 && version[differs]! < than[differs]!;
};

export const versionRefusal = (printed: string): LaunchRefusal | null => {
  const needed = GATED_FROM.join(".");
  const version = versionOf(printed);
  if (version === null)
    return {
      kind: "missing",
      why: `Claude Code did not say its version (it printed ${JSON.stringify(printed.trim())}); a gated launch needs ${needed} or newer`,
    };
  if (older(version, GATED_FROM))
    return {
      kind: "missing",
      why: `Claude Code ${version.join(".")} is older than ${needed}, which a gated launch needs; update Claude Code`,
    };
  return null;
};
