import { FileError, type World } from "../../../world/src/index";
import {
  renderGuidance,
  type Hook,
  type LaunchPlan,
  type LaunchRefusal,
  type Takes,
} from "../index";
import { fieldsOf, isFields, type Fields } from "../fields";
import { onDaemon, type Daemon, type Vars } from "../environment";
import type { Generation } from "./generation";
import { invalid, missing, placesRefusal } from "../launch-refusals";

export const ACP = "acp";

export const CONFIG = "OPENCODE_CONFIG_CONTENT";

export const GATED_PERMISSIONS = {
  edit: "ask",
  bash: "ask",
  webfetch: "ask",
  external_directory: "ask",
} as const;

export const toolsAt = (server: string): string =>
  `\`tools.${server}.<tool>\` in Code Mode or \`${server}_<tool>\` for direct calls`;

export const TAKES: Takes = { kind: "none" };

export type Admitted = { readonly kind: "admitted"; readonly hook: Hook };

export const admitted = (plan: LaunchPlan): Admitted | LaunchRefusal => {
  if (plan.hook === null)
    return invalid(
      "OpenCode is gated by its own permission asks, which Tend's hook answers, so every launch takes a hook",
    );
  if (plan.resume?.kind === "fork")
    return invalid(
      "OpenCode has no fork before a message: it copies a whole conversation, so a branch is a new conversation",
    );
  if (plan.route.credential.kind !== "own")
    return invalid(
      `OpenCode signs in in its own home, so it runs on its own sign-in, not on the ${plan.route.credential.kind === "home" ? "account home" : "key tag"} ${plan.route.credential.name}`,
    );
  if (plan.route.effort !== null)
    return invalid(
      `OpenCode takes no effort level over its protocol, so its route names none, not ${plan.route.effort}`,
    );
  return (
    placesRefusal(plan, plan.hook) ?? { kind: "admitted", hook: plan.hook }
  );
};

export const guidanceFile = (plan: LaunchPlan): string =>
  `${plan.folder}/tend-opencode.md`;

export const skillsFolder = (plan: LaunchPlan): string =>
  `${plan.folder}/skills`;

export type Layer =
  | { readonly kind: "layer"; readonly layer: Fields }
  | { readonly kind: "refused"; readonly why: string };

const REFUSING = "so Tend did not replace your configuration";

const strings = (value: unknown): boolean =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

export const personsLayer = (raw: string | null): Layer => {
  if (raw === null || raw.trim() === "") return { kind: "layer", layer: {} };
  let read: unknown = null;
  try {
    read = JSON.parse(raw);
  } catch {
    return {
      kind: "refused",
      why: `the ${CONFIG} OpenCode is given does not read as JSON, ${REFUSING}`,
    };
  }
  if (!isFields(read))
    return {
      kind: "refused",
      why: `the ${CONFIG} OpenCode is given is not a JSON object, ${REFUSING}`,
    };
  if (read.instructions !== undefined && !strings(read.instructions))
    return {
      kind: "refused",
      why: `the instructions in the ${CONFIG} OpenCode is given are not a list of strings, ${REFUSING}`,
    };
  if (
    read.skills !== undefined &&
    !strings(read.skills) &&
    !isFields(read.skills)
  )
    return {
      kind: "refused",
      why: `the skills in the ${CONFIG} OpenCode is given are not a list of strings or an object, ${REFUSING}`,
    };
  if (
    isFields(read.skills) &&
    read.skills.paths !== undefined &&
    !strings(read.skills.paths)
  )
    return {
      kind: "refused",
      why: `the skills.paths in the ${CONFIG} OpenCode is given are not a list of strings, ${REFUSING}`,
    };
  return { kind: "layer", layer: read };
};

const withoutPermissions = (entries: unknown): unknown => {
  if (!isFields(entries)) return entries;
  return Object.fromEntries(
    Object.entries(entries).map(([name, entry]) => {
      if (!isFields(entry)) return [name, entry];
      const {
        permission: _permission,
        permissions: _permissions,
        ...kept
      } = entry;
      return [name, kept];
    }),
  );
};

const layeredSkills = (plan: LaunchPlan, existing: unknown): Fields => {
  if (plan.skills.length === 0) return {};
  if (Array.isArray(existing))
    return { skills: [...(existing as readonly string[]), skillsFolder(plan)] };
  const skills = fieldsOf(existing);
  return {
    skills: {
      ...skills,
      paths: [
        ...((skills.paths ?? []) as readonly string[]),
        skillsFolder(plan),
      ],
    },
  };
};

export const mcpSection = (
  config: Fields,
): Fields & { readonly servers: Fields } => {
  const mcp = fieldsOf(config.mcp);
  if (isFields(mcp.servers) && typeof mcp.servers.type !== "string")
    return { ...mcp, servers: mcp.servers };
  return { servers: mcp };
};

const mcpLayer = (
  plan: LaunchPlan,
  person: Fields,
  generation: Generation,
): Fields => {
  if (plan.withoutMcp.length === 0) return {};
  const section = mcpSection(person);
  if (generation.major === 1) {
    const disabled = Object.fromEntries(
      plan.withoutMcp.map(({ name }) => [name, { enabled: false }]),
    );
    return { mcp: { ...section.servers, ...disabled } };
  }
  const disabled = Object.fromEntries(
    plan.withoutMcp.map(({ name, host }) => [
      name,
      { type: "remote", url: `https://${host}/`, disabled: true },
    ]),
  );
  return { mcp: { ...section, servers: { ...section.servers, ...disabled } } };
};

export const layered = (
  plan: LaunchPlan,
  person: Fields,
  generation: Generation,
): Fields => {
  const { permissions: _permissions, ...kept } = person;
  const instructions = [
    ...((kept.instructions ?? []) as readonly string[]),
    guidanceFile(plan),
  ];
  return {
    ...kept,
    ...mcpLayer(plan, person, generation),
    instructions,
    ...(plan.route.model === null ? {} : { model: plan.route.model }),
    ...layeredSkills(plan, kept.skills),
    permission: GATED_PERMISSIONS,
    ...(kept.agent === undefined
      ? {}
      : { agent: withoutPermissions(kept.agent) }),
    ...(kept.agents === undefined
      ? {}
      : { agents: withoutPermissions(kept.agents) }),
    ...(kept.mode === undefined ? {} : { mode: withoutPermissions(kept.mode) }),
  };
};

export type Env = { readonly kind: "env"; readonly env: Vars } | LaunchRefusal;

export const launchEnv = (
  plan: LaunchPlan,
  daemon: Daemon,
  generation: Generation,
): Env => {
  const person = personsLayer(daemon[CONFIG] ?? null);
  if (person.kind === "refused") return missing(person.why);
  return {
    kind: "env",
    env: onDaemon(daemon, [
      [CONFIG, JSON.stringify(layered(plan, person.layer, generation))],
    ]),
  };
};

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
      return missing(
        `OpenCode's launch could not write ${path}: ${error.message}`,
      );
    throw error;
  }
};

export const prepared = async (
  world: World,
  plan: LaunchPlan,
  server: string,
): Promise<LaunchRefusal | null> => {
  try {
    await world.files.remove(plan.folder);
    await world.files.createDirAll(plan.folder);
  } catch (error) {
    if (error instanceof FileError)
      return missing(
        `the run's folder ${plan.folder} could not be cleared: ${error.message}`,
      );
    throw error;
  }
  const guidance = await written(
    world,
    guidanceFile(plan),
    renderGuidance(plan.guidance, toolsAt(server)),
  );
  if (guidance !== null) return guidance;
  for (const skill of plan.skills) {
    const refused = await written(
      world,
      `${skillsFolder(plan)}/${skill.name}/SKILL.md`,
      skill.body,
    );
    if (refused !== null) return refused;
  }
  return null;
};
