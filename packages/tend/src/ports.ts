import {
  canonical,
  isListed,
  type Answer,
  type At,
  type CheckId,
  type Hand,
  type Json,
  type KeptPlace,
  type Pressed,
  type Refusal,
  type RoleId,
  type RunsOn,
  type SettingId,
  type Telling,
  type TendyId,
  type TendyReach,
  type TendyResult,
  type ToolkitId,
  type WorkState,
} from "../../protocol/src/index";
import type { MachineId } from "../../world/src/index";
import type { ToolJsonSchema } from "./tool-schema";
import type { Role } from "./role";
import type { Covers, Toolkit } from "./toolkit";
import type { CallName, ListenerId } from "./ids";
import type { Tend } from "./tend";

export type Caller =
  | {
      readonly kind: "tendy";
      readonly who: Extract<Hand, { readonly kind: "tendy" }>;
      readonly role: RoleId;
      readonly garden: TendyId;
    }
  | {
      readonly kind: "supervisor";
      readonly who: Extract<Hand, { readonly kind: "tend" }>;
      readonly toolkit: ToolkitId;
      readonly owner: TendyId;
      readonly covers: Covers;
      readonly role: null;
      readonly garden: TendyId;
    }
  | {
      readonly kind: "toolkit";
      readonly who: Extract<Hand, { readonly kind: "tend" }>;
      readonly role: null;
      readonly garden: TendyId;
    }
  | {
      readonly kind: "person";
      readonly who: Extract<Hand, { readonly kind: "person" }>;
      readonly role: null;
      readonly garden: TendyId;
    };

export type RosterEntry = {
  readonly id: TendyId;
  readonly name: string;
  readonly role: RoleId;
  readonly parent: TendyId | null;
  readonly machine: MachineId;
  readonly worktree: string | null;
  readonly state: WorkState;
  readonly helping: ToolkitId | null;
  readonly reach: TendyReach;
  readonly kept: KeptPlace;
  readonly turns: number;
  readonly result: TendyResult | null;
  readonly runsOn: RunsOn | null;
  readonly snooze: Snooze;
  readonly owing: Owing;
  readonly generation: number;
  readonly stall: Stall | null;
};

export type Snooze =
  | { readonly kind: "awake" }
  | {
      readonly kind: "snoozed";
      readonly until: At;
      readonly with: TendyId;
      readonly grewIn: TendyId;
    };

export const AWAKE: Snooze = { kind: "awake" };

export const personsTimeWords = (when: string): string =>
  `the time the person gave, ${when}`;

export const sleepsInOwnGarden = (
  entry: Pick<RosterEntry, "id" | "snooze">,
): boolean => entry.snooze.kind === "snoozed" && entry.snooze.with === entry.id;

export const restsOnPersonsTime = (
  entry: Pick<RosterEntry, "id" | "snooze">,
  now: number,
): boolean =>
  sleepsInOwnGarden(entry) &&
  entry.snooze.kind === "snoozed" &&
  Date.parse(entry.snooze.until) > now;

export type Owing = "nothing" | "open" | "reminded" | "missed";

export type Cause = {
  readonly kind: "start" | "assign" | "mailedAgain";
  readonly by: Hand;
};

export type Obligated = { readonly toolkit: ToolkitId; readonly key: string };

/** What a promise excuses until it ends: everything its Tendy owes, as when it can do nothing without what was promised, or its result alone. */
export type Excused = "everything" | "result";

export type Promised = Obligated & {
  readonly words: string;
  readonly until: At;
  readonly excuses: Excused;
};

export type Stall = {
  readonly owes: readonly CallName[];
  readonly cause: Cause | null;
  readonly failure: string;
  readonly at: At;
  readonly of: Obligated | null;
};

export type Roster = { readonly entries: readonly RosterEntry[] };

export type ArchivedEntry = {
  readonly id: TendyId;
  readonly name: string;
  readonly role: RoleId;
  readonly parent: TendyId | null;
  readonly endedAt: At;
  readonly endedBy: Hand;
  readonly why: string | null;
  readonly result: TendyResult | null;
};

export type TendyRef = string;

export const getTendy = (roster: Roster, id: TendyId): RosterEntry | null =>
  roster.entries.find((entry) => entry.id === id) ?? null;

export const alive = (
  tend: Pick<Tend, "roster">,
  tendy: string | null,
): tendy is TendyId =>
  tendy !== null && getTendy(tend.roster(), tendy as TendyId) !== null;

export const tendyAbove = (
  entry: Pick<RosterEntry, "parent" | "snooze">,
): TendyId | null =>
  entry.snooze.kind === "snoozed" ? entry.snooze.grewIn : entry.parent;

export const seenFrom = (
  entry: Pick<RosterEntry, "parent" | "snooze">,
): readonly TendyId[] => [
  ...new Set(
    [entry.parent, tendyAbove(entry)].filter(
      (id): id is TendyId => id !== null,
    ),
  ),
];

export const standsIn = (entry: RosterEntry): TendyId =>
  tendyAbove(entry) ?? entry.id;

export const actsFor = (caller: Caller): TendyId => {
  if (caller.kind === "tendy") return caller.who.tendy;
  if (caller.kind === "supervisor") return caller.owner;
  return caller.garden;
};

export const callerOf = (tend: Pick<Tend, "caller">): TendyId | null =>
  tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;

export const tendyCaller = (entry: RosterEntry): Caller => ({
  kind: "tendy",
  who: { kind: "tendy", tendy: entry.id },
  role: entry.role,
  garden: standsIn(entry),
});

export const toolkitCaller = (garden: TendyId): Caller => ({
  kind: "toolkit",
  who: { kind: "tend" },
  role: null,
  garden,
});

export type KeptBy = Caller["kind"] | "ending";

export const wakesLists = (keptBy: KeptBy): boolean =>
  keptBy === "tendy" || keptBy === "person" || keptBy === "ending";

export const personCaller = (garden: TendyId): Caller => ({
  kind: "person",
  who: { kind: "person" },
  role: null,
  garden,
});

/** In whose hand mail goes out. The tool a picked option runs is the toolkit's code, so what it mails is Tend's, not the person's words. */
export const mailHandOf = (caller: Caller, madeBy: MadeBy): Hand =>
  caller.kind === "person" && madeBy.kind === "offered"
    ? { kind: "tend" }
    : caller.who;

export const PERSON_MAILS_NOTHING =
  "the person's words go to a Tendy as their own prompt, never as mail";

const HEAD_AT_LEAST = 8;

export const nameKey = (name: string): string =>
  name
    .toLowerCase()
    .split(/[ -]/)
    .filter((word) => word !== "")
    .join(" ");

export const tendiesNamed = (
  ref: TendyRef,
  known: Iterable<{ readonly id: TendyId; readonly name: string }>,
): TendyId[] => {
  const called = nameKey(ref);
  const isHead =
    ref.startsWith("t-") && [...ref.slice(2)].length >= HEAD_AT_LEAST;
  const exact: TendyId[] = [];
  const heads: TendyId[] = [];
  for (const { id, name } of known) {
    if (id === ref || nameKey(name) === called) exact.push(id);
    else if (isHead && id.startsWith(ref)) heads.push(id);
  }
  return [...new Set(exact.length > 0 ? exact : heads)].sort();
};

const named = (roster: Roster, ref: TendyRef): RosterEntry[] =>
  tendiesNamed(ref, roster.entries).flatMap((id) => {
    const entry = getTendy(roster, id);
    return entry === null ? [] : [entry];
  });

export const findTendy = (
  roster: Roster,
  ref: TendyRef,
): RosterEntry | null => {
  const found = named(roster, ref);
  return found.length === 1 ? found[0]! : null;
};

export const ambiguousTendy = (
  roster: Roster,
  ref: TendyRef,
): string | null => {
  const found = named(roster, ref);
  if (found.length < 2) return null;
  const each = found.map((entry) => `${entry.name} (${entry.id})`);
  return `${ref} names ${found.length} Tendies: ${each.join(", ")}. Name one by its full id.`;
};

export const HOME_NAME = "Home";

export const gardenCalled = (head: RosterEntry): string =>
  head.parent === null ? HOME_NAME : `${head.name}'s garden`;

const HOME_TENDY_WAS = "Tendy";

export const findMailed = (
  roster: Roster,
  ref: TendyRef,
): RosterEntry | null => {
  const found = findTendy(roster, ref);
  if (
    found !== null ||
    ![HOME_NAME, HOME_TENDY_WAS].some(
      (word) => nameKey(word) === nameKey(ref),
    ) ||
    ambiguousTendy(roster, ref) !== null
  )
    return found;
  const home = roster.entries.filter((entry) => entry.parent === null);
  return home.length === 1 ? home[0]! : null;
};

const below = (
  roster: Roster,
  root: TendyId,
  upFrom: (entry: RosterEntry) => readonly TendyId[],
): RosterEntry[] => {
  const children = new Map<TendyId, RosterEntry[]>();
  roster.entries.forEach((entry) =>
    upFrom(entry).forEach((up) => {
      const siblings = children.get(up);
      if (siblings === undefined) children.set(up, [entry]);
      else siblings.push(entry);
    }),
  );
  const seen = new Set<TendyId>([root]);
  const found: RosterEntry[] = [];
  const parents: TendyId[] = [root];
  while (parents.length > 0) {
    const under = children.get(parents.pop()!) ?? [];
    under
      .filter((entry) => !seen.has(entry.id))
      .forEach((child) => {
        seen.add(child.id);
        found.push(child);
        parents.push(child.id);
      });
  }
  return found;
};

const aboveOnly = (entry: RosterEntry): readonly TendyId[] => {
  const above = tendyAbove(entry);
  return above === null ? [] : [above];
};

export const treeBelow = (roster: Roster, root: TendyId): RosterEntry[] =>
  below(roster, root, seenFrom);

export const peersOf = (roster: Roster, of: TendyId): RosterEntry[] => {
  const own = getTendy(roster, of);
  if (own === null) return [];
  const under = new Set(treeBelow(roster, of).map((entry) => entry.id));
  const reads = (entry: RosterEntry): boolean =>
    tendyAbove(entry) === tendyAbove(own) || under.has(entry.id);
  return roster.entries.filter(
    (entry) => entry.id !== of && isListed(entry) && reads(entry),
  );
};

const heldDescendant = (entry: RosterEntry): boolean => entry.helping === null;

export const gardenHolds = (
  roster: Roster,
  garden: TendyId,
  tendy: TendyId,
): boolean =>
  treeBelow(roster, garden).some(
    (entry) => entry.id === tendy && heldDescendant(entry),
  );

export const gardenMembers = (
  roster: Roster,
  garden: TendyId,
): RosterEntry[] => {
  if (getTendy(roster, garden) === null) return [];
  const ids = new Set([garden]);
  for (const entry of treeBelow(roster, garden))
    if (heldDescendant(entry)) ids.add(entry.id);
  // Keep roster order and every entry sharing a held id.
  return roster.entries.filter((entry) => ids.has(entry.id));
};

export const inReach = (roster: Roster, who: Hand): RosterEntry[] => {
  if (who.kind !== "tendy") return [...roster.entries];
  const own = getTendy(roster, who.tendy);
  return own === null ? [] : [own, ...peersOf(roster, who.tendy)];
};

export const reaches = (roster: Roster, who: Hand, tendy: TendyId): boolean =>
  inReach(roster, who).some((entry) => entry.id === tendy);

export type Over = {
  readonly toolkit: ToolkitId;
  readonly owner: TendyId;
  readonly covers: Covers;
};

export const seenBy = (roster: Roster, who: Hand): Roster =>
  who.kind === "tendy"
    ? {
        entries: roster.entries.filter(
          (entry) => isListed(entry) || entry.id === who.tendy,
        ),
      }
    : roster;

export const unheardWords = (
  roster: Roster,
  supervisor: ToolkitId,
  to: TendyId,
): string =>
  `${supervisor} supervises ${getTendy(roster, to)?.name ?? to}, and a Tendy never hears from its supervisor`;

export const FYI_SAYS_SOMETHING =
  "an fyi needs words: say what the Tendy should know";

export const FYI_NOT_WAITING =
  "no fyi of yours waits under that id: it was read already, taken back, or sent by another";

export const gardensAbove = (roster: Roster, tendy: TendyId): TendyId[] => {
  const above: TendyId[] = [];
  const upFrom = (id: TendyId): TendyId | null => {
    const entry = getTendy(roster, id);
    return entry === null ? null : tendyAbove(entry);
  };
  let at = upFrom(tendy);
  while (at !== null && at !== tendy && !above.includes(at)) {
    above.push(at);
    at = upFrom(at);
  }
  return above;
};

export const supervisorsOver = (
  roster: Roster,
  toolkits: readonly Toolkit[],
  tendy: TendyId,
): Over[] =>
  toolkits.flatMap((toolkit): Over[] => {
    const supervising = toolkit.supervises;
    if (supervising === null) return [];
    const owners =
      supervising.covers === "garden"
        ? [tendy, ...gardensAbove(roster, tendy)]
        : [tendy];
    return owners.map((owner) => ({
      toolkit: toolkit.id,
      owner,
      covers: supervising.covers,
    }));
  });

export const supervisorCaller = (roster: Roster, over: Over): Caller => {
  const owner = getTendy(roster, over.owner);
  return {
    kind: "supervisor",
    who: { kind: "tend" },
    toolkit: over.toolkit,
    owner: over.owner,
    covers: over.covers,
    role: null,
    garden: owner === null ? over.owner : standsIn(owner),
  };
};

export const coveredBy = (roster: Roster, owner: TendyId): RosterEntry[] => {
  const own = getTendy(roster, owner);
  const tree = own === null ? [] : [own, ...below(roster, owner, aboveOnly)];
  return tree.filter((entry) => entry.helping === null);
};

export const coveredFor = (roster: Roster, caller: Caller): RosterEntry[] => {
  if (caller.kind !== "supervisor") return [];
  if (caller.covers === "garden") return coveredBy(roster, caller.owner);
  const owner = getTendy(roster, caller.owner);
  return owner === null ? [] : [owner];
};

export type TendyLookup = {
  find(ref: TendyRef): RosterEntry | null;
  get(id: TendyId): RosterEntry | null;
  ended(ref: TendyRef): boolean;
  ambiguous(ref: TendyRef): string | null;
  now(): Roster;
  watch(seen: (roster: Roster) => void, signal: AbortSignal): void;
};

export type { Said, Telling, Told } from "../../protocol/src/index";

export type Words = {
  told(tendy: TendyId): Promise<Telling>;
};

export type RoleBook = {
  role(id: RoleId): Role | null;
  roles(): readonly RoleId[];
  input(call: CallName): ToolJsonSchema | null;
};

export type Call = {
  readonly caller: Caller;
  readonly within: ToolkitId | null;
  readonly call: CallName;
  readonly input: Json;
};

export type Admitted = { readonly caller: Caller };

export type Admission =
  | { readonly kind: "admitted"; readonly admitted: Admitted }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type Admit = {
  admit(call: Call): Admission;
};

export type CallKind = "edit" | "read" | "mcp" | "web" | "other";

export type Gated =
  | { readonly kind: "command"; readonly line: string; readonly cwd: string }
  | {
      readonly kind: "tool";
      readonly call: CallName;
      readonly input: Json;
      readonly onlyReads: boolean;
    }
  | {
      readonly kind: "program";
      readonly tool: string;
      readonly input: Json;
      readonly callKind: CallKind;
      readonly subject: string | null;
      readonly cwd: string;
    };

export type MadeBy =
  | { readonly kind: "caller" }
  | {
      readonly kind: "listener";
      readonly listener: ListenerId;
      readonly toolkit: ToolkitId | null;
    }
  | { readonly kind: "written"; readonly listener: ListenerId }
  | { readonly kind: "pressed"; readonly pressed: Pressed }
  | {
      readonly kind: "offered";
      readonly toolkit: ToolkitId;
      readonly by: TendyId;
      /** What the person added to the option in their own words, or "". */
      readonly words: string;
    }
  | { readonly kind: "toolkit"; readonly toolkit: ToolkitId }
  | (KeptIn & {
      readonly kind: "kept";
      readonly toolkit: ToolkitId;
      // A look by the rules alone, at every run. A supervisor that would hand the command to a reviewer answers that it is unjudged, with no reason, and wakes nobody.
      readonly rulesOnly?: true;
    });

// Where a command Tend is about to run is kept: the setting, what it is for, what the toolkit puts after its words on a run, the folder it runs in, in words, and the garden its value was set in.
export type KeptIn = {
  readonly setting: SettingId;
  readonly label: string;
  readonly why: string | null;
  readonly adds: string | null;
  readonly folder: string;
  readonly garden: TendyId;
  readonly gardenName: string;
};

export type RefusedBy =
  | { readonly kind: "tendy" }
  | { readonly kind: "person" }
  | { readonly kind: "toolkit"; readonly toolkit: ToolkitId };

export type JudgedAs = { readonly tendy: TendyId; readonly by: RefusedBy };

export const judgedAs = (caller: Caller, madeBy: MadeBy): JudgedAs | null => {
  if (caller.kind === "tendy")
    return { tendy: caller.who.tendy, by: { kind: "tendy" } };
  if (
    caller.kind === "person" &&
    (madeBy.kind === "pressed" || madeBy.kind === "kept")
  )
    return { tendy: caller.garden, by: { kind: "person" } };
  if (caller.kind === "toolkit" && madeBy.kind === "toolkit")
    return {
      tendy: caller.garden,
      by: { kind: "toolkit", toolkit: madeBy.toolkit },
    };
  return null;
};

export type GatedCall = {
  readonly check: CheckId;
  readonly caller: Caller;
  readonly gated: Gated;
  readonly at: At;
  readonly madeBy: MadeBy;
};

export type RefusedCall = {
  readonly tendy: TendyId;
  readonly by: RefusedBy;
  readonly call: string;
  readonly reason: string;
  readonly at: At;
};

export type CallOutcome =
  | { readonly kind: "done" }
  | { readonly kind: "queued"; readonly waitsFor: string }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "failed"; readonly why: string };

export const CALLS_PER_TENDY = 20;

export type RecentCall = {
  readonly call: string;
  readonly at: At;
  readonly outcome: CallOutcome;
};

export type Settled =
  | { readonly kind: "answered"; readonly answer: Answer }
  | { readonly kind: "failed"; readonly refusal: Refusal };

export const settledAnswer = (settled: Settled): Answer =>
  settled.kind === "answered"
    ? settled.answer
    : { kind: "refused", refusal: settled.refusal };

export const callOutcomeFrom = (settled: Settled): CallOutcome => {
  if (settled.kind === "failed")
    return { kind: "failed", why: settled.refusal.why };
  const { answer } = settled;
  if (answer.kind === "done") return { kind: "done" };
  if (answer.kind === "queued")
    return { kind: "queued", waitsFor: answer.condition.waitsFor };
  return { kind: "refused", why: answer.refusal.why };
};

export const gatedWords = (gated: Gated): string => {
  if (gated.kind === "command") return gated.line;
  if (gated.kind === "tool")
    return `${gated.call} ${JSON.stringify(gated.input)}`;
  return `${gated.tool} ${gated.subject ?? JSON.stringify(gated.input)}`;
};

export type Quoted = {
  readonly kind: "typed";
  readonly tendy: TendyId;
  readonly quote: string;
};

export type PressCited = {
  readonly kind: "pressed";
  readonly tendy: TendyId;
  readonly tool: string;
  readonly input: Json;
};

export type Cited = Quoted | PressCited;

export type Settle =
  | {
      readonly kind: "allow";
      readonly reason: string;
      readonly words: Cited | null;
    }
  | { readonly kind: "refuse"; readonly reason: string };

export type Stands = "until the person speaks" | "while what it read is so";

export type Reviewed =
  Settle | { readonly kind: "unjudged"; readonly reason: string };

export type Ruling =
  | Extract<Settle, { readonly kind: "allow" }>
  | {
      readonly kind: "refuse";
      readonly reason: string;
      readonly stands: Stands;
      readonly remember?: false;
    }
  | { readonly kind: "review"; readonly answer: Reviewed };

const REVIEWED: readonly string[] = ["allow", "refuse", "unjudged"];

const isReviewed = (answer: unknown): boolean =>
  typeof answer === "object" &&
  answer !== null &&
  "kind" in answer &&
  typeof answer.kind === "string" &&
  REVIEWED.includes(answer.kind) &&
  "reason" in answer &&
  typeof answer.reason === "string";

export const rulingOf = (named: string, made: unknown): Ruling => {
  const unread: Ruling = {
    kind: "refuse",
    reason: `${named} gave a ruling that is neither an allow nor a refusal, so the call stays refused`,
    stands: "until the person speaks",
  };
  if (typeof made !== "object" || made === null || !("kind" in made))
    return unread;
  if (made.kind === "allow") return made as Ruling;
  if (made.kind === "review")
    return "answer" in made && isReviewed(made.answer)
      ? (made as Ruling)
      : unread;
  if (
    made.kind !== "refuse" ||
    !("reason" in made) ||
    typeof made.reason !== "string"
  )
    return unread;
  const said =
    "stands" in made &&
    (made.stands === "until the person speaks" ||
      made.stands === "while what it read is so");
  return said
    ? (made as Ruling)
    : {
        kind: "refuse",
        reason: `${made.reason} (${named} did not say how its refusal stands, so it stands until the person speaks)`,
        stands: "until the person speaks",
      };
};

export type Allowed = {
  readonly reason: string;
  readonly by: ToolkitId;
  readonly words: Cited | null;
};

export type Ruled = { readonly by: ToolkitId; readonly ruling: Ruling };

export type Weighed =
  | { readonly kind: "allowed"; readonly allowed: readonly Allowed[] }
  | {
      readonly kind: "refused";
      readonly reason: string;
      readonly by: ToolkitId;
      readonly stands: Stands;
      readonly remember?: false;
      readonly unjudged?: true;
    };

export const standsOf = (refusals: readonly Stands[]): Stands =>
  refusals.every((stands) => stands === "while what it read is so")
    ? "while what it read is so"
    : "until the person speaks";

type Plain = Exclude<Ruling, { readonly kind: "review" }>;

const isUnjudged = (ruling: Ruling): boolean =>
  ruling.kind === "review" && ruling.answer.kind === "unjudged";

const plainOf = (ruling: Ruling): Plain => {
  if (ruling.kind !== "review") return ruling;
  if (ruling.answer.kind === "allow") return ruling.answer;
  return {
    kind: "refuse",
    reason: ruling.answer.reason,
    stands: "until the person speaks",
  };
};

export const weigh = (ruled: readonly Ruled[]): Weighed => {
  const heard = ruled.map(({ by, ruling }) => ({
    by,
    ruling: plainOf(ruling),
    unjudged: isUnjudged(ruling),
  }));
  const refusing = heard.flatMap(({ by, ruling, unjudged }) =>
    ruling.kind === "refuse"
      ? [
          {
            by,
            reason: ruling.reason,
            stands: ruling.stands,
            remember: ruling.remember,
            unjudged,
          },
        ]
      : [],
  );
  const stands = standsOf(refusing.map((one) => one.stands));
  const shown = refusing.find((one) => one.stands === stands) ?? refusing[0];
  if (shown !== undefined)
    return {
      kind: "refused",
      reason: shown.reason,
      by: shown.by,
      stands,
      ...(refusing.some((one) => one.remember === false)
        ? { remember: false as const }
        : {}),
      ...(refusing.every((one) => one.unjudged)
        ? { unjudged: true as const }
        : {}),
    };
  return {
    kind: "allowed",
    allowed: heard.flatMap(({ by, ruling }): Allowed[] =>
      ruling.kind === "allow"
        ? [{ reason: ruling.reason, by, words: ruling.words }]
        : [],
    ),
  };
};

export type Checked =
  | { readonly kind: "allowed"; readonly allowed: readonly Allowed[] }
  | {
      readonly kind: "refused";
      readonly reason: string;
      readonly by: ToolkitId | null;
      readonly stands: Stands;
      readonly remember?: false;
      readonly unjudged?: true;
    };

export type Checker = {
  check(call: GatedCall): Promise<Checked>;
};

export type Listed = {
  readonly call: CallName;
  readonly input: ToolJsonSchema;
};

export type ToolListing = { readonly tools: readonly Listed[] };

declare const CALL_HASH: unique symbol;

export type CallHash = string & { readonly [CALL_HASH]: true };

export type Repeat = {
  readonly listener: ListenerId;
  readonly allowed: CallHash;
};

export const callHash = (call: CallName, input: Json): CallHash => {
  const hash = new Bun.CryptoHasher("sha256");
  hash.update(call);
  hash.update(new Uint8Array([0]));
  hash.update(JSON.stringify(canonical(input)));
  return hash.digest("hex") as CallHash;
};

export type McpTools = {
  list(caller: TendyId): ToolListing;
  call(caller: TendyId, call: CallName, input: Json): Promise<Answer>;
  check(
    caller: TendyId,
    repeat: Repeat,
    call: CallName,
    input: Json,
  ): Promise<Answer>;
};

export type Isolated =
  | { readonly kind: "answered"; readonly value: Json }
  | { readonly kind: "refused"; readonly refusal: Refusal };

export type Isolate = {
  run(
    source: string,
    tend: Tend,
    args: readonly Json[],
    limitMs: number,
  ): Promise<Isolated>;
};
