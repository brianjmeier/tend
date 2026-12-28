import {
  closest,
  declaredIn,
  RoleId,
  type Answer,
  type CarryFault,
  type Carrying,
  type GateAnswer,
  type HeldFrom,
  type ProgramTools,
  type Skill,
  type TendyId,
  type TendyReach,
} from "../../protocol/src/index";
import { refused } from "./answers";
import type { Listener } from "./declare";
import { carriedByOf, type CarriedBy } from "./derived";
import {
  callName,
  callsNamed,
  toolkitOf,
  toolOf,
  type CallName,
  type ToolkitId,
  type ToolName,
} from "./ids";
import { getTendy, type Gated, type Roster, type RosterEntry } from "./ports";
import type { Role } from "./role";
import type { CalledBy, Tool } from "./tool";
import { startersOf, type Base, type Toolkit } from "./toolkit";

export type HeldTool = {
  readonly call: CallName;
  readonly tool: Tool | null;
  readonly picked: boolean;
  readonly leavesResult: boolean;
};

export type HeldListener = {
  readonly toolkit: ToolkitId;
  readonly listener: Listener;
};

export type Described = Pick<Tool, "says" | "input" | "onlyReads">;

export type HeldWhy = { readonly toolkit: ToolkitId; readonly from: HeldFrom };

export type Held = {
  readonly toolkits: readonly ToolkitId[];
  readonly why: readonly HeldWhy[];
  readonly tools: readonly HeldTool[];
  readonly listens: readonly HeldListener[];
  readonly skills: readonly Skill[];
};

export type Holding = {
  holds(entry: RosterEntry): Held;
  starting(role: RoleId, reach: TendyReach, under: RosterEntry | null): Held;
  everyRoleReads(call: CallName): boolean;
  calledBy(call: CallName): CalledBy | null;
  heldWhenLimited(call: CallName): boolean;
};

export type Code = {
  role(id: RoleId): Role | null;
  toolkit(id: ToolkitId): Toolkit | null;
};

export const resultsHeld = (held: Held): readonly CallName[] =>
  held.tools.filter((one) => one.leavesResult).map((one) => one.call);

export const resultCallsWords = (calls: readonly CallName[]): string =>
  calls.join(" or ");

export const resultOwedRefusal = (
  calls: readonly CallName[],
  within: ToolkitId | null,
): string | null =>
  calls.length === 0 || calls.some((call) => toolkitOf(call) === within)
    ? null
    : `the result your work owes is left with ${resultCallsWords(calls)}, in that call, and no other way`;

export const NOTHING_HELD: Held = {
  toolkits: [],
  why: [],
  tools: [],
  listens: [],
  skills: [],
};

const toolIn = (toolkit: Toolkit | null, call: CallName): Tool | null =>
  declaredIn<Tool>(toolkit?.tools ?? {}, toolOf(call));

const heldTool = (
  toolkit: Toolkit | null,
  call: CallName,
  picked: boolean,
): HeldTool => ({
  call,
  tool: toolIn(toolkit, call),
  picked,
  leavesResult: toolkit?.results.includes(call) ?? false,
});

export const toolsOf = (toolkit: Toolkit): readonly HeldTool[] =>
  Object.entries(toolkit.tools)
    .filter(([, tool]) => tool.calledBy === "anyone")
    .map(([name]) =>
      heldTool(toolkit, callName(toolkit.id, name as ToolName), false),
    );

type Toolkits = Pick<Code, "toolkit">;

export const toolOfCall = (code: Toolkits, call: CallName): Tool | null =>
  toolIn(code.toolkit(toolkitOf(call)), call);

export const toolsHeld = (
  held: Held,
): readonly { readonly call: CallName; readonly tool: Described }[] =>
  held.tools.flatMap(({ call, tool }) =>
    tool === null ? [] : [{ call, tool }],
  );

export const neededAtStart = (held: Held): ReadonlySet<CallName> =>
  new Set([
    ...held.tools
      .filter(
        (one) =>
          one.picked || one.leavesResult || one.tool?.calledUnasked === true,
      )
      .map((one) => one.call),
    ...held.skills.flatMap((skill) => callsNamed(skill.body)),
  ]);

export const baseFor = (role: Role, toolkit: Toolkit): Base =>
  role.baseTools === "none" ? false : toolkit.base;

export const canBeGiven = (role: Role, toolkit: Toolkit): boolean =>
  baseFor(role, toolkit) === false && carriedByOf(toolkit) === "anyRole";

const pickedFrom = (code: Code, worn: Role, id: ToolkitId): HeldFrom => {
  const toolkit = code.toolkit(id);
  return toolkit === null || baseFor(worn, toolkit) === false
    ? { kind: "role" }
    : { kind: "base" };
};

const carryFrom = (carrying: Carrying): HeldFrom =>
  carrying.from.kind === "garden"
    ? { kind: "garden", at: carrying.from.at }
    : { kind: "role" };

const heldOf = (code: Code, worn: Role, carries: readonly HeldWhy[]): Held => {
  const picks = worn.tools;
  const carried = carries.flatMap((why) => {
    const toolkit = code.toolkit(why.toolkit);
    return toolkit === null ? [] : [{ toolkit, why }];
  });
  const why = firstBy(
    [
      ...picks.map(toolkitOf).map((toolkit): HeldWhy => ({
        toolkit,
        from: pickedFrom(code, worn, toolkit),
      })),
      ...carried.map((one) => one.why),
    ],
    (one) => one.toolkit,
  );
  const toolkits = why.map((one) => one.toolkit);
  const listening = toolkits.flatMap((id) =>
    (code.toolkit(id)?.listens ?? []).map((listener): HeldListener => ({
      toolkit: id,
      listener,
    })),
  );
  const based = why
    .filter((one) => one.from.kind === "base")
    .flatMap((one) => code.toolkit(one.toolkit)?.skills ?? []);
  const heldCalls = new Set<CallName>([
    ...picks,
    ...carried.flatMap((one) => toolsOf(one.toolkit).map((item) => item.call)),
  ]);
  const pickedSkills = why.flatMap((one) =>
    (code.toolkit(one.toolkit)?.toolSkills ?? [])
      .filter((ts) => ts.tools.some((call) => heldCalls.has(call)))
      .map((ts) => ts.skill),
  );
  const allSkills = firstBy(
    [
      ...worn.skills,
      ...based,
      ...carried.flatMap((one) => one.toolkit.skills),
      ...pickedSkills,
    ],
    (skill) => skill.name,
  );
  return {
    toolkits,
    why,
    tools: firstBy(
      [
        ...picks.map((call) => {
          const toolkit = toolkitOf(call);
          return heldTool(
            code.toolkit(toolkit),
            call,
            pickedFrom(code, worn, toolkit).kind === "role",
          );
        }),
        ...carried.flatMap((one) => toolsOf(one.toolkit)),
      ],
      (one) => one.call,
    ),
    listens: listening,
    skills: allSkills,
  };
};

const carriedBy = (
  code: Code,
  role: RoleId,
  kept: readonly KeptCarry[],
): readonly HeldWhy[] =>
  carriedWhy(code, [role], kept)
    .filter((one) => one.role === role && one.fault === null)
    .map((one) => ({ toolkit: one.toolkit, from: carryFrom(one) }));

export const roleHeld = (
  code: Code,
  role: RoleId,
  kept: readonly KeptCarry[] = [],
): Held => {
  const worn = code.role(role);
  return worn === null
    ? NOTHING_HELD
    : heldOf(code, worn, carriedBy(code, role, kept));
};

export const reachesNoTendy = (tool: Tool | null): boolean =>
  tool !== null && (tool.onlyReads || tool.reachesTendies === false);

export const withinReach = (held: Held, reach: TendyReach): Held =>
  reach === "all"
    ? held
    : { ...held, tools: held.tools.filter((one) => reachesNoTendy(one.tool)) };

export const limitedPressWords = (name: string, tool: string): string =>
  `${name} drew this press and was started with limited reach, so the press calls only tools that read or that say they reach no other Tendy, and ${tool} is not one`;

export const limitedCallWords = (name: string, call: string): string =>
  `${name} was started with limited reach, so it holds only tools that read or that say they reach no other Tendy, and ${call} is not one`;

export const limitedReachWords = (name: string, what: string): string =>
  `${name} was started with limited reach: it neither writes to another Tendy nor starts one, so ${what} did not run`;

export const othersAskWords = (name: string, ask: string): string =>
  `${ask} is someone else's question: ${name} was started with limited reach, so it can withdraw only a question it asked itself`;

export const heldAway = (code: Toolkits, held: Held): Held => {
  const homes = new Set(
    held.toolkits.filter((id) => {
      const toolkit = code.toolkit(id);
      return toolkit !== null && carriedByOf(toolkit) === "home";
    }),
  );
  return homes.size === 0
    ? held
    : {
        ...held,
        toolkits: held.toolkits.filter((id) => !homes.has(id)),
        why: held.why.filter((one) => !homes.has(one.toolkit)),
        tools: held.tools.filter((one) => !homes.has(toolkitOf(one.call))),
      };
};

const firstBy = <T>(
  items: readonly T[],
  key: (item: T) => string,
): readonly T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const named = key(item);
    if (seen.has(named)) return false;
    seen.add(named);
    return true;
  });
};

export type Carried = { readonly role: RoleId; readonly toolkit: ToolkitId };

export const ROLES_CARRY_TITLE = "Each role's toolkits here";

const ONLY_CARRIED_BY: Readonly<Record<CarriedBy, string | null>> = {
  anyRole: null,
  gardenHead: "the head of a garden",
  home: "Home's Tendy",
};

export const takesToolkits = (
  toolkits: readonly Toolkit[],
  role: Role,
): boolean => startersOf(toolkits, role.id).length === 0;

export const carriedRefusal = (
  roles: readonly Role[],
  toolkits: readonly Toolkit[],
  pair: Carried,
): string | null => {
  const role = roles.find((one) => one.id === pair.role);
  if (role === undefined)
    return `no role is called ${JSON.stringify(pair.role)} to carry ${pair.toolkit}: the closest are ${closest(
      pair.role,
      roles.map((one) => one.id),
    ).join(", ")}`;
  if (!takesToolkits(toolkits, role))
    return `${role.id} is a helper ${startersOf(toolkits, role.id).join(" and ")} starts for the Tendies it supervises, so a garden adds no toolkit to it`;
  if (role.carries.includes(pair.toolkit))
    return `${role.id} always carries ${toolkits.find((one) => one.id === pair.toolkit)?.name ?? pair.toolkit}, so a garden does not add it`;
  const toolkit = toolkits.find((one) => one.id === pair.toolkit);
  if (toolkit === undefined)
    return `no toolkit called ${JSON.stringify(pair.toolkit)} is loaded, and the loaded ones closest to it are ${closest(
      pair.toolkit,
      toolkits.filter((one) => canBeGiven(role, one)).map((one) => one.id),
    ).join(", ")}`;
  if (baseFor(role, toolkit))
    return `${role.id} has ${toolkit.name} already, so a garden does not add it`;
  const only = ONLY_CARRIED_BY[carriedByOf(toolkit)];
  return only === null
    ? null
    : `${toolkit.name} is carried only by ${only}, as its declaration says, so a garden does not add it to ${pair.role}`;
};

export const carriable = (roles: readonly Role[], toolkit: Toolkit): boolean =>
  roles.every((role) => canBeGiven(role, toolkit)) &&
  (toolsOf(toolkit).length > 0 || toolkit.listens.length > 0);

export type KeptCarry = Carried & { readonly at: TendyId };

const faultOf = (code: Code, pair: Carried): CarryFault | null => {
  const role = code.role(pair.role);
  if (role === null) return "role";
  const toolkit = code.toolkit(pair.toolkit);
  if (toolkit === null) return "toolkit";
  if (baseFor(role, toolkit)) return "base";
  return role.carries.includes(pair.toolkit) ? "always" : null;
};

const nameOf = (code: Code, toolkit: ToolkitId): string =>
  code.toolkit(toolkit)?.name ?? toolkit;

export const carriedWhy = (
  code: Code,
  roles: readonly RoleId[],
  kept: readonly KeptCarry[],
): readonly Carrying[] => {
  const own = roles.flatMap((role) =>
    (code.role(role)?.carries ?? []).map((toolkit): Carrying => ({
      role,
      toolkit,
      name: nameOf(code, toolkit),
      from: { kind: "role" },
      fault: null,
    })),
  );
  const keyOf = (pair: Carried): string => `${pair.role} ${pair.toolkit}`;
  const also = (pair: KeptCarry): readonly TendyId[] => [
    ...new Set(
      kept
        .filter((one) => keyOf(one) === keyOf(pair) && one.at !== pair.at)
        .map((one) => one.at),
    ),
  ];
  const added = firstBy(kept, keyOf).map((pair): Carrying => ({
    role: pair.role,
    toolkit: pair.toolkit,
    name: nameOf(code, pair.toolkit),
    from: { kind: "garden", at: pair.at, also: also(pair) },
    fault: faultOf(code, pair),
  }));
  return [...own, ...added];
};

export const holding = (
  code: () => Code,
  carried: (entry: RosterEntry) => readonly KeptCarry[],
): Holding => ({
  holds: (entry) => {
    const now = code();
    const held = roleHeld(now, entry.role, carried(entry));
    return withinReach(
      entry.parent === null ? held : heldAway(now, held),
      entry.reach,
    );
  },
  starting: (role, reach, under) => {
    const now = code();
    return withinReach(
      under === null
        ? roleHeld(now, role)
        : heldAway(now, roleHeld(now, role, carried({ ...under, role }))),
      reach,
    );
  },
  everyRoleReads: (call) => {
    const now = code();
    return (
      now.toolkit(toolkitOf(call))?.base === true &&
      toolOfCall(now, call)?.onlyReads === true
    );
  },
  calledBy: (call) => toolOfCall(code(), call)?.calledBy ?? null,
  heldWhenLimited: (call) => reachesNoTendy(toolOfCall(code(), call)),
});

const ownCallWords = (
  gated: Exclude<Gated, { readonly kind: "tool" }>,
): string =>
  gated.kind === "command"
    ? `the command \`${gated.line}\``
    : `its ${gated.tool}`;

export const programToolsOf = (
  code: Pick<Code, "role">,
  role: RoleId,
): ProgramTools => code.role(role)?.programTools ?? "none";

export const programToolsFor = (
  code: Pick<Code, "role">,
  roster: Roster,
  tendy: TendyId,
): ProgramTools => {
  const entry = getTendy(roster, tendy);
  return entry === null ? "none" : programToolsOf(code, entry.role);
};

export type RepositoryChosen = (garden: TendyId) => boolean;

const readerWords = (
  entry: RosterEntry,
  tool: string,
  chosen: RepositoryChosen,
): string => {
  if (chosen(entry.id))
    return `${entry.name} reads the code and does not change it, so its ${tool} did not run. Start a Tendy that works in a worktree for the change.`;
  return `${entry.name}'s folder becomes a checkout of its garden's repository once one is chosen, and what is written there does not stay, so its ${tool} did not run. Choose a repository on ${entry.name}'s board, then start a Tendy that works in a worktree for the change.`;
};

export const programToolRefusal = (
  code: Pick<Code, "role">,
  entry: RosterEntry,
  gated: Gated,
  chosen: RepositoryChosen,
): string | null => {
  if (gated.kind === "tool") return null;
  const role = code.role(entry.role);
  if (role === null)
    return `this Tendy's role, ${entry.role}, is not in the loaded code, so ${ownCallWords(gated)} did not run: it runs its program's own tools only while its role is loaded and holds them`;
  if (
    role.worksIn.kind === "reading" &&
    entry.worktree !== null &&
    gated.kind === "program" &&
    gated.callKind === "edit"
  )
    return readerWords(entry, gated.tool, chosen);
  if (role.programTools === "all") return null;
  return `this Tendy's role, ${entry.role}, holds none of its program's own tools, so ${ownCallWords(gated)} did not run: it calls only Tend's tools, and this stands until its role changes`;
};

export const givenRoleRefusal = (
  code: Pick<Code, "role">,
  by: RoleId,
  role: RoleId,
): Answer | null => {
  if (
    programToolsOf(code, by) === "all" ||
    programToolsOf(code, role) === "none"
  )
    return null;
  return refused(
    "denied",
    `a Tendy wearing ${by} holds none of its program's own tools, so it starts, or changes a Tendy to, only a role that also holds none, and ${role} holds them`,
  );
};

export const notOnRoster = (tendy: TendyId): string =>
  `no Tendy ${tendy} is on the roster, so nobody may make this call`;

export const stillHeld = (
  code: Pick<Code, "role">,
  roster: Roster,
  tendy: TendyId,
  gated: Gated,
  chosen: RepositoryChosen,
): GateAnswer => {
  const entry = getTendy(roster, tendy);
  const refusing =
    entry === null
      ? notOnRoster(tendy)
      : programToolRefusal(code, entry, gated, chosen);
  return refusing === null
    ? { kind: "allow" }
    : { kind: "refuse", reason: refusing };
};

export const callsOf = (toolkit: Toolkit): readonly CallName[] =>
  Object.keys(toolkit.tools).map((name) =>
    callName(toolkit.id, name as ToolName),
  );

export type Forking = { readonly starter: TendyId } | null;
