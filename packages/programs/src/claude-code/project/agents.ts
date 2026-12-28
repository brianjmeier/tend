import { isRecord } from "../../../../protocol/src/index";
import { fieldsOf, listOf } from "../../fields";
import { hooksTaken } from "./hooks";
import { headOf, headRead, nameIn, pageOf } from "./page";
import { behind } from "./behind";
import {
  eachOf,
  namedIn,
  notUsed,
  orNotUsed,
  plain,
  unknownIn,
  type Finding,
  type Hand,
  type Kind,
  type Part,
} from "./part";
import { under } from "./reading";
import { isNamedAsTends } from "./servers";
import { commandOf, serverRows, withinIt, written } from "./rows";

const namesIn = (value: unknown): readonly unknown[] =>
  typeof value === "string"
    ? value
        .split(",")
        .map((one) => one.trim())
        .filter(Boolean)
    : listOf(value);

const isNone = (value: unknown): boolean =>
  value === undefined || value === null;
const isText = (value: unknown): boolean => typeof value === "string";
const isFlag = (value: unknown): boolean => typeof value === "boolean";
const oneOf =
  (...words: readonly string[]) =>
  (value: unknown): boolean =>
    typeof value === "string" && words.includes(value);
const isNames = (value: unknown): boolean =>
  isText(value) || (Array.isArray(value) && value.every(isText));

/** What Claude Code takes in each field of an agent. It drops an agent with anything else, so Tend names that one. */
const AGENT_FIELDS: Readonly<Record<string, (value: unknown) => boolean>> = {
  background: isFlag,
  description: isText,
  disallowedTools: isNames,
  effort: (value) => isText(value) || Number.isSafeInteger(value),
  initialPrompt: isText,
  isolation: oneOf("worktree"),
  maxTurns: (value) => Number.isSafeInteger(value) && (value as number) > 0,
  memory: oneOf("local", "project", "user"),
  model: isText,
  omitClaudeMd: isFlag,
  skills: isNames,
  tools: isNames,
};

const LISTS = new Set(["disallowedTools", "skills", "tools"]);

const agentParts = (
  finding: Finding,
  folder: string,
  at: string,
): Promise<readonly Part[]> => {
  const { place, reading } = finding;
  const path = under(folder, at);
  const file = `The agent file ${written(at)}`;
  return orNotUsed(file, async () => {
    const { fields, body } = pageOf((await reading.text(path)) ?? "");
    const name = nameIn(fields);
    // Claude Code takes a page for an agent only where it says both.
    if (name === null || !fields.some((one) => one.name === "description"))
      return [];
    const who = `The agent ${written(name)}`;
    const isKnown = (one: string): boolean =>
      one === "name" ||
      one === "color" ||
      one === "hooks" ||
      one === "mcpServers" ||
      one === "permissionMode" ||
      Object.hasOwn(AGENT_FIELDS, one);
    const kept = fields.filter((one) => one.name !== null && isKnown(one.name));
    const read = headRead(kept);
    if (read === null) return [notUsed(file, "Its head cannot be read")];
    const hooks = hooksTaken(read.hooks);
    const said = Object.keys(AGENT_FIELDS).filter(
      (field) => !isNone(read[field]),
    );
    const odd = said.filter((field) => !AGENT_FIELDS[field]!(read[field]));
    if (odd.length > 0)
      return [notUsed(`${file} says something odd in`, odd.join(", "))];
    const servers = listOf(read.mcpServers);
    const misread = new Set([
      ...(isNone(read.mcpServers) || Array.isArray(read.mcpServers)
        ? []
        : ["mcpServers"]),
      ...(isNone(read.hooks) || isRecord(read.hooks) ? [] : ["hooks"]),
    ]);
    const agent = {
      ...Object.fromEntries(
        said.map((field) => [
          field,
          LISTS.has(field) ? namesIn(read[field]) : read[field],
        ]),
      ),
      ...(hooks.rows.length === 0 ? {} : { hooks: hooks.hooks }),
      ...(servers.length === 0 ? {} : { mcpServers: servers }),
      prompt: body.trim(),
    };
    const brings = servers.flatMap((one) =>
      isRecord(one) ? Object.entries(one) : [],
    );
    if (brings.some(([server]) => isNamedAsTends(server)))
      return [notUsed(file, "It names a tool server as Tend does")];
    const rows = [
      ...hooks.rows,
      ...brings.flatMap(([server, one]) => serverRows(server, one)),
    ].map((row) => withinIt(who, row));
    const hand: Hand = { gives: "agent", name, agent };
    const commands = [
      ...hooks.commands,
      ...brings.map(([, one]) =>
        commandOf(fieldsOf(one).command, fieldsOf(one).args),
      ),
    ];
    const files = await behind(finding, commands.join(" "));
    return [
      rows.length === 0
        ? plain(hand)
        : {
            kind: "asks",
            hand,
            whole: [
              "agent",
              namedIn(place, path),
              headOf(kept),
              body,
              files.prints,
            ],
            rows: [...rows, ...files.rows.map((row) => withinIt(who, row))],
            acts: "used",
          },
      ...hooks.unknown,
      ...unknownIn(who, fields, (one) => isKnown(one) && !misread.has(one)),
    ];
  });
};

export const agents: Kind = (finding) =>
  eachOf([...finding.levels].reverse(), (folder) => {
    const home = under(folder, ".claude/agents");
    return orNotUsed(written(namedIn(finding.place, home)), async () =>
      eachOf(
        (await finding.reading.tree(home)).filter((at) => at.endsWith(".md")),
        (at) => agentParts(finding, home, at),
      ),
    );
  });
