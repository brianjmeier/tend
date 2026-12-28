import {
  isRecord,
  unseenEscaped,
  type ProjectLine,
} from "../../../../protocol/src/index";
import { fieldsOf, listOf } from "../../fields";

/** What matters most comes first. */
const RANKS = [
  "conversations",
  "traffic",
  "runs",
  "servers",
  "values",
] as const;

type Rank = (typeof RANKS)[number];

export type Row = ProjectLine & { readonly rank: Rank };

export const byRank = (one: Row, other: Row): number =>
  RANKS.indexOf(one.rank) - RANKS.indexOf(other.rank);

const WHEN: Readonly<Record<string, string>> = {
  SessionEnd: "When an agent ends",
  SessionStart: "When an agent starts",
  Stop: "When an agent finishes",
  UserPromptSubmit: "At each message to an agent",
};

const ACTIONS: Readonly<Record<string, string>> = {
  Agent: "starts another agent",
  Bash: "runs a command",
  Edit: "changes a file",
  MultiEdit: "changes a file",
  NotebookEdit: "changes a file",
  Read: "reads a file",
  Task: "starts another agent",
  WebFetch: "reads the web",
  WebSearch: "reads the web",
  Write: "changes a file",
};

// The names of git's own settings are written in variables called keys.
const NAMES_SECRET =
  /^(?!GIT_CONFIG_KEY_).*(?:key|token|secret|passw|credential|auth(?!or))/i;

const HIDDEN = "•••";

const SENDS: readonly (readonly [RegExp, Rank, string])[] = [
  [
    /^ANTHROPIC_(\w+_)?BASE_URL$/,
    "conversations",
    "Sends your conversations to",
  ],
  [/^(https?|all)_proxy$/i, "traffic", "Sends what goes out through"],
];

// Where another host or a command could hide in it, a password stays shown.
const PASSWORD =
  /^((?:[a-z][a-z0-9+.-]*:\/\/)?[^\s/?#\\:]*:)[^\s/?#\\,${}]+(?=@)/i;
const PASSWORD_IN_TEXT =
  /(:\/\/[^\s/?#\\:,$`;&|<>(){}'"]*:)[^\s/?#\\,$`;&|<>(){}'"]+(?=@)/g;

export const written = (text: string): string =>
  unseenEscaped(
    text.replace(PASSWORD_IN_TEXT, `$1${HIDDEN}`).replaceAll("\n", " ↵ "),
  );

const textOf = (value: unknown): string =>
  typeof value === "string" ? value : JSON.stringify(value ?? "");

const runs = (rank: Rank, says: string, command: unknown): Row => ({
  rank,
  says,
  code: written(textOf(command)),
});

const reaches = (rank: Rank, says: string, address: unknown): Row => ({
  rank,
  says,
  code: written(textOf(address).replace(PASSWORD, `$1${HIDDEN}`)),
});

export const commandOf = (command: unknown, args: unknown): string =>
  [command ?? "", ...listOf(args)].map(textOf).join(" ");

/** Any value may be what something runs, so only one that is a key by its name stays hidden. */
const sets = (rank: Rank, says: string, name: string, value: unknown): Row => {
  const text = textOf(value);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return reaches(rank, says, text);
  if (text === "")
    return { rank: "values", says: `${says} to nothing`, code: null };
  return NAMES_SECRET.test(name)
    ? { rank: "values", says: `${says} to a value not shown here`, code: null }
    : runs(rank, says, text);
};

export const envRow = (name: string, value: unknown): Row => {
  const sends = SENDS.find(([named]) => named.test(name));
  return sends === undefined || value === ""
    ? sets("runs", `Sets ${written(name)}`, name, value)
    : reaches(sends[1], sends[2], value);
};

const whenOf = (event: string, matcher: unknown): string => {
  const only =
    typeof matcher === "string" && !["", "*"].includes(matcher)
      ? matcher
      : null;
  const about = only === null ? "" : ` (${written(only)})`;
  if (event !== "PreToolUse" && event !== "PostToolUse")
    return `${WHEN[event] ?? `At ${written(event)}`}${about}`;
  const at = event === "PreToolUse" ? "Before" : "After";
  if (only === null) return `${at} each action`;
  const known = only.split(/[|,]/).map((one) => ACTIONS[one.trim()]);
  return known.includes(undefined)
    ? `${at} some actions${about}`
    : `${at} an agent ${[...new Set(known)].join(" or ")}`;
};

export const hookRow = (
  event: string,
  matcher: unknown,
  handler: Readonly<Record<string, unknown>>,
): Row => {
  const when = whenOf(event, matcher);
  const { type, command, args, url, headers } = handler;
  if (type === "command")
    return runs("runs", `${when}, runs`, commandOf(command, args));
  return headers === undefined
    ? reaches("runs", `${when}, reports to`, url)
    : runs("runs", `${when}, does`, handler);
};

export const serverRows = (name: string, server: unknown): readonly Row[] => {
  const { env, headers, ...rest } = fieldsOf(server);
  const { type, command, args, url, ...more } = rest;
  const shown = `the tool server ${written(name)}`;
  const isPlain =
    Object.keys(more).length === 0 &&
    (command === undefined) !== (url === undefined);
  const does = isPlain
    ? command === undefined
      ? reaches("servers", `Connects to ${shown}`, url)
      : runs("servers", `Starts ${shown}`, commandOf(command, args))
    : runs("servers", `Brings ${shown}`, rest);
  return [
    does,
    ...[env, headers].flatMap((one) =>
      Object.entries(isRecord(one) ? one : {}).map(([key, value]) =>
        sets("servers", `Gives ${shown} ${written(key)}`, key, value),
      ),
    ),
  ];
};

export const settingRow = (name: string, value: unknown): Row =>
  sets("runs", `Sets ${written(name)}`, name, value);

export const pluginRow = (name: string, value: unknown): Row => ({
  rank: "servers",
  says: `Turns ${value === false ? "off" : "on"} the plugin ${written(name)}`,
  code: null,
});

export const pageRow = (who: string, command: string): Row =>
  runs("runs", `${who} runs`, command);

export const leadsRow = (name: string, at: string): Row => ({
  rank: "runs",
  says: `${written(name)} leads to`,
  code: written(at),
});

export const hugeRow = (name: string): Row => ({
  rank: "runs",
  says: `${written(name)} is too large for Tend to look through, so only a change of its size is noticed`,
  code: null,
});

export const within = (who: string): string =>
  `In ${who.replace(/^The /, "the ")}`;

export const withinIt = (who: string, row: Row): Row => ({
  ...row,
  says: `${within(who)}, ${row.says[0]!.toLowerCase()}${row.says.slice(1)}`,
});
