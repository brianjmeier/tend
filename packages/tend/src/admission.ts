import {
  closest,
  isListed,
  type Refusal,
  type TendyId,
} from "../../protocol/src/index";
import { refusal } from "./answers";
import { limitedCallWords, toolsHeld, type Holding } from "./holding";
import { toolkitOf, type CallName } from "./ids";
import { expandToJsonSchema } from "./tool-schema";
import {
  ambiguousTendy,
  getTendy,
  seenBy,
  tendiesNamed,
  tendyCaller,
  treeBelow,
  type Admission,
  type Admit,
  type Call,
  type Caller,
  type Roster,
  type RosterEntry,
  type TendyRef,
  type ToolListing,
} from "./ports";
import { onlyToolkitsWords } from "./tool";

export type Reach =
  | { readonly kind: "reached"; readonly entry: RosterEntry }
  | { readonly kind: "refused"; readonly refusal: Refusal };

const notOnRoster = (tendy: TendyId, roster: Roster): Refusal =>
  refusal(
    {
      kind: "unknown",
      closest: closest(
        tendy,
        roster.entries.map((entry) => entry.id),
      ),
    },
    `no Tendy ${tendy} is on the roster`,
  );

const refusedWith = (
  why: Refusal,
): { readonly kind: "refused"; readonly refusal: Refusal } => ({
  kind: "refused",
  refusal: why,
});

const admitted = (caller: Caller): Admission => ({
  kind: "admitted",
  admitted: { caller },
});

const held = (
  caller: Caller,
  entry: RosterEntry,
  call: CallName,
  holding: Holding,
): Admission =>
  holding.holds(entry).tools.some((one) => one.call === call)
    ? admitted(caller)
    : refusedWith(refusal("denied", `${entry.role} does not pick ${call}`));

export const admit = (
  call: Call,
  roster: Roster,
  holding: Holding,
): Admission => {
  const claimed = call.caller;
  const by = holding.calledBy(call.call);
  if (by !== null && by !== "anyone") {
    const allowed =
      by === "toolkits"
        ? call.within === toolkitOf(call.call)
        : call.within !== null &&
          (by === "any-toolkit" || by === `toolkit:${call.within}`);
    if (!allowed)
      return refusedWith(refusal("denied", onlyToolkitsWords(call.call)));
  }
  if (claimed.kind === "toolkit" || claimed.kind === "person")
    return admitted(claimed);
  if (claimed.kind === "supervisor")
    return toolkitOf(call.call) === claimed.toolkit ||
      holding.everyRoleReads(call.call)
      ? admitted(claimed)
      : refusedWith(
          refusal(
            "denied",
            `a supervisor of ${claimed.toolkit} calls only ${claimed.toolkit}'s own tools and the reads every role holds, and ${call.call} is neither`,
          ),
        );
  const entry = getTendy(roster, claimed.who.tendy);
  if (entry === null)
    return refusedWith(notOnRoster(claimed.who.tendy, roster));
  if (call.within !== null)
    return entry.reach === "limited" && !holding.heldWhenLimited(call.call)
      ? refusedWith(refusal("denied", limitedCallWords(entry.name, call.call)))
      : admitted(tendyCaller(entry));
  return held(tendyCaller(entry), entry, call.call, holding);
};

export const listing = (
  caller: TendyId,
  roster: Roster,
  holding: Holding,
): ToolListing => {
  const entry = getTendy(roster, caller);
  const tools = entry === null ? [] : toolsHeld(holding.holds(entry));
  return {
    tools: tools.map((one) => ({
      call: one.call,
      input: expandToJsonSchema(one.tool.input),
    })),
  };
};

export const reachTendy = (
  caller: TendyId,
  target: TendyRef,
  roster: Roster,
): Reach => {
  const own = getTendy(roster, caller);
  if (own === null) return refusedWith(notOnRoster(caller, roster));
  const reachable: Roster = {
    entries: [own, ...treeBelow(roster, caller).filter(isListed)],
  };
  const found = tendiesNamed(target, reachable.entries).flatMap((id) =>
    reachable.entries.filter((entry) => entry.id === id),
  );
  if (found.length === 1) return { kind: "reached", entry: found[0]! };
  const ambiguous = ambiguousTendy(reachable, target);
  if (ambiguous !== null) return refusedWith(refusal("invalid", ambiguous));
  if (
    tendiesNamed(
      target,
      seenBy(roster, { kind: "tendy", tendy: caller }).entries,
    ).length > 0
  ) {
    return refusedWith(
      refusal("denied", `${target} is neither ${caller} nor a Tendy below it`),
    );
  }
  return refusedWith(
    refusal(
      {
        kind: "unknown",
        closest: closest(
          target,
          reachable.entries.map((entry) => entry.name),
        ),
      },
      `no Tendy is called ${target}`,
    ),
  );
};

export const admission = (
  roster: () => Roster,
  holding: () => Holding,
): Admit => ({
  admit: (call) => admit(call, roster(), holding()),
});
