import { isRecord, type Gated, type Json } from "tend";

import { links, unquoted, wordsOf } from "../safety-rules/shell";

const SILENCES = /^(?:ack|acknowledge|resolve|escalate|snooze|silence|reopen)$/;

const CHANGES =
  /^(?:create|update|remove|delete|post|put|add|set|edit|change|patch|pause|disable|enable|cancel|ungroup)$/;

const PAGED = /^(?:incidents?|alerts?|pages?)$/;

const PAGES =
  /^(?:incidents?|alerts?|monitors?|heartbeats?|holidays?|maintenances?|escalations?|calls?|oncalls?|severity|severities)$/;

const BETTER_STACK = /better[\s_.-]?(?:stack|uptime)/i;

export const wordsIn = (name: string): readonly string[] =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/);

const isComment = (words: readonly string[]): boolean =>
  words.some((word) => /^comments?$/.test(word));

/** Whether a tool of this name silences a page, whatever its server is called. */
const toolSilences = (name: string): boolean => {
  const words = wordsIn(name);
  const has = (one: RegExp): boolean => words.some((word) => one.test(word));
  if (isComment(words)) return false;
  if (has(SILENCES)) return has(PAGED) || BETTER_STACK.test(name);
  return has(CHANGES) && has(PAGES);
};

const SILENCING = "(?:ack|acknowledge|resolve|escalate|snooze|silence|reopen)";

const ADDRESS = new RegExp(
  `/incidents?/[^\\n]{1,120}?/${SILENCING}(?![A-Za-z0-9_-])`,
  "i",
);

const HOST = "(?:(?:incidents|uptime|api)\\.)?better(?:stack|uptime)\\.com";

const RECORDS =
  "/v\\d+/(?:incidents|monitors|heartbeats|on-call|escalation-policies|policies|holiday|team-maintenance|maintenance)";

const TARGET = new RegExp(
  `^(?:--?[\\w-]+=)?(?:https?://)?(?:${HOST}(?:[:/?]|$)|[^\\s{}]*${RECORDS})`,
  "i",
);

const WRITES = /^(?:POST|PUT|PATCH|DELETE)$/i;

const WRITE_FLAGS =
  /^(?:-[a-zA-Z]*X(?:POST|PUT|PATCH|DELETE)|--(?:request|method)=(?:POST|PUT|PATCH|DELETE)|--(?:json|form|upload-file|post-data|post-file|body-data|body-file)(?:=.*)?)$/i;

const READS = /^(?:GET|HEAD|OPTIONS)$/i;

const METHOD_FLAGS = /^(?:-[a-zA-Z]*X|--request|--method)$/;

const DATA_FLAGS = /^(?:-[a-zA-Z]*d(?:@.*)?|--data(?:-[a-z]+)?(?:=.*)?|-[FT])$/;

const GETS = /^(?:-[a-zA-Z]*G[a-zA-Z]*|--get)$/;

const SENDER = /(?:^|\/)(?:curl|wget|https?|xh|httpie)$/;

const wordsOfLink = (link: string): readonly string[] =>
  wordsOf(link).map(unquoted);

/** Whether a command sends a change over the web, whatever it is sent to. */
const isChange = (words: readonly string[]): boolean =>
  words.some(
    (word, at) =>
      WRITES.test(word) ||
      WRITE_FLAGS.test(word) ||
      (METHOD_FLAGS.test(word) && !READS.test(words[at + 1] ?? "")),
  ) ||
  (words.some((word) => DATA_FLAGS.test(word)) &&
    !words.some((word) => GETS.test(word)));

const sendsChange = (link: string): boolean => {
  const words = wordsOfLink(link);
  return words.some((word) => TARGET.test(word)) && isChange(words);
};

const ELSEWHERE = new RegExp(
  `^(?:--?[\\w-]+=)?https?://(?!${HOST}(?:[:/?]|$))[A-Za-z0-9]`,
  "i",
);

/** Whether a command sends a change to an address it holds in a variable. */
const sendsChangeSomewhere = (link: string): boolean => {
  const words = wordsOfLink(link);
  return (
    words.some((word) => SENDER.test(word)) &&
    words.some((word) => word.includes("$")) &&
    !words.some((word) => ELSEWHERE.test(word)) &&
    isChange(words)
  );
};

const VERB_PATH = new RegExp(`/${SILENCING}(?![A-Za-z0-9_-])`, "i");

const RECORD = new RegExp(
  `(?:incidents|uptime|api)\\.better(?:stack|uptime)\\.com|${RECORDS}`,
  "i",
);

const CODE_CHANGES =
  /\.(?:post|put|patch|delete)\s*\(|["'`](?:POST|PUT|PATCH|DELETE)["'`\\]/i;

const COMMAND_LINE = /(?:^|[\s;&|(/])better-?stack((?:\s+[\w=:.,/@-]+){1,8})/gi;

const ON_ITS_NUMBER = new RegExp(
  `(?:^|\\s)incidents?\\s+${SILENCING}\\s+\\S*\\d`,
  "i",
);

const commandLineChanges = (text: string): boolean =>
  ON_ITS_NUMBER.test(text) ||
  [...text.matchAll(COMMAND_LINE)].some(([, said]) => {
    const words = said!.toLowerCase().trim().split(/\s+/);
    return (
      !isComment(words.flatMap(wordsIn)) &&
      words.some((word) => SILENCES.test(word) || CHANGES.test(word))
    );
  });

const TOOL_NAMES = /(?:mcp__|better[-_]?(?:stack|uptime))[\w.-]*/gi;

const decoded = (text: string): string =>
  text.replace(/%([2-7][0-9a-f])/gi, (_, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );

/** Whether text that is run, or that a file keeps to be run, silences a page. */
const codeSilences = (text: string): boolean => {
  const whole = text.replaceAll("\\\n", "");
  const plain = decoded(unquoted(whole));
  const commands = links(whole);
  return (
    ADDRESS.test(plain) ||
    (RECORD.test(plain) &&
      (VERB_PATH.test(plain) ||
        CODE_CHANGES.test(text) ||
        commands.some(sendsChangeSomewhere))) ||
    commandLineChanges(plain) ||
    commands.some(sendsChange) ||
    (plain.match(TOOL_NAMES) ?? []).some(toolSilences)
  );
};

const LOOKS = new Set(
  "cat cd cut echo egrep fgrep git grep head jq less ls printf rg sort tail uniq wc".split(
    " ",
  ),
);

const RUNS_MORE = /[>`]|\$\(|<\(/;

const onlyLooks = (line: string): boolean =>
  !RUNS_MORE.test(line) &&
  links(line).every((link) => LOOKS.has(unquoted(wordsOf(link)[0] ?? "")));

const RUN_FIELDS =
  /^(?:command|commandline|cmd|line|script|code|expression|function|url|uri|href|endpoint|path|method|args|argv)$/i;

const isAddress = (text: string): boolean =>
  /^\s*https?:\/\/\S+\s*$/.test(text);

const runIn = (input: Json, everything: boolean): readonly string[] => {
  if (typeof input === "string")
    return everything || isAddress(input) ? [input] : [];
  if (Array.isArray(input))
    return input.flatMap((one: Json) => runIn(one, everything));
  if (!isRecord(input)) return [];
  return Object.entries(input as { readonly [field: string]: Json }).flatMap(
    ([field, value]) => runIn(value, everything || RUN_FIELDS.test(field)),
  );
};

const STRING_OR_SPACE = /"(?:[^"\\]|\\.)*"|\s+/g;

/** What a call's arguments hold when they come as text, or the text itself when it does not read, or says one field twice. */
const parsed = (text: Json): Json => {
  if (typeof text !== "string") return text;
  try {
    const read = JSON.parse(text) as Json;
    const plain = text.replace(STRING_OR_SPACE, (one) =>
      one.startsWith('"') ? JSON.stringify(JSON.parse(one)) : "",
    );
    return plain === JSON.stringify(read) ? read : text;
  } catch {
    return text;
  }
};

const fieldOf = (input: Json, field: string): Json =>
  isRecord(input) ? ((input[field] as Json | undefined) ?? null) : null;

export type NamedCall = { readonly name: string; readonly input: Json };

/** The tool a call reaches, by its server's name for it, or null for a command, a file or a web address. */
export const namedCall = (gated: Gated): NamedCall | null => {
  if (gated.kind === "command") return null;
  if (gated.kind === "tool")
    return gated.call === "mcp_proxy.call"
      ? {
          name: String(fieldOf(gated.input, "target")),
          input: parsed(fieldOf(gated.input, "arguments")),
        }
      : { name: gated.call, input: gated.input };
  const named = fieldOf(gated.input, "ToolName");
  if (typeof named === "string")
    return {
      name: `${String(fieldOf(gated.input, "ServerName"))}.${named}`,
      input: parsed(fieldOf(gated.input, "Arguments")),
    };
  return gated.callKind === "mcp" || gated.callKind === "other"
    ? { name: gated.tool, input: gated.input }
    : null;
};

/** The texts of a call that run, or that a file keeps to be run, as one for what is said in two places. */
export const textsOf = (gated: Gated): readonly string[] => {
  if (gated.kind === "command")
    return onlyLooks(gated.line) ? [] : [gated.line];
  if (gated.kind === "program" && gated.callKind === "read") return [];
  if (gated.kind === "tool" && gated.onlyReads) return [];
  const isEdit = gated.kind === "program" && gated.callKind === "edit";
  const input = namedCall(gated)?.input ?? gated.input;
  const found = [
    ...runIn(input, isEdit || typeof input === "string"),
    ...(gated.kind === "program" && gated.callKind === "web"
      ? [gated.subject ?? ""]
      : []),
  ];
  return found.length < 2 ? found : [...found, found.join("\n")];
};

const sendsBySaying = (texts: readonly string[]): boolean =>
  texts.some((one) => WRITES.test(one.trim())) &&
  texts.some((one) => TARGET.test(one.trim()));

export const silences = (gated: Gated): boolean => {
  const call = namedCall(gated);
  if (call !== null && toolSilences(call.name)) return true;
  const texts = textsOf(gated);
  return texts.some(codeSilences) || sendsBySaying(texts);
};

export const NEVER_SILENCED =
  "a Tendy On-call started never acknowledges, resolves, escalates or snoozes an incident, nor changes what pages the person: the page would stop, and they might never learn of it. Leave it to them, and say in the incident's Slack thread that it waits for them";

export const STAYS_INSIDE =
  "On-call keeps the Tendies in a garden it started from silencing a page, on its own machine alone, so a Tendy there starts others inside its own garden and here, and moves none out: name your own id as the parent, or the place inside, with machine null";

/** Whether a call puts a Tendy where On-call no longer knows it came from it. */
const leaves = (gated: Gated, by: string, here: string): boolean => {
  if (gated.kind !== "tool") return false;
  const said = (field: string): Json => fieldOf(gated.input, field);
  if (gated.call === "garden.start")
    return (
      said("parent") !== by ||
      (said("machine") !== null && said("machine") !== here)
    );
  if (gated.call === "garden.fork" || gated.call === "garden.draft")
    return said("place") !== "inside";
  return gated.call === "garden.move";
};

/** Why a call of a Tendy in a garden On-call started is refused, or null when it is not. */
export const refusalFor = (
  gated: Gated,
  by: string,
  here: string,
): string | null => {
  if (silences(gated)) return NEVER_SILENCED;
  return leaves(gated, by, here) ? STAYS_INSIDE : null;
};
