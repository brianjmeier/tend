import type { CallKind, Gated, GatedCall, Json, Settle } from "tend";

import {
  isFields,
  ONS,
  standing,
  type Decision,
  type Fields,
  type On,
} from "./decisions";
import {
  innerOf,
  isReadOnlyGit,
  namesGitFiles,
  PLANTED,
  plantsProgram,
} from "./git";
import { glob, readings, unquoted, unvouchable } from "./shell";

export type Tiers = {
  readonly allow: readonly string[];
  readonly deny: readonly string[];
  readonly check: readonly string[];
  readonly denyAbsolute: readonly string[];
};

export type Rules = {
  readonly commands: Tiers;
  readonly program: Readonly<Record<CallKind, Tiers>>;
  readonly tools: Tiers;
};

export type Tier = "allow" | "check" | "deny";

export type Classified = { readonly tier: Tier; readonly reason: string };

export type Answered =
  | {
      readonly kind: "ruled";
      readonly ruling: Settle;
      // No decision of the person changes it.
      readonly remember?: false;
    }
  | { readonly kind: "review"; readonly reason: string };

export type Given = {
  readonly rules: readonly Rules[];
  readonly narrow: Rules | null;
  readonly home: string;
  readonly decisions: readonly Decision[];
};

export const UNMATCHED = "No allow, deny or check rule matched.";
export const UNVOUCHED =
  "Substitution, redirection or words only the shell can read: a pattern cannot vouch for it.";
export const UNREAD =
  "The call names what it acts on in a way the rules cannot read.";
export const GIT_FILES =
  "Git's own files: a pattern cannot vouch for a change to them.";
export const WRAPPED =
  "A wrapper whose options the rules cannot read past: a pattern cannot vouch for what it runs.";
export const CHAIN_ALLOWED = "Every link of the chain is allowed.";
export { PLANTED };

const TIER_NAMES = ["allow", "deny", "check", "denyAbsolute"] as const;
const PROGRAM_KINDS: readonly CallKind[] = [
  "edit",
  "read",
  "mcp",
  "web",
  "other",
];
const NO_TIERS: Tiers = { allow: [], deny: [], check: [], denyAbsolute: [] };
const STRICTNESS: Readonly<Record<Tier, number>> = {
  allow: 1,
  check: 2,
  deny: 3,
};

const patterns = (value: Json | undefined): readonly string[] | null =>
  Array.isArray(value) &&
  value.every((pattern) => typeof pattern === "string" && pattern.trim() !== "")
    ? (value as string[])
    : null;

class Malformed extends Error {}

const tiersOf = (value: Json | undefined, at: string): Tiers => {
  if (value === undefined) return NO_TIERS;
  if (!isFields(value))
    throw new Malformed(`${at} must be an object of pattern lists`);
  const stray = Object.keys(value).find(
    (key) => !(TIER_NAMES as readonly string[]).includes(key),
  );
  if (stray !== undefined)
    throw new Malformed(
      `${at} takes allow, deny, check and denyAbsolute, not "${stray}"`,
    );
  const list = (tier: (typeof TIER_NAMES)[number]): readonly string[] => {
    if (value[tier] === undefined) return [];
    const found = patterns(value[tier]);
    if (found === null)
      throw new Malformed(`${at}.${tier} must be a list of patterns`);
    return found;
  };
  return {
    allow: list("allow"),
    deny: list("deny"),
    check: list("check"),
    denyAbsolute: list("denyAbsolute"),
  };
};

const ownLists = (bash: Fields): Fields =>
  Object.fromEntries(
    TIER_NAMES.filter((tier) => bash[tier] !== undefined).map((tier) => [
      tier,
      bash[tier]!,
    ]),
  );

const objectRules = (file: Fields): Rules => {
  const bash = file.bash;
  if (bash !== undefined && !isFields(bash))
    throw new Malformed("bash must be an object of pattern lists");
  const tend = file.tend ?? {};
  if (!isFields(tend)) throw new Malformed("tend must be an object of kinds");
  const stray = Object.keys(tend).find(
    (kind) =>
      kind !== "tend" && !(PROGRAM_KINDS as readonly string[]).includes(kind),
  );
  if (stray !== undefined) throw new Malformed(`tend names no kind "${stray}"`);
  const program = Object.fromEntries(
    PROGRAM_KINDS.map((kind) => [kind, tiersOf(tend[kind], `tend.${kind}`)]),
  ) as Record<CallKind, Tiers>;
  return {
    commands: tiersOf(bash === undefined ? undefined : ownLists(bash), "bash"),
    program,
    tools: tiersOf(tend.tend, "tend.tend"),
  };
};

const ROW_FIELDS = ["kind", "tier", "pattern"];

const NO_RULES: Rules = {
  commands: NO_TIERS,
  program: Object.fromEntries(
    PROGRAM_KINDS.map((kind) => [kind, NO_TIERS]),
  ) as Record<CallKind, Tiers>,
  tools: NO_TIERS,
};

const tiersWith = (
  tiers: Tiers,
  tier: (typeof TIER_NAMES)[number],
  pattern: string,
): Tiers => ({ ...tiers, [tier]: [...tiers[tier], pattern] });

const withRow = (rules: Rules, row: Fields, at: number): Rules => {
  const stray = Object.keys(row).find((key) => !ROW_FIELDS.includes(key));
  if (stray !== undefined)
    throw new Malformed(
      `rule ${at} takes kind, tier and pattern, not "${stray}"`,
    );
  const kind = row.kind as On;
  if (!ONS.includes(kind))
    throw new Malformed(`rule ${at}'s kind is none of ${ONS.join(", ")}`);
  const tier = row.tier as (typeof TIER_NAMES)[number];
  if (!TIER_NAMES.includes(tier))
    throw new Malformed(
      `rule ${at}'s tier is none of ${TIER_NAMES.join(", ")}`,
    );
  const pattern = row.pattern;
  if (typeof pattern !== "string" || pattern.trim() === "")
    throw new Malformed(`rule ${at} needs a pattern`);
  if (kind === "command")
    return { ...rules, commands: tiersWith(rules.commands, tier, pattern) };
  if (kind === "tool")
    return { ...rules, tools: tiersWith(rules.tools, tier, pattern) };
  return {
    ...rules,
    program: {
      ...rules.program,
      [kind]: tiersWith(rules.program[kind], tier, pattern),
    },
  };
};

const joinedTiers = (one: Tiers, other: Tiers): Tiers => ({
  allow: [...one.allow, ...other.allow],
  deny: [...one.deny, ...other.deny],
  check: [...one.check, ...other.check],
  denyAbsolute: [...one.denyAbsolute, ...other.denyAbsolute],
});

const joined = (one: Rules, other: Rules): Rules => ({
  commands: joinedTiers(one.commands, other.commands),
  program: Object.fromEntries(
    PROGRAM_KINDS.map((kind) => [
      kind,
      joinedTiers(one.program[kind], other.program[kind]),
    ]),
  ) as Record<CallKind, Tiers>,
  tools: joinedTiers(one.tools, other.tools),
});

const foundWords = (item: Json): string => {
  if (typeof item === "string") return `the text ${JSON.stringify(item)}`;
  if (typeof item === "number") return `the number ${item}`;
  if (typeof item === "boolean") return `the word ${item}`;
  if (Array.isArray(item)) return "a list";
  return "empty";
};

const isRow = (item: Fields): boolean =>
  Object.keys(item).some((key) => ROW_FIELDS.includes(key));

const withItem = (rules: Rules, item: Json, at: number): Rules => {
  if (!isFields(item))
    throw new Malformed(
      `rule ${at} is ${foundWords(item)}, and a rule is an object of kind, tier and pattern`,
    );
  return isRow(item)
    ? withRow(rules, item, at)
    : joined(rules, objectRules(item));
};

export const decodeRules = (file: Json): Rules | string => {
  try {
    if (Array.isArray(file))
      return file.reduce<Rules>(
        (rules, item, index) => withItem(rules, item, index + 1),
        NO_RULES,
      );
    if (!isFields(file))
      throw new Malformed("The rules must be a list of rules.");
    return objectRules(file);
  } catch (error) {
    if (error instanceof Malformed) return error.message;
    throw error;
  }
};

const rowsOf = (kind: On, tiers: Tiers): readonly Json[] =>
  TIER_NAMES.flatMap((tier) =>
    tiers[tier].map((pattern) => ({ kind, tier, pattern })),
  );

export const olderRows = (kept: Json): readonly Json[] => {
  if (isFields(kept) && isRow(kept)) return [kept];
  const rules = isFields(kept) ? decodeRules(kept) : "not an object";
  if (typeof rules === "string") return [kept];
  return [
    ...rowsOf("command", rules.commands),
    ...PROGRAM_KINDS.flatMap((kind) => rowsOf(kind, rules.program[kind])),
    ...rowsOf("tool", rules.tools),
  ];
};

export const rulesRefusal = (value: Json): string | null => {
  const rules = decodeRules(value);
  return typeof rules === "string" ? rules : null;
};

/** Each rule but one that clearly allows. Safety refuses every call while one of them cannot be read. */
export const holdsBack = (rule: Json): boolean =>
  !isFields(rule) || rule.tier !== "allow" || rulesRefusal([rule]) !== null;

export const narrowing = (file: Json): Rules | null => {
  if (!isFields(file)) return null;
  const bash = file.bash ?? {};
  if (!isFields(bash)) return null;
  const list = (key: string): readonly string[] | null =>
    bash[key] === undefined ? [] : patterns(bash[key]);
  const [allow, branches, deny, check, denyAbsolute] = [
    "allow",
    "pushAllowBranches",
    "deny",
    "check",
    "denyAbsolute",
  ].map(list);
  if (
    allow === null ||
    branches === null ||
    deny === null ||
    check === null ||
    denyAbsolute === null
  )
    return null;
  const none = Object.fromEntries(
    PROGRAM_KINDS.map((kind) => [kind, NO_TIERS]),
  ) as Record<CallKind, Tiers>;
  return {
    commands: {
      allow: [],
      deny: deny ?? [],
      check: check ?? [],
      denyAbsolute: denyAbsolute ?? [],
    },
    program: none,
    tools: NO_TIERS,
  };
};

const said = (tier: Tier, reason: string): Classified => ({ tier, reason });

const unmatched = said("check", UNMATCHED);

const matches = (
  pattern: string,
  subject: string,
  cwd: string | null,
  home: string,
): boolean => {
  if (pattern.includes("{cwd}") && cwd === null) return false;
  const rooted = pattern.startsWith("~/")
    ? `${home}${pattern.slice(1)}`
    : pattern;
  return glob(cwd === null ? rooted : rooted.replaceAll("{cwd}", cwd), subject);
};

const specificity = (pattern: string): number =>
  pattern.replace(/\*/g, "").length + (pattern.includes("*") ? 0 : 10_000);

const absoluteOf = (
  tiers: Tiers,
  subject: string,
  cwd: string | null,
  home: string,
): Classified | null => {
  const absolute = tiers.denyAbsolute.find((pattern) =>
    matches(pattern, subject, cwd, home),
  );
  return absolute === undefined
    ? null
    : said("deny", `Matched absolute deny ${absolute}`);
};

const matchOf = (
  tiers: Tiers,
  subject: string,
  cwd: string | null,
  home: string,
): Classified | null => {
  const absolute = absoluteOf(tiers, subject, cwd, home);
  if (absolute !== null) return absolute;
  const found = (["allow", "deny", "check"] as const).flatMap((tier) =>
    tiers[tier]
      .filter((pattern) => matches(pattern, subject, cwd, home))
      .map((pattern) => ({ tier, pattern, score: specificity(pattern) })),
  );
  const [best] = found.sort(
    (a, b) => b.score - a.score || STRICTNESS[b.tier] - STRICTNESS[a.tier],
  );
  return best === undefined ? null : said(best.tier, `Matched ${best.pattern}`);
};

const stricter = (
  shared: Classified | null,
  narrow: Classified | null,
): Classified | null => {
  if (narrow === null || narrow.tier === "allow") return shared;
  if (shared === null) return narrow;
  return STRICTNESS[narrow.tier] > STRICTNESS[shared.tier] ? narrow : shared;
};

const layered = (
  layers: readonly Rules[],
  judged: (rules: Rules) => Classified | null,
): Classified | null =>
  layers.reduce<Classified | null>(
    (above, layer) =>
      above === null ? judged(layer) : stricter(above, judged(layer)),
    null,
  );

type Grant = { readonly says: string; readonly pattern: string };

type Granted = {
  readonly allow: readonly Grant[];
  readonly refuse: readonly Grant[];
  readonly readOnlyGit: string | null;
};

const NOTHING_GRANTED: Granted = { allow: [], refuse: [], readOnlyGit: null };

const decided = (says: string): string => `Decision "${says}"`;

const grantOf = (
  grants: readonly Grant[],
  tier: Tier,
  subject: string,
  cwd: string | null,
  home: string,
): Classified | null => {
  const [best] = grants
    .filter((grant) => matches(grant.pattern, subject, cwd, home))
    .sort((a, b) => specificity(b.pattern) - specificity(a.pattern));
  return best === undefined
    ? null
    : said(tier, `${decided(best.says)}: Matched ${best.pattern}`);
};

const onOf = (gated: Gated): On => {
  if (gated.kind === "command") return "command";
  if (gated.kind === "tool") return "tool";
  return gated.callKind;
};

const grantedBy = (decisions: readonly Decision[], on: On): Granted => {
  const of = (kind: "allow" | "refuse"): Grant[] =>
    decisions.flatMap(({ says, grants }) =>
      grants.kind === kind && grants.on === on
        ? [{ says, pattern: grants.pattern }]
        : [],
    );
  const git = decisions.find(({ grants }) => grants.kind === "readOnlyGit");
  return {
    allow: of("allow"),
    refuse: of("refuse"),
    readOnlyGit: on === "command" && git !== undefined ? git.says : null,
  };
};

const granting = (
  verdict: Classified | null,
  granted: Granted,
  subject: string,
  cwd: string | null,
  home: string,
): Classified | null => {
  const refused = stricter(
    verdict,
    grantOf(granted.refuse, "deny", subject, cwd, home),
  );
  if (refused !== null && refused.tier !== "check") return refused;
  return grantOf(granted.allow, "allow", subject, cwd, home) ?? refused;
};

type Link = {
  readonly rules: readonly Rules[];
  readonly narrow: Rules | null;
  readonly granted: Granted;
  readonly cwd: string;
  readonly home: string;
  readonly alone: boolean;
};

const guarded = (
  verdict: Classified,
  link: string,
  cwd: string,
): Classified => {
  if (verdict.tier !== "allow") return verdict;
  if (namesGitFiles(link) || namesGitFiles(cwd))
    return said("check", GIT_FILES);
  if (plantsProgram(link)) return said("check", PLANTED);
  return unvouchable(link) ? said("check", UNVOUCHED) : verdict;
};

const throughInner = (
  ruled: Classified,
  found: readonly string[],
  on: Link,
): Classified => {
  const within = { ...on, alone: on.alone && found.length === 1 };
  return found.reduce<Classified>(
    (verdict, link) => stricter(verdict, linkVerdict(link, within)) ?? verdict,
    ruled,
  );
};

const linkVerdict = (link: string, on: Link): Classified => {
  const { rules, narrow, granted, cwd, home } = on;
  const judged = (tiers: Tiers): Classified | null =>
    stricter(
      matchOf(tiers, link, cwd, home),
      matchOf(tiers, unquoted(link), cwd, home),
    );
  const own =
    grantOf(granted.refuse, "deny", unquoted(link), cwd, home) ??
    granting(
      stricter(
        layered(rules, (layer) => judged(layer.commands)),
        narrow === null ? null : judged(narrow.commands),
      ),
      granted,
      link,
      cwd,
      home,
    );
  const readOnly =
    own === null &&
    granted.readOnlyGit !== null &&
    on.alone &&
    isReadOnlyGit(link);
  const ruled = readOnly
    ? said("allow", `${decided(granted.readOnlyGit)}: read-only git`)
    : (own ?? unmatched);
  const inner = innerOf(link);
  if (inner.kind === "unread")
    return guarded(
      ruled.tier === "allow" ? said("check", WRAPPED) : ruled,
      link,
      cwd,
    );
  const withInner =
    inner.kind === "inner" ? throughInner(ruled, inner.links, on) : ruled;
  return guarded(withInner, link, cwd);
};

const chainVerdict = (
  chain: readonly string[],
  on: Omit<Link, "alone">,
): Classified => {
  const verdicts = chain.map((link) => ({
    link,
    verdict: linkVerdict(link, { ...on, alone: chain.length === 1 }),
  }));
  const denied = verdicts.find(({ verdict }) => verdict.tier === "deny");
  if (denied !== undefined)
    return chain.length > 1
      ? said("deny", `${denied.verdict.reason} (segment: ${denied.link})`)
      : denied.verdict;
  const checked = verdicts.find(({ verdict }) => verdict.tier === "check");
  if (checked !== undefined) return checked.verdict;
  return chain.length > 1 ? said("allow", CHAIN_ALLOWED) : verdicts[0]!.verdict;
};

const commandVerdict = (line: string, on: Omit<Link, "alone">): Classified =>
  readings(line)
    .map((chain) => chainVerdict(chain, on))
    .reduce((strictest, verdict) =>
      STRICTNESS[verdict.tier] > STRICTNESS[strictest.tier]
        ? verdict
        : strictest,
    );

export const landing = (
  path: string,
  cwd: string,
  home: string,
): string | null => {
  const named = ((): string | null => {
    if (path === "~") return home;
    if (path.startsWith("~/")) return `${home}/${path.slice(2)}`;
    if (path.startsWith("~")) return null;
    return path.startsWith("/") ? path : `${cwd}/${path}`;
  })();
  if (named === null) return null;
  const parts = named.split("/").reduce<string[]>((kept, part) => {
    if (part === "..") return kept.slice(0, -1);
    if (part === "" || part === ".") return kept;
    return [...kept, part];
  }, []);
  return `/${parts.join("/")}`;
};

const settled = (verdict: Classified | null): Classified =>
  verdict ?? unmatched;

const toolSubject = (
  gated: Extract<Gated, { readonly kind: "tool" }>,
): string => `${gated.call} ${JSON.stringify(gated.input)}`;

const programSubject = (
  gated: Extract<Gated, { readonly kind: "program" }>,
  home: string,
): string | null =>
  (gated.callKind === "edit" || gated.callKind === "read") &&
  gated.subject !== null
    ? landing(gated.subject, gated.cwd, home)
    : gated.subject;

export type Subject = { readonly on: On; readonly subject: string };

export const subjectOf = (gated: Gated, home: string): Subject | null => {
  if (gated.kind === "command") return { on: "command", subject: gated.line };
  if (gated.kind === "tool") return { on: "tool", subject: toolSubject(gated) };
  const subject = programSubject(gated, home);
  return subject === null ? null : { on: gated.callKind, subject };
};

const judge = (
  call: GatedCall,
  rules: readonly Rules[],
  narrow: Rules | null,
  home: string,
  granted: Granted,
): Classified => {
  const gated = call.gated;
  if (gated.kind === "command")
    return commandVerdict(gated.line, {
      rules,
      narrow,
      granted,
      cwd: gated.cwd,
      home,
    });
  if (gated.kind === "tool") {
    const subject = toolSubject(gated);
    return settled(
      granting(
        layered(rules, (layer) => matchOf(layer.tools, subject, null, home)),
        granted,
        subject,
        null,
        home,
      ),
    );
  }
  const subject = programSubject(gated, home);
  if (subject === null) return said("check", UNREAD);
  const verdict = settled(
    granting(
      layered(rules, (layer) =>
        matchOf(layer.program[gated.callKind], subject, gated.cwd, home),
      ),
      granted,
      subject,
      gated.cwd,
      home,
    ),
  );
  return gated.callKind === "edit" &&
    verdict.tier === "allow" &&
    namesGitFiles(subject)
    ? said("check", GIT_FILES)
    : verdict;
};

export const classify = (
  call: GatedCall,
  rules: Rules,
  narrow: Rules | null,
  home: string,
): Classified => judge(call, [rules], narrow, home, NOTHING_GRANTED);

const onlyAbsolute = (rules: Rules): Rules => {
  const only = ({ denyAbsolute }: Tiers): Tiers => ({
    ...NO_TIERS,
    denyAbsolute,
  });
  return {
    commands: only(rules.commands),
    program: Object.fromEntries(
      PROGRAM_KINDS.map((kind) => [kind, only(rules.program[kind])]),
    ) as Record<CallKind, Tiers>,
    tools: only(rules.tools),
  };
};

const alwaysRefused = (call: GatedCall, given: Given): boolean =>
  judge(
    call,
    given.rules.map(onlyAbsolute),
    given.narrow === null ? null : onlyAbsolute(given.narrow),
    given.home,
    NOTHING_GRANTED,
  ).tier === "deny";

export const ruleOn = (call: GatedCall, given: Given): Answered => {
  const granted = grantedBy(standing(given.decisions, call), onOf(call.gated));
  const verdict = judge(call, given.rules, given.narrow, given.home, granted);
  if (verdict.tier === "allow")
    return {
      kind: "ruled",
      ruling: { kind: "allow", reason: verdict.reason, words: null },
    };
  if (verdict.tier === "deny")
    return {
      kind: "ruled",
      ruling: { kind: "refuse", reason: verdict.reason },
      ...(alwaysRefused(call, given) ? { remember: false as const } : {}),
    };
  return { kind: "review", reason: verdict.reason };
};
