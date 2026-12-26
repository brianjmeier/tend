import { decodeWith, flag, list, text, whole, type Tend } from "tend";

import { headMoved } from "../github/looks";

import { client } from "../github/client";
import { absentOr, shape } from "../github/facts";
import { owedAtHandIn } from "./agreeing";
import { open } from "./open";
import {
  faultRefusal,
  isMissingRepository,
  repositoryIn,
  unseenRepository,
  type Refused,
  invalid,
} from "./reads";
import { wrote, type Wrote } from "./send";

export type HandedIn = {
  readonly branch: string;
  readonly head: string;
  readonly why: string;
  readonly summary: string;
};

const LOOK = `
query($owner: String!, $name: String!, $head: String!, $headRef: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    branch: ref(qualifiedName: $headRef) { target { oid } }
    pullRequests(headRefName: $head, states: OPEN, first: 20) { nodes { number url isCrossRepository } }
  }
}`;

type Open = {
  readonly number: number;
  readonly url: string;
  readonly isCrossRepository: boolean;
};

type Looked = {
  readonly defaultBranchRef: { readonly name: string } | null;
  readonly branch: { readonly target: { readonly oid: string } } | null;
  readonly pullRequests: { readonly nodes: readonly Open[] };
};

const lookShape = shape<{ readonly repository: Looked }>({
  repository: shape<Looked>({
    defaultBranchRef: absentOr(
      shape<{ readonly name: string }>({ name: text }),
      null,
    ),
    branch: absentOr(
      shape<{ readonly target: { readonly oid: string } }>({
        target: shape({ oid: text }),
      }),
      null,
    ),
    pullRequests: shape({
      nodes: list(
        shape<Open>({ number: whole, url: text, isCrossRepository: flag }),
      ),
    }),
  }),
});

export const HANDED_IN_BY_A_BUILDER =
  "pr.handedIn receives a Builder's hand-in, inside the Builder's own call to build.handIn";

export const notTheTipWords = (
  branch: string,
  head: string,
  tip: string,
): string =>
  `${head} is not the tip of ${branch} on GitHub, which is ${tip}: push the branch, then hand in its head`;

export const notPushedWords = (repository: string, branch: string): string =>
  `${repository} has no branch ${branch}: push it first with branch.push, then hand in`;

const titleOf = (summary: string): string =>
  summary.trim().split("\n")[0]!.trim();

export const handedIn = async (tend: Tend, asked: HandedIn): Promise<Wrote> => {
  if (tend.caller.kind !== "tendy")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "denied",
      why: HANDED_IN_BY_A_BUILDER,
    };
  const here = await tend.worktree();
  if (here.kind === "none") return invalid(here.why);
  const repository = repositoryIn(here.remote);
  if (repository === null)
    return wrote({ number: null, url: null, opened: false });
  const [owner, repo] = repository.split("/") as [string, string];
  const owed = await owedAtHandIn(tend, owner, repo, asked.branch, asked.head);
  if (owed.kind === "refused") return owed;
  const read = await client(tend).graphql(LOOK, {
    owner,
    name: repo,
    head: asked.branch,
    headRef: `refs/heads/${asked.branch}`,
  });
  if (read.kind === "fault")
    return isMissingRepository(read.fault)
      ? ({
          kind: "refused",
          missingPull: false,
          refusing: "gone",
          why: unseenRepository({ owner, repo }),
        } satisfies Refused)
      : faultRefusal(read.fault);
  const decoded = decodeWith(lookShape, read.value);
  if (decoded.kind === "refused")
    return faultRefusal({ kind: "decode", why: decoded.why });
  const looked = decoded.value.repository;
  if (looked.branch === null)
    return invalid(notPushedWords(repository, asked.branch));
  if (looked.branch.target.oid !== asked.head)
    return invalid(
      notTheTipWords(asked.branch, asked.head, looked.branch.target.oid),
    );
  headMoved(tend);
  const standing = looked.pullRequests.nodes.find(
    (one) => !one.isCrossRepository,
  );
  if (standing !== undefined)
    return wrote({
      number: standing.number,
      url: standing.url,
      opened: false,
      owes: owed.owes,
    });
  if (looked.defaultBranchRef === null)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "gone",
      why: `${repository} has no default branch to open a pull request into`,
    };
  const opened = await open(tend, {
    owner,
    repo,
    head: asked.branch,
    base: looked.defaultBranchRef.name,
    title: titleOf(asked.summary),
    body: `${asked.why.trim()}\n\n${asked.summary.trim()}`,
  });
  return opened.kind === "done"
    ? wrote({
        number: opened.done["number"]!,
        url: opened.done["url"]!,
        opened: true,
        owes: owed.owes,
      })
    : opened;
};
