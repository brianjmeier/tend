import { resolve } from "node:path";

import { loadRegistry, type Registry } from "../apps/daemon/src/registry/index";
import { forInspection } from "../apps/daemon/src/registry/provided";
import {
  guidanceHeld,
  releasedOf,
} from "../apps/daemon/src/launched-with/index";
import { launchGuidance } from "../apps/daemon/src/runs/index";
import { PROCEDURES, type RoleId } from "../packages/protocol/src/index";
import { roleHeld } from "../packages/tend/src/holding";
import { CallName, toolkitOf } from "../packages/tend/src/ids";
import { shapeHintOf } from "../packages/tend/src/tool-schema";
import { realWorld } from "../packages/world/src/real";
import { WORDS, wordsHeld } from "../toolkits/garden/words";

const USAGE = [
  "bun run guidance find <text>",
  "bun run guidance <role> [skill]",
  "bun run guidance <toolkit> <skill>",
  "bun run guidance <toolkit.tool>",
  "bun run guidance about <word>",
  "bun run guidance released <version>",
].join("\n");

export const shipped = async (): Promise<Registry> => {
  const loaded = await loadRegistry(
    realWorld().files,
    (path) => import(path),
    [resolve(import.meta.dir, "..")],
    forInspection(),
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  return loaded.registry;
};

const index = (code: Registry): string => {
  const roles = code.roles().map(({ id }) => {
    const mode = code.role(id)!.programTools === "none" ? "inline" : "files";
    const names = roleHeld(code, id).skills.map((one) => one.name);
    return `${id}  ${mode}  ${names.join(", ")}`;
  });
  const skills = code.toolkits().flatMap((kit) =>
    kit.skills.map((skill) => {
      const picked = kit.toolSkills.find((one) => one.skill === skill);
      const via =
        picked === undefined
          ? ""
          : ` or by picking ${picked.tools.join(" or ")}`;
      return `${kit.id}  ${skill.name}  ${kit.base ? "base" : "carried"}${via}`;
    }),
  );
  return [
    "Shipped roles and their skills before garden additions",
    ...roles,
    "",
    "Toolkit skills",
    ...skills,
    "",
    "garden.about",
    WORDS.map((one) => one.word).join(", "),
    "",
    USAGE,
  ].join("\n");
};

const toolWords = (code: Registry, call: CallName): string => {
  const tool = code.tool(call);
  if (tool === null) throw new Error(`No shipped tool named ${call}`);
  const roles = code
    .roles()
    .filter(({ id }) =>
      roleHeld(code, id).tools.some((one) => one.call === call),
    );
  const procedure = Object.entries(PROCEDURES).find(([, one]) =>
    one.tool?.calls.some((name) => name === call),
  );
  const source =
    procedure === undefined
      ? `Toolkit  ${toolkitOf(call)}`
      : `Procedure  ${procedure[0]}`;
  return [
    call,
    source,
    `Shipped roles  ${roles.map((one) => one.id).join(", ") || "none"}`,
    "",
    tool.says,
    "",
    `Input  ${shapeHintOf(tool.input)}`,
  ].join("\n");
};

const launchOf = (code: Registry, id: RoleId) => {
  const role = code.role(id)!;
  const held = roleHeld(code, id);
  const tools = held.tools.map((one) => one.call);
  const launch = launchGuidance(
    { skills: held.skills, brief: "" },
    role.programTools,
  );
  return { role, tools, launch };
};

const findGuidance = (code: Registry, query: string): string => {
  const text = query.trim().toLowerCase();
  if (text === "") throw new Error(USAGE);
  const matches = (words: string): boolean =>
    words.toLowerCase().includes(text);
  const roles = code.roles().flatMap(({ id }) => {
    const { role, launch } = launchOf(code, id);
    return [
      ...(launch.items.some(matches) ? [id] : []),
      ...role.skills
        .filter((one) => matches(one.body))
        .map((one) => `${id} ${one.name}`),
    ];
  });
  const kits = code.toolkits().flatMap((kit) => [
    ...kit.skills
      .filter((one) => matches(one.body))
      .map((one) => `${kit.id} ${one.name}`),
    ...Object.entries(kit.tools)
      .filter(([, tool]) => matches(tool.says))
      .map(([name]) => `${kit.id}.${name}`),
  ]);
  const words = WORDS.filter((one) => matches(one.says)).map(
    ({ word }) => `about ${word.includes(" ") ? JSON.stringify(word) : word}`,
  );
  const found = [...roles, ...kits, ...words];
  if (found.length === 0)
    throw new Error(`No shipped guidance matches ${JSON.stringify(query)}`);
  return found.map((args) => `bun run guidance ${args}`).join("\n");
};

const released = (code: Registry, version: string): string => {
  const roles = code.roles().map(({ id }) => {
    const held = roleHeld(code, id);
    return {
      role: id,
      guidance: guidanceHeld(
        held,
        code.role(id)!.programTools,
        wordsHeld(held.tools.map((one) => one.call)),
      ),
    };
  });
  return JSON.stringify(releasedOf(version, roles), null, 2);
};

export const guidance = (code: Registry, args: readonly string[]): string => {
  const [name, detail] = args;
  if (name === undefined) return index(code);
  if (name === "released" && detail !== undefined)
    return released(code, detail);
  if (name === "find") return findGuidance(code, args.slice(1).join(" "));
  if (name === "about") {
    const word = args.slice(1).join(" ");
    const entry = WORDS.find(
      (one) => one.word.toLowerCase() === word.toLowerCase(),
    );
    if (entry === undefined) throw new Error(`No glossary entry for "${word}"`);
    return entry.says;
  }
  if (args.length > 2) throw new Error(USAGE);
  const call = CallName.parse(name);
  if (call.kind === "id" && detail === undefined)
    return toolWords(code, call.id);
  const role = code.roles().find((one) => one.id === name);
  const toolkit = code.toolkits().find((one) => one.id === name);
  if (detail !== undefined) {
    const skills =
      role === undefined ? toolkit?.skills : roleHeld(code, role.id).skills;
    const found = skills?.find((one) => one.name === detail);
    if (found === undefined)
      throw new Error(`No skill named ${detail} for ${name}`);
    return found.body;
  }
  if (role === undefined)
    throw new Error(`No shipped role named ${name}\n${USAGE}`);
  const { tools, launch } = launchOf(code, role.id);
  return [
    `Shipped launch guidance for ${name} with an empty brief, before program setup`,
    ...(launch.items.length === 0 ? ["No launch instructions"] : launch.items),
    `Tools (${tools.length})\n${tools.join(", ")}`,
  ].join("\n\n");
};

if (import.meta.main) {
  try {
    console.log(guidance(await shipped(), process.argv.slice(2)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
