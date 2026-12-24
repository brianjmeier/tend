import type { Answer, Json, TendyId } from "../../protocol/src/index";
import { GITHUB, githubRepositoryOf } from "../../world/src/github";
import type { Branch } from "../../world/src/index";
import { CallName, toolkitOf, type ToolkitId } from "./ids";

export type BranchUse = "moves" | "writes" | "creates";

export type CheckBranch = (
  by: TendyId,
  remote: string,
  branch: Branch,
  use: BranchUse,
  signal: AbortSignal | null,
) => Promise<string | null>;

// The PR toolkit owns the live assignment. Never copy it into Git's ledger.
// A standalone installation without this toolkit has only Git checkouts.
export const checkBranch =
  (
    available: (name: CallName) => boolean,
    run: (
      within: ToolkitId,
      name: CallName,
      input: Json,
      signal: AbortSignal | null,
    ) => Promise<Answer>,
  ): CheckBranch =>
  async (by, remote, branch, use, signal) => {
    if (use === "creates") return null;
    const write = CallName.spelled("pr.checkWrite");
    const name =
      use === "writes" && available(write)
        ? write
        : CallName.spelled("pr.checkBranch");
    if (!available(name)) return null;
    const project = githubRepositoryOf(GITHUB, remote);
    if (!project) return null;
    const repository = project.owner + "/" + project.name;
    const answer = await run(
      toolkitOf(name),
      name,
      name === write
        ? { by, repository, branch }
        : { by, repository, branch, linked: true },
      signal,
    );
    if (answer.kind === "done") return null;
    return answer.kind === "refused"
      ? answer.refusal.why
      : `Tend could not check who owns ${branch}.`;
  };
