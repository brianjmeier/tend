import {
  sameHand,
  startAsk,
  type Answer,
  type Hand,
  type RoleId,
  type TendyId,
  type TendyReach,
  type TendyStart,
} from "../../protocol/src/index";
import { TIP } from "../../world/src/index";
import { derivedAsking } from "./derived";
import { refused } from "./answers";
import { givenRoleRefusal, limitedReachWords, type Code } from "./holding";
import type { ToolkitId } from "./ids";
import type { Toolkit } from "./toolkit";
import { getTendy, tendyAbove, type Roster, type RosterEntry } from "./ports";
import {
  HOME_STANDS_IN_NO_GARDEN,
  PLACES,
  type Place,
  type Tend,
} from "./tend";

export const NAMED_BY_A_TENDY =
  "name is what the person will know the new Tendy by: give the project or the piece of work it is for, not null";

export const startsByTheTool = (
  port: (tend: Tend, input: TendyStart) => Promise<Answer>,
): Toolkit =>
  derivedAsking(
    "tendies.start",
    "Garden",
    "anyRole",
    startAsk,
    (tend, asked) =>
      asked.name === null
        ? Promise.resolve(refused("invalid", NAMED_BY_A_TENDY))
        : port(tend, {
            ...asked,
            reads: TIP,
            tells: "starter",
            reach: "all",
          }),
  );

export type Briefed = (
  role: RoleId,
  reach: TendyReach,
  brief: string,
  parent: TendyId,
) => Answer | null;

export const tendyStartRefusal = (
  roster: Roster,
  code: Pick<Code, "role">,
  by: TendyId,
  input: TendyStart,
  briefed: Briefed,
): Place | Answer => {
  const own = getTendy(roster, by);
  if (own === null)
    return refused(
      "denied",
      `a Tendy starts another only while it stands on the roster, and ${by} does not`,
    );
  const limited = limitedStartRefusal(own);
  if (limited !== null) return limited;
  if (input.brief.trim() === "")
    return refused(
      "invalid",
      "a start needs a brief: say what the new Tendy should do",
    );
  const above = tendyAbove(own);
  const place = PLACES.find(
    (one) => (one === "inside" ? own.id : above) === input.parent,
  );
  if (place === undefined)
    return refused(
      "denied",
      above === null
        ? `${HOME_STANDS_IN_NO_GARDEN}, under its own id ${own.id}; ${input.parent} is not it`
        : `a Tendy starts another inside its own garden, under its own id ${own.id}, or beside itself in the garden it stands in, under ${above}; ${input.parent} is neither`,
    );
  return (
    givenRoleRefusal(code, own.role, input.role) ??
    briefed(input.role, input.reach, input.brief, input.parent) ??
    place
  );
};

export const limitedStartRefusal = (
  own: Pick<RosterEntry, "name" | "reach">,
): Answer | null =>
  own.reach === "limited"
    ? refused("denied", limitedReachWords(own.name, "the start"))
    : null;

export const onceRefusal = (input: TendyStart): Answer | null =>
  input.once !== null && input.once.trim() === ""
    ? refused(
        "invalid",
        "a start made once needs a key: a word of your own that names this one start",
      )
    : null;

export const HELPER_TELLS_NOBODY =
  "a helper tells nobody when it finishes: start it with tells nobody, and read what it leaves in your own code";

export const helperTellsRefusal = (input: TendyStart): Answer | null =>
  input.tells === "nobody" ? null : refused("invalid", HELPER_TELLS_NOBODY);

export const helperParentRefusal = (
  toolkit: ToolkitId,
  owner: TendyId,
  input: TendyStart,
): Answer | null =>
  input.parent === owner
    ? null
    : refused(
        "invalid",
        `a helper of ${toolkit} starts inside the garden ${toolkit} keeps, under ${owner}; ${input.parent} is not it`,
      );

export const forkWaitingWords = (name: string, starter: string): string =>
  `${name} starts as a fork of ${starter} once ${starter}'s turn ends: speak to it then`;

export type DraftOf = {
  readonly name: string;
  readonly startedBy: Hand;
  readonly above: { readonly id: TendyId; readonly name: string } | null;
};

/** Who writes on a draft and begins it: the person, the Tendy that drafted it and the one whose garden it stands in. */
export const preparerRefusal = (
  { name, startedBy, above }: DraftOf,
  by: Hand,
): Answer | null =>
  by.kind === "person" ||
  sameHand(startedBy, by) ||
  (by.kind === "tendy" && by.tendy === above?.id)
    ? null
    : refused(
        "denied",
        `${name} is a draft of another's: only the person, the Tendy that drafted it and ${above === null ? "the Tendy above it" : above.name}, whose garden it stands in, write on it and begin it`,
      );

export const notADraftWords = (name: string): string =>
  `${name} is not a draft: it has begun already, so say it to ${name} instead`;

export const nothingToGoOnWords = (name: string): string =>
  `${name} has nothing to go on: write what it is for on its board first, or say it in the brief`;
