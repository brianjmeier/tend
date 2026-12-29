import { isRecord, type Json } from "tend";

import {
  limitId,
  QUEUE,
  SETTINGS,
} from "../../../../packages/tend/src/leases/kinds";

export type RenamedTool = { readonly from: string; readonly to: string };

export type RenamedToolkit = RenamedTool & {
  readonly was: string;
  readonly now: string;
};

/** What a call is named now that a role, a Tendy or a kept value may still name as it was. */
export const RENAMED_TOOLKITS: readonly RenamedToolkit[] = [
  {
    from: "review-loop",
    to: "build-and-land",
    was: "Review loop",
    now: "Build and land",
  },
];

export const RENAMED_TOOLS: readonly RenamedTool[] = [
  { from: "garden.startOnce", to: "garden.start" },
];

/** Each limit of a machine by the id it had while a garden could hold it. */
const RENAMED_SETTINGS: ReadonlyMap<string, string> = new Map([
  ...SETTINGS.filter(
    ({ id }) => id !== QUEUE && !id.startsWith("resources.agents."),
  ).map(({ id }) => [id.replace("resources.", ""), id] as const),
  ["commands.held", QUEUE],
  ["models.release", limitId("agents", "idleLimit")],
]);

export const settingNow = (id: string): string | null =>
  RENAMED_SETTINGS.get(id) ?? null;

const settingWords = (id: string, now: string): string =>
  `the setting ${id}, which is ${now} now, set for each machine and not for a garden`;

export const undeclaredWords = (id: string): string => {
  const now = settingNow(id);
  return `nothing declares ${now === null ? `the setting ${id}` : settingWords(id, now)}`;
};

const escaped = (words: string): string =>
  words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const named = (id: string): RegExp =>
  new RegExp(`(?<![\\w./-])${escaped(id)}(?![\\w/-]|\\.git\\b)`, "g");

const titled = (name: string): RegExp =>
  new RegExp(`(?<![\\w-])${escaped(name)}(?![\\w-])`, "g");

export const respelled = (
  one: RenamedTool | RenamedToolkit,
  words: string,
): string => {
  const now = words.replace(named(one.from), one.to);
  return "was" in one ? now.replace(titled(one.was), one.now) : now;
};

const renamedCall = (name: string): string | null => {
  for (const one of RENAMED_TOOLKITS)
    for (const between of [".", "_"])
      if (name.startsWith(`${one.from}${between}`))
        return `${one.from} is now ${one.to}, so call ${one.to}${name.slice(one.from.length)}`;
  for (const one of RENAMED_TOOLS)
    for (const between of [".", "_"])
      if (name === one.from.replace(".", between))
        return `${one.from} is now ${one.to}, so call ${one.to.replace(".", between)} with the same input`;
  return null;
};

const LOOKS = "use computer.windows and computer.look in its place";

const TEND_ASKS =
  "Tend now asks the person itself whether to delete or keep a Tendy that ended";

const NO_TRAINS =
  "Tend has no merge trains any more: pr.waitFor holds a pull request until another merges or a ticket closes, and needsYou in pr.agree says what needs the person before it lands";

const TAKE_IT =
  "pr.take makes a pull request yours, and pr.leave gives it back; a claim held nobody off, so nothing is lost with it";

const WHO_LANDS =
  "pr.whoLands says who lands a manual pull request, for the person alone";

// Tools a release took away, by the name a role or a call may still have.
const GONE_TOOLS: Readonly<Record<string, string>> = {
  "computer.screen": LOOKS,
  "computer.move": LOOKS,
  "garden.proposeDeletion": TEND_ASKS,
  "pr.claim": TAKE_IT,
  "pr.release": TAKE_IT,
  "pr.handBack": WHO_LANDS,
  "pr.letTendLand": WHO_LANDS,
  "pr.requestAgreement": WHO_LANDS,
  "pr.waitForChecks":
    "the person keeps waiting for a red check with pr.sayNotYet, which names the check",
  "pr.autoMerge":
    "an agreed change lands by itself, the person merges a manual one with pr.merge, and auto-merge is turned on or off on GitHub",
  "pr.block":
    "use pr.agree for what proves a change or needs the person, or pr.waitFor for what must land first",
  "build-and-land.merge":
    "an approved change lands by itself now, and pr.agree says when one needs the person",
  "build-and-land.mergeAdr":
    "Tend now asks for the person's yes to an ADR itself, on its own card",
  "pr.train": NO_TRAINS,
  "pr.trainAdd": NO_TRAINS,
  "pr.trainEdge": NO_TRAINS,
  "pr.trainUnedge": NO_TRAINS,
  "pr.trainOff": NO_TRAINS,
};

/** What stands in the place of a tool a release took away, or null for any other name. */
export const goneToolWords = (name: string): string | null =>
  Object.hasOwn(GONE_TOOLS, name) ? GONE_TOOLS[name]! : null;

// Tools whose input a release changed: a field only the old input had, and what to do now.
const CHANGED_TOOLS: Readonly<
  Record<string, { readonly field: string; readonly instead: string }>
> = {
  "pr.sayNotYet": {
    field: "asked",
    instead:
      "this card is from before an update, so Tend asks it anew at its next look: nothing was kept of this answer",
  },
  "pr.proved": {
    field: "block",
    instead:
      "pr.proved no longer proves a block: name what proves the change with pr.agree, then record it here with what, head and evidence, the link in evidence",
  },
};

/** What to say to a call that still sends a tool its old input, or null. */
export const oldInputWords = (name: string, input: Json): string | null => {
  const changed = Object.hasOwn(CHANGED_TOOLS, name)
    ? CHANGED_TOOLS[name]!
    : null;
  return changed !== null && isRecord(input) && changed.field in input
    ? changed.instead
    : null;
};

type GoneMethod = {
  readonly instead: string;
  /** Whether other things have a method of this name too, so only a call on `tend` itself is noted. */
  readonly common: boolean;
};

// What a release took off `tend`, which a toolkit in the person's folder may still call.
const GONE_METHODS: Readonly<Record<string, GoneMethod>> = {
  proposeDeletion: { instead: TEND_ASKS, common: false },
  offer: {
    instead:
      "show the choice with tend.trouble, whose options each name the tool of yours that picking them runs",
    common: true,
  },
  offered: {
    instead:
      "tend.asksOpen reads the questions your toolkit's trouble has open",
    common: true,
  },
  step: {
    instead: "it only ran the work it was given, so run that work itself",
    common: true,
  },
};

const callsGone = (method: string, common: boolean, code: string): boolean =>
  new RegExp(
    `${common ? "(?<![\\w$])tend\\d*" : "[\\w$)\\]]"}\\s*\\.\\s*${method}\\s*\\(`,
  ).test(code);

/** What to say of each call in this code to something `tend` no longer has. */
const goneMethodNotes = (name: string, code: string): readonly string[] =>
  Object.entries(GONE_METHODS)
    .filter(([method, { common }]) => callsGone(method, common, code))
    .map(
      ([method, { instead }]) =>
        `${name} calls tend.${method}, which Tend no longer has, so that call fails and the rest of it works: ${instead}`,
    );

const renamedToolNotes = (name: string, code: string): readonly string[] =>
  RENAMED_TOOLS.filter((one) => named(one.from).test(code)).map(
    (one) =>
      `${name} names ${one.from}, which is now ${one.to}: where it calls that or tells an agent to, write ${one.to} and leave the input as it is`,
  );

// A setting is named in quotes. Without them it can be a field of something else.
const renamedSettingNotes = (name: string, code: string): readonly string[] =>
  [...RENAMED_SETTINGS]
    .filter(([id]) => new RegExp(`(["'\`])${escaped(id)}\\1`).test(code))
    .map(
      ([id, now]) =>
        `${name} names ${settingWords(id, now)}: write that in its place`,
    );

export const oldNameNotes = (name: string, code: string): readonly string[] => [
  ...goneMethodNotes(name, code),
  ...renamedToolNotes(name, code),
  ...renamedSettingNotes(name, code),
];

export const unknownCallWords = (name: string, words: string): string => {
  const gone = goneToolWords(name);
  if (gone !== null) return `${words}: ${gone}`;
  const now = renamedCall(name);
  return now === null ? words : `${words}: ${now}`;
};
