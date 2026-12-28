import {
  defineTool,
  done,
  isRecord,
  parseBranch,
  refused,
  text,
  valueOf,
  type WordsDeclaration,
} from "tend";

import { PR_TOOLKIT } from "./acting";
import { readRecord } from "./record";
import { forTender, isRepository } from "./tender";
import { PR, refusing, refOf } from "./tools/answers";

export const followsRewrite: NonNullable<WordsDeclaration["follows"]> = (
  before,
  after,
  result,
) => {
  const was = before.call.input;
  const now = after.call.input;
  return (
    before.call.tool === "pr.rewrite" &&
    isRecord(was) &&
    isRecord(now) &&
    typeof result.head === "string" &&
    now.head === result.head &&
    now.branch === was.branch &&
    now.base === was.base &&
    now.action === was.action &&
    (now.action !== "squash" || now.title === was.title)
  );
};

export const rewrite = defineTool({
  says: "Only the pull request card runs this. Switch safely to the tended branch, rebase or squash it, and push only the resulting commit. A second action waits for the first push.",
  input: {
    ...PR,
    action: { type: "string", enum: ["rebase", "squash"] },
    branch: "string",
    head: "string",
    base: "string",
    title: "string",
  },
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
    const { action, base, head, title } = request;
    const branch = parseBranch(request.branch);
    if (typeof branch !== "string")
      return refused("invalid", "Invalid pull request branch.");
    const changed = () =>
      refused(
        "gone",
        "This pull request changed. Refresh the card before trying again.",
      );
    const here = await tend.worktree();
    if (here.kind !== "worktree") return refused("invalid", here.why);
    if (!isRepository(here.remote, ref)) return changed();
    const kept = await readRecord(tend, ref);
    if (kept.kind !== "kept") return refusing(kept);
    if (
      !forTender(tend, kept.record) ||
      kept.record.tending?.branch !== branch ||
      kept.record.tending.left !== null
    )
      return changed();
    if (here.branch !== branch) {
      const moved = await tend.moveWorktree(
        by,
        { kind: "branch", branch },
        "open",
      );
      if (moved.kind !== "done") return moved;
    }
    const at = { base, branch, head };
    const result =
      action === "rebase"
        ? await tend.call("branch.rebase", at)
        : await tend.call("branch.squash", { ...at, message: title });
    const rewritten = valueOf(
      result,
      action === "rebase" ? "rebased" : "squashed",
      text,
    );
    if (rewritten.kind !== "value") return rewritten;
    const sent = await tend.call("branch.push", {
      branch,
      lease: { kind: "rewrite", commit: head, head: rewritten.value },
    });
    return sent.kind === "done" ? done("head", rewritten.value) : sent;
  },
});
