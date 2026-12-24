import type {
  Answer,
  ReportedGroup,
  WorktreeDrop,
  WorktreeGiveUp,
  WorktreesSavedAsked,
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
  faultWords,
  keptWords,
  type SavedChanges,
  type Stray,
  type StrayGiven,
  type Strays,
  type Worktrees,
} from "./index";

const WORKTREES = ToolkitId.spelled("worktrees");

const REGION = "worktrees";

const GIVE_UP_PROPOSED =
  "Nothing is removed yet: the person sees the worktree on your board with a press, and you are told what their press did.";

const DROP_PROPOSED =
  "Nothing is dropped yet: the person sees the saved changes on your board with a press, and you are told what their press did.";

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

type Press = {
  readonly region: string;
  readonly ask: string;
  readonly label: string;
  readonly tool: string;
  readonly proposed: string;
  readonly onlyYours: string;
  readonly pressed: string;
};

type Pressed = { readonly answer: Answer; readonly words: string };

const byPress = async (
  tend: Tend,
  press: Press,
  input: WorktreeGiveUp | WorktreeDrop,
  act: () => Promise<Pressed>,
): Promise<Answer> => {
  if (tend.caller.kind === "tendy") {
    const drawn = await tend.draw(
      press.region,
      {
        kind: "card",
        items: [
          { kind: "prose", markdown: press.ask },
          {
            kind: "press",
            label: press.label,
            tool: press.tool,
            input,
            open: [],
            glyph: "trash",
          },
        ],
      },
      "own",
    );
    return drawn.kind === "done" ? done("proposed", press.proposed) : drawn;
  }
  if (tend.caller.kind !== "person" || !drawnByWorktrees(tend.madeBy))
    return refused("denied", press.onlyYours);
  const { answer, words } = await act();
  await tend.draw(
    press.region,
    { kind: "card", items: [{ kind: "prose", markdown: words }] },
    "own",
  );
  await tend.mail(
    tend.caller.garden,
    `The person pressed ${press.pressed}: ${words}`,
  );
  return answer;
};

const outcome = (given: StrayGiven, answer: Answer): string => {
  if (answer.kind === "refused") return `Kept: ${answer.refusal.why}.`;
  const kept = given.kind === "removed" ? keptWords(given.given) : [];
  return kept.length === 0 ? "Given up." : `Given up: ${kept.join("; ")}.`;
};

const elsewhere = (machine: string, what: string, does: string): Answer =>
  refused("invalid", `${what} on ${machine}; a Tendy there ${does}`);

const giveUpPort =
  (strays: () => Strays, here: string) =>
  async (tend: Tend, input: WorktreeGiveUp): Promise<Answer> => {
    if (input.machine !== here)
      return elsewhere(input.machine, "the worktree is", "gives it up");
    return byPress(
      tend,
      {
        region: REGION,
        ask: `Give up the worktree of ${input.owner} on ${input.machine}? No Tendy here owns it.`,
        label: "Give up",
        tool: "worktrees.giveUp",
        proposed: GIVE_UP_PROPOSED,
        onlyYours:
          "only the person gives up a worktree, with the press worktrees.giveUp drew",
        pressed: "Give up on the worktree",
      },
      input,
      async () => {
        const given = await strays().release(input.owner, tend.signal);
        const answer = givenAnswer(given);
        return { answer, words: outcome(given, answer) };
      },
    );
  };

const counted = (count: number, one: string): string =>
  count === 1 ? `1 ${one}` : `${count} ${one}s`;

const savedLine = (one: SavedChanges) => ({
  tendy: one.tendy,
  branch: one.branch,
  repository: one.remote,
  files: one.files,
  bytes: one.bytes,
  when: stampOf(one.when),
});

type Saving = Pick<Worktrees, "saved" | "dropSaved">;

const savedPort =
  (trees: () => Saving, here: string) =>
  async (_tend: Tend, input: WorktreesSavedAsked): Promise<Answer> => {
    if (input.machine !== here)
      return elsewhere(input.machine, "the saved changes are", "lists them");
    const listed = await trees().saved();
    return listed.kind === "saved"
      ? doneAll({ saved: listed.saved.map(savedLine) })
      : refused("unreachable", faultWords(listed));
  };

const dropped = async (
  trees: () => Saving,
  input: WorktreeDrop,
): Promise<Pressed> => {
  const gone = await trees().dropSaved(input.tendy, input.branch);
  if (gone.kind === "dropped") {
    const { ref, files, bytes } = gone.saved;
    return {
      answer: doneAll({ dropped: ref, files, bytes }),
      words: `dropped ${ref}, ${counted(files, "file")} of ${counted(bytes, "byte")}.`,
    };
  }
  const answer =
    gone.kind === "none"
      ? refused(
          "gone",
          `no changes of ${input.tendy} on ${input.branch} are saved on this machine`,
        )
      : refused("unreachable", faultWords(gone));
  return {
    answer,
    words: `Kept: ${answer.kind === "refused" ? answer.refusal.why : ""}.`,
  };
};

const dropPort =
  (trees: () => Saving, here: string) =>
  async (tend: Tend, input: WorktreeDrop): Promise<Answer> => {
    if (input.machine !== here)
      return elsewhere(input.machine, "the saved changes are", "drops them");
    return byPress(
      tend,
      {
        region: "saved",
        ask: `Drop the changes of ${input.tendy} saved on ${input.branch} on ${input.machine}? They are gone for good.`,
        label: "Drop",
        tool: "worktrees.drop",
        proposed: DROP_PROPOSED,
        onlyYours:
          "only the person drops saved changes, with the press worktrees.drop drew",
        pressed: `Drop on the changes of ${input.tendy} saved on ${input.branch}`,
      },
      input,
      () => dropped(trees, input),
    );
  };

export const worktreesToolkits = (
  strays: () => Strays,
  trees: () => Saving,
  here: string,
): readonly Toolkit[] => [
  derivedToolkit(
    "worktrees.giveUp",
    "Worktrees",
    "anyRole",
    giveUpPort(strays, here),
  ),
  derivedToolkit(
    "worktrees.saved",
    "Worktrees",
    "anyRole",
    savedPort(trees, here),
  ),
  derivedToolkit(
    "worktrees.drop",
    "Worktrees",
    "anyRole",
    dropPort(trees, here),
  ),
];
