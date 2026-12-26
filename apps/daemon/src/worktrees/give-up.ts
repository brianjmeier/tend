import type {
  Answer,
  TendyId,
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
import { deletedWords, nestedWords } from "../../../../packages/repo/src/index";
import { parseCommitId, stampOf } from "../../../../packages/world/src/index";
import {
  changesWords,
  commitsWords,
  faultWords,
  keptWords,
  type SavedChanges,
  type Stray,
  type StrayGiven,
  type StrayLook,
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
  named: Naming,
): readonly ReportedGroup[] =>
  shown.map((one) => ({
    kind: "worktree",
    reason: one.whose === "kept" ? "kept" : "unknown",
    subject: one.at,
    words: `${
      one.whose === "kept"
        ? `${sentence(whose(named, one.owner))}'s worktree is kept`
        : "No Tendy here owns this worktree"
    }${
      one.holds.length === 0 && one.whole
        ? ""
        : `: ${nestedWords(one.holds, one.whole)}`
    }.`,
    count: 1,
    firstSeen: stampOf(one.since),
    lastSeen: stampOf(one.since),
    giveUp: { owner: one.owner, holds: one.holds, whole: one.whole },
  }));

export const givenAnswer = (given: StrayGiven | StrayLook): Answer => {
  if (given.kind === "found") return done("found", given.holds.length);
  if (given.kind === "changed")
    return refused(
      "invalid",
      `what it holds changed since it was shown: ${
        given.holds.length === 0 && given.whole
          ? "it holds no repository of its own now"
          : nestedWords(given.holds, given.whole)
      }; give it up again from what it shows now`,
    );
  if (given.kind === "removed")
    return doneAll({
      removed: given.at,
      ...(given.deleted.length === 0
        ? {}
        : { deleted: deletedWords(given.deleted) }),
      ...(given.given.kind === "archived"
        ? { commits: commitsWords(given.given.ref) }
        : {}),
      ...(given.given.changes === null
        ? {}
        : { changes: changesWords(given.given.changes) }),
    });
  if (given.kind === "known")
    return refused("invalid", "its Tendy is still working in it");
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
  pressing: WorktreeGiveUp | WorktreeDrop,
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
            input: pressing,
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
  const kept =
    given.kind === "removed"
      ? [
          ...(given.deleted.length === 0 ? [] : [deletedWords(given.deleted)]),
          ...keptWords(given.given),
        ]
      : [];
  return kept.length === 0 ? "Given up." : `Given up: ${kept.join("; ")}.`;
};

const sentence = (words: string): string =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

const elsewhere = (machine: string, what: string, does: string): Answer =>
  refused("invalid", `${what} on ${machine}; a Tendy there ${does}`);

const giveUpPort =
  (strays: () => Strays, named: Naming, here: string) =>
  async (tend: Tend, input: WorktreeGiveUp): Promise<Answer> => {
    if (input.machine !== here)
      return elsewhere(input.machine, "the worktree is", "gives it up");
    const look =
      tend.caller.kind === "tendy"
        ? await strays().look(input.owner, tend.signal)
        : null;
    if (look !== null && look.kind !== "found") return givenAnswer(look);
    const goes =
      look === null
        ? ""
        : [
            ...(look.holds.length === 0
              ? []
              : [` ${sentence(deletedWords(look.holds))}.`]),
            ...(look.whole ? [] : [` ${PARTLY}`]),
          ].join("");
    return byPress(
      tend,
      {
        region: REGION,
        ask: `Give up the worktree of ${whose(named, input.owner)}, on ${input.machine}?${goes}`,
        label: "Give up",
        tool: "worktrees.giveUp",
        proposed: GIVE_UP_PROPOSED,
        onlyYours:
          "only the person gives up a worktree, with the press worktrees.giveUp drew",
        pressed: `Give up on the worktree of ${whose(named, input.owner)}`,
      },
      look === null
        ? input
        : { ...input, shown: { holds: look.holds, whole: look.whole } },
      async () => {
        if (input.shown === null) {
          const answer = refused("invalid", UNSHOWN);
          return { answer, words: `Kept: ${UNSHOWN}.` };
        }
        const given = await strays().release(
          input.owner,
          input.shown,
          tend.signal,
        );
        const answer = givenAnswer(given);
        return { answer, words: outcome(given, answer) };
      },
    );
  };

type Naming = (tendy: TendyId) => string | null;

export const UNSHOWN =
  "a press gives a worktree up as its row or card showed it, and this one carried nothing shown: give it up from its row or its card";

const PARTLY =
  "Tend could not finish looking through it, so whatever it holds that Tend did not reach is deleted with it too.";

const UNNAMED = "a Tendy no longer on this machine's roster";

const whose = (named: Naming, tendy: TendyId): string =>
  named(tendy) ?? UNNAMED;

const counted = (count: number, one: string): string =>
  count === 1 ? `1 ${one}` : `${count} ${one}s`;

const savedLine = (named: Naming) => (one: SavedChanges) => ({
  tendy: one.tendy,
  name: whose(named, one.tendy),
  branch: one.branch,
  save: one.save,
  commit: one.commit,
  repository: one.remote,
  files: one.files,
  bytes: one.bytes,
  when: stampOf(one.when),
});

type Saving = Pick<Worktrees, "saved" | "dropSaved">;

const savedPort =
  (trees: () => Saving, named: Naming, here: string) =>
  async (_tend: Tend, input: WorktreesSavedAsked): Promise<Answer> => {
    if (input.machine !== here)
      return elsewhere(input.machine, "the saved changes are", "lists them");
    const listed = await trees().saved();
    return listed.kind === "saved"
      ? doneAll({ saved: listed.saved.map(savedLine(named)) })
      : refused("unreachable", faultWords(listed));
  };

const dropped = async (
  trees: () => Saving,
  named: Naming,
  input: WorktreeDrop,
): Promise<Pressed> => {
  const commit = parseCommitId(input.commit);
  if (typeof commit !== "string") {
    const answer = refused("invalid", `${input.commit} is not a commit id`);
    return { answer, words: `Kept: ${input.commit} is not a commit id.` };
  }
  const gone = await trees().dropSaved(
    input.tendy,
    input.branch,
    input.save,
    commit,
  );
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
          `no save ${input.save} of the changes ${whose(named, input.tendy)} left on ${input.branch} is on this machine`,
        )
      : refused(
          gone.kind === "refused" ? "gone" : "unreachable",
          faultWords(gone),
        );
  return {
    answer,
    words: `Kept: ${answer.kind === "refused" ? answer.refusal.why : ""}.`,
  };
};

const dropPort =
  (trees: () => Saving, named: Naming, here: string) =>
  async (tend: Tend, input: WorktreeDrop): Promise<Answer> => {
    if (input.machine !== here)
      return elsewhere(input.machine, "the saved changes are", "drops them");
    return byPress(
      tend,
      {
        region: "saved",
        ask: `Drop save ${input.save} of the changes ${whose(named, input.tendy)} left on ${input.branch}, on ${input.machine}? They are gone for good.`,
        label: "Drop",
        tool: "worktrees.drop",
        proposed: DROP_PROPOSED,
        onlyYours:
          "only the person drops saved changes, with the press worktrees.drop drew",
        pressed: `Drop on save ${input.save} of the changes ${whose(named, input.tendy)} left on ${input.branch}`,
      },
      input,
      () => dropped(trees, named, input),
    );
  };

export const worktreesToolkits = (
  strays: () => Strays,
  trees: () => Saving,
  named: Naming,
  here: string,
): readonly Toolkit[] => [
  derivedToolkit(
    "worktrees.giveUp",
    "Worktrees",
    "anyRole",
    giveUpPort(strays, named, here),
  ),
  derivedToolkit(
    "worktrees.saved",
    "Worktrees",
    "anyRole",
    savedPort(trees, named, here),
  ),
  derivedToolkit(
    "worktrees.drop",
    "Worktrees",
    "anyRole",
    dropPort(trees, named, here),
  ),
];
