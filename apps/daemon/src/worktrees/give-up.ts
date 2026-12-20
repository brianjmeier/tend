import type {
  Answer,
  ReportedGroup,
  View,
  WorktreeGiveUp,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { derivedToolkit } from "../../../../packages/tend/src/derived";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import type { MadeBy } from "../../../../packages/tend/src/ports";
import type { Tend } from "../../../../packages/tend/src/tend";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import { stampOf } from "../../../../packages/world/src/index";
import type { Stray, StrayGiven, Strays } from "./index";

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

const commitsWords = (commits: number): string =>
  commits === 1 ? "1 commit" : `${commits} commits`;

export const givenAnswer = (given: StrayGiven): Answer => {
  if (given.kind === "removed") return done("removed", given.at);
  if (given.kind === "unpushed")
    return refused(
      "invalid",
      `it holds ${commitsWords(given.commits)} no remote branch has`,
    );
  if (given.kind === "dirty")
    return refused("invalid", "it has changes not committed");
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

const outcome = (answer: Answer): string =>
  answer.kind === "refused" ? `Kept: ${answer.refusal.why}.` : "Given up.";

const pressed = async (tend: Tend, answer: Answer): Promise<Answer> => {
  await tend.draw(
    REGION,
    { kind: "card", items: [{ kind: "prose", markdown: outcome(answer) }] },
    "own",
  );
  await tend.mail(
    tend.caller.garden,
    `The person pressed Give up on the worktree: ${outcome(answer)}`,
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
    return pressed(
      tend,
      givenAnswer(await strays().release(input.owner, tend.signal)),
    );
  };

export const worktreesToolkit = (strays: () => Strays, here: string): Toolkit =>
  derivedToolkit(
    "worktrees.giveUp",
    "Worktrees",
    "anyRole",
    giveUpPort(strays, here),
  );
