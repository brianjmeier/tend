import {
  type At,
  type CallKind,
  type GatedCall,
  type Json,
  type RoleId,
} from "tend";

export type On = "command" | "tool" | CallKind;

export const ONS: readonly On[] = [
  "command",
  "tool",
  "edit",
  "read",
  "mcp",
  "web",
  "other",
];

const ON_WORDS: Readonly<Record<On, string>> = {
  command: "Commands",
  tool: "Tend's tools",
  edit: "File edits",
  read: "File reads",
  mcp: "MCP tools",
  web: "Web requests",
  other: "Other calls",
};

export const ON_OPTIONS = ONS.map((on) => ({ value: on, words: ON_WORDS[on] }));

export type Grants =
  | {
      readonly kind: "allow" | "refuse";
      readonly on: On;
      readonly pattern: string;
    }
  | { readonly kind: "readOnlyGit" };

export type Until =
  { readonly kind: "at"; readonly at: At } | { readonly kind: "never" };

export type Decision = {
  readonly says: string;
  readonly grants: Grants;
  readonly role: RoleId | null;
  readonly until: Until;
};

export const UNTIL_OPTIONS = [
  { value: "at", words: "Ends at a set time" },
  { value: "never", words: "Does not end, until you remove it" },
];

const NEEDS_TIME =
  "choose the time it ends, or that it does not end until you remove it";

const NO_END = "choose when it ends: at a set time, or not until you remove it";

export type Read = {
  readonly decisions: readonly Decision[];
  readonly skipped: readonly string[];
};

export type Fields = { readonly [field: string]: Json };

export const isFields = (value: Json | undefined): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: Json | undefined): value is string =>
  typeof value === "string" && value.trim() !== "";

const isStamp = (value: Json | undefined): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

const grantsOf = (value: Json | undefined): Grants | string => {
  if (!isFields(value)) return "grants is not an object";
  if (value.kind === "readOnlyGit") return { kind: "readOnlyGit" };
  if (value.kind !== "allow" && value.kind !== "refuse")
    return "grants.kind is none of allow, refuse, readOnlyGit";
  if (!ONS.includes(value.on as On))
    return `grants.on is none of ${ONS.join(", ")}`;
  if (!isText(value.pattern)) return "grants.pattern needs a pattern";
  return { kind: value.kind, on: value.on as On, pattern: value.pattern };
};

const untilOf = (value: Json | undefined): Until | string => {
  if (isStamp(value)) return { kind: "at", at: value };
  if (!isFields(value)) return NEEDS_TIME;
  if (value.kind === "never") return { kind: "never" };
  if (value.kind !== "at") return NO_END;
  return isStamp(value.at) ? { kind: "at", at: value.at } : NEEDS_TIME;
};

const decisionOf = (value: Json): Decision | string => {
  if (!isFields(value)) return "it is not an object";
  if (!isText(value.says)) return "says needs words";
  const until = untilOf(value.until);
  if (typeof until === "string") return until;
  if (value.role !== null && !isText(value.role))
    return "role is neither a role's id nor null";
  const grants = grantsOf(value.grants);
  if (typeof grants === "string") return grants;
  return { says: value.says, grants, role: value.role as RoleId | null, until };
};

/** Each decision but one that clearly allows. */
export const decidesAgainst = (value: Json): boolean => {
  const decision = decisionOf(value);
  return typeof decision === "string" || decision.grants.kind === "refuse";
};

const named = (value: Json, at: number): string =>
  isFields(value) && isText(value.says)
    ? `"${value.says}" (item ${at + 1})`
    : `item ${at + 1}`;

export const decisionsRefusal = (value: Json): string | null => {
  if (!Array.isArray(value)) return "the decisions must be a list";
  const refusals = value.flatMap((item: Json, at: number) => {
    const decision = decisionOf(item);
    return typeof decision === "string"
      ? [`${named(item, at)} is not a decision: ${decision}`]
      : [];
  });
  return refusals[0] ?? null;
};

export const readDecisions = (items: readonly Json[]): Read => {
  const decisions: Decision[] = [];
  const skipped: string[] = [];
  items.forEach((value, at) => {
    const decision = decisionOf(value);
    if (typeof decision === "string")
      skipped.push(`${named(value, at)} is skipped: ${decision}`);
    else decisions.push(decision);
  });
  return { decisions, skipped };
};

export const inForce = (decision: Decision, at: At): boolean =>
  decision.until.kind === "never" ||
  Date.parse(decision.until.at) > Date.parse(at);

export const covers = (decision: Decision, call: GatedCall): boolean =>
  inForce(decision, call.at) &&
  (decision.role === null || decision.role === call.caller.role);

export const standing = (
  decisions: readonly Decision[],
  call: GatedCall,
): readonly Decision[] =>
  decisions.filter((decision) => covers(decision, call));
