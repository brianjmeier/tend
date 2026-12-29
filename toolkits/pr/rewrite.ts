import {
  atRest,
  defineTool,
  done,
  getTendy,
  isRecord,
  parseBranch,
  refused,
  type WordDetail,
  type WordsDeclaration,
} from "tend";

import { PR_TOOLKIT } from "./acting";
import { readRecord } from "./record";
import { isRepository, rewriteBy } from "./tender";
import { PR, refusing, refOf } from "./tools/answers";

type Action = WordDetail["actions"][number];

const rewriteIn = ({ call, then }: Action): Action["call"] | null =>
  [call, ...then].find((one) =>
    ["branch.rebase", "branch.squash"].includes(one.tool),
  ) ?? null;

export const followsRewrite: NonNullable<WordsDeclaration["follows"]> = (
  before,
  after,
  result,
) => {
  const was = rewriteIn(before);
  const now = rewriteIn(after);
  if (
    !was ||
    !now ||
    was.tool !== now.tool ||
    !isRecord(was.input) ||
    !isRecord(now.input) ||
    typeof result.head !== "string" ||
    now.input.branch !== was.input.branch ||
    now.input.base !== was.input.base ||
    now.input.message !== was.input.message
  )
    return false;
  if (now.input.head === result.head) return true;
  return now.input.head === was.input.head ? "retry" : false;
};

export const withRewrittenHead: NonNullable<WordsDeclaration["nextInput"]> = (
  next,
  result,
) => {
  const input = next.input;
  if (
    next.tool !== "branch.push" ||
    !isRecord(input) ||
    !isRecord(input.lease) ||
    input.lease.kind !== "rewrite"
  )
    return input;
  return {
    ...input,
    lease: { ...input.lease, head: result.rebased ?? result.squashed ?? null },
  };
};

export const prepareRewrite = defineTool({
  says: "Only the pull request card runs this. Switch safely to the tended branch before a rebase or squash.",
  input: { ...PR, branch: "string" },
  onlyReads: false,
  calledBy: "anyone",
  call: async (tend, request) => {
    if (
      tend.caller.kind !== "tendy" ||
      tend.madeBy.kind !== "offered" ||
      String(tend.madeBy.toolkit) !== PR_TOOLKIT
    )
      return refused(
        "denied",
        "Choose Rebase or Squash on the pull request card.",
      );
    const by = tend.caller.who.tendy;
    const ref = refOf(request);
    const branch = parseBranch(request.branch);
    if (typeof branch !== "string")
      return refused("invalid", "Invalid pull request branch.");
    const [here, kept] = await Promise.all([
      tend.worktree(),
      readRecord(tend, ref),
    ]);
    if (here.kind !== "worktree") return refused("invalid", here.why);
    if (kept.kind !== "kept") return refusing(kept);
    if (
      !isRepository(here.remote, ref) ||
      rewriteBy(tend, kept.record.tending, branch) !== by
    )
      return refused(
        "gone",
        "This pull request changed. Refresh the card before trying again.",
      );
    if (here.branch === branch) return done("on", branch);
    const entry = getTendy(tend.roster(), by);
    if (!entry) return refused("gone", "The Tendy is no longer available.");
    if (!atRest(entry.state))
      return refused(
        "denied",
        `${entry.name} is using ${here.branch}. Try again when it is idle.`,
      );
    return tend.moveWorktree(by, { kind: "branch", branch }, "open");
  },
});
