import type {
  Answer,
  ReportedGroup,
  View,
  WorktreeGiveUp,
} from "../../../../packages/protocol/src/index";
import { done, doneAll, refused } from "../../../../packages/tend/src/answers";
import { derivedToolkit } from "../../../../packages/tend/src/derived";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import type { MadeBy } from "../../../../packages/tend/src/ports";
import type { Tend } from "../../../../packages/tend/src/tend";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import { stampOf } from "../../../../packages/world/src/index";
import {
  changesWords,
  commitsWords,
  keptWords,
  type Stray,
  type StrayGiven,
  type Strays,
} from "./index";

const WORKTREES = ToolkitId.spelled("worktrees");

const REGION = "worktrees";

export const ONLY_YOUR_PRESS =
  "only the person gives up a worktree, with the press worktrees.giveUp drew";

const PROPOSED =
  "Nothing is removed yet: the person sees the worktree on your board with a press, and you are told what their press did.";

export const strayGroups = (
  shown: readonly Stray[],
): readonly ReportedGroup[] =>
  shown.map((one) => ({
    kind: "worktree",
    reason: "unknown",
    subject: one.at,
    words: "No Tendy here owns this worktree.",
    count: 1,
    firstSeen: stampOf(one.since),
    lastSeen: stampOf(one.since),
    giveUp: { owner: one.owner },
  }));

export const givenAnswer = (given: StrayGiven): Answer => {
  if (given.kind === "removed")
    return doneAll({
      removed: given.at,
      ...(given.given.kind === "archived"
        ? { commits: commitsWords(given.given.ref) }
        : {}),
      ...(given.given.changes === null
        ? {}
        : { changes: changesWords(given.given.changes) }),
    });
  if (given.kind === "known")
    return refused("invalid", "the roster knows its Tendy");
  if (given.kind === "none") return refused("gone", "it is gone already");
  return refused("unreachable", given.why);
};

const drawnByWorktrees = (madeBy: MadeBy): boolean =>
  madeBy.kind === "pressed" &&
  madeBy.pressed.drawnBy.kind === "toolkit" &&
  madeBy.pressed.drawnBy.toolkit === WORKTREES;

const proposal = (input: WorktreeGiveUp): View => ({
  kind: "card",
  items: [
    {
      kind: "prose",
      markdown: `Give up the worktree of ${input.owner} on ${input.machine}? No Tendy here owns it.`,
    },
    {
      kind: "press",
      label: "Give up",
      tool: "worktrees.giveUp",
      input,
      open: [],
      glyph: "trash",
    },
  ],
});

const outcome = (given: StrayGiven, answer: Answer): string => {
  if (answer.kind === "refused") return `Kept: ${answer.refusal.why}.`;
  const kept = given.kind === "removed" ? keptWords(given.given) : [];
  return kept.length === 0 ? "Given up." : `Given up: ${kept.join("; ")}.`;
};

const pressed = async (tend: Tend, given: StrayGiven): Promise<Answer> => {
  const answer = givenAnswer(given);
  await tend.draw(
    REGION,
    {
      kind: "card",
      items: [{ kind: "prose", markdown: outcome(given, answer) }],
    },
    "own",
  );
  await tend.mail(
    tend.caller.garden,
    `The person pressed Give up on the worktree: ${outcome(given, answer)}`,
  );
  return answer;
};

const giveUpPort =
  (strays: () => Strays, here: string) =>
  async (tend: Tend, input: WorktreeGiveUp): Promise<Answer> => {
    if (input.machine !== here)
      return refused(
        "invalid",
        `the worktree is on ${input.machine}; a Tendy there gives it up`,
      );
    if (tend.caller.kind === "tendy") {
      const drawn = await tend.draw(REGION, proposal(input), "own");
      return drawn.kind === "done" ? done("proposed", PROPOSED) : drawn;
    }
    if (tend.caller.kind !== "person" || !drawnByWorktrees(tend.madeBy))
      return refused("denied", ONLY_YOUR_PRESS);
    return pressed(tend, await strays().release(input.owner, tend.signal));
  };

export const worktreesToolkit = (strays: () => Strays, here: string): Toolkit =>
  derivedToolkit(
    "worktrees.giveUp",
    "Worktrees",
    "anyRole",
    giveUpPort(strays, here),
  );
