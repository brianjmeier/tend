import {
  callerOf,
  decodeWith,
  flag,
  list,
  succeeded,
  text,
  whole,
  type Tend,
} from "tend";

import { client, faultWords, type Client, type Fault } from "../github/client";
import { absentOr, shape } from "../github/facts";
import { handedToChildren } from "../github/sign-in";
import { rulingsOf } from "./rulings";
import { startTending } from "./tender";
import {
  checkoutOf,
  faultRefusal,
  isMissingRepository,
  repoPath,
  unseenRepository,
  type Refused,
} from "./reads";
import {
  blank,
  BODY_LIMIT,
  clipped,
  invalid,
  lost,
  sentOnce,
  TITLE_LIMIT,
  wrote,
  type Wrote,
} from "./send";

export type Opening = {
  readonly owner: string;
  readonly repo: string;
  readonly head: string;
  readonly base: string;
  readonly title: string;
  readonly body: string;
};

const LOOK = `
query($owner: String!, $name: String!, $head: String!, $headRef: String!, $baseRef: String!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) {
    head: ref(qualifiedName: $headRef) { name }
    base: ref(qualifiedName: $baseRef) { name }
    pullRequests(headRefName: $head, states: OPEN, first: 20) { nodes { number url isCrossRepository } }
  }
}`;

type Open = {
  readonly number: number;
  readonly url: string;
  readonly isCrossRepository: boolean;
};

type Looked = {
  readonly head: { readonly name: string } | null;
  readonly base: { readonly name: string } | null;
  readonly pullRequests: { readonly nodes: readonly Open[] };
};

const branch = absentOr(shape<{ readonly name: string }>({ name: text }), null);

const lookShape = shape<{ readonly repository: Looked }>({
  repository: shape<Looked>({
    head: branch,
    base: branch,
    pullRequests: shape({
      nodes: list(
        shape<Open>({ number: whole, url: text, isCrossRepository: flag }),
      ),
    }),
  }),
});

const openedShape = shape<{
  readonly number: number;
  readonly html_url: string;
  readonly head: { readonly sha: string };
}>({ number: whole, html_url: text, head: shape({ sha: text }) });

const SENT_NONE = "nothing was sent";

const gone = (why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "gone",
  why,
});

const noRepository = (asked: Opening): Refused =>
  gone(`${unseenRepository(asked)}: ${SENT_NONE}`);

const blanks = (asked: Opening): string | null => {
  const empty = (["title", "head", "base"] as const)
    .filter((field) => blank(asked[field]))
    .map((field) => `the ${field}`);
  if (empty.length === 0) return null;
  return `${empty.length === 1 ? empty[0] : `${empty.slice(0, -1).join(", ")} and ${empty.at(-1)}`} cannot be empty: ${SENT_NONE}`;
};

const before = (asked: Opening): Refused | null => {
  const empty = blanks(asked);
  if (empty !== null) return invalid(empty);
  if (asked.head.includes(":"))
    return invalid(
      `${asked.head} names a branch of another repository: pr.open opens only from a branch of ${asked.owner}/${asked.repo}; ${SENT_NONE}`,
    );
  if (asked.head === asked.base)
    return invalid(
      `head and base are both ${asked.head}: a pull request merges one branch into another; ${SENT_NONE}`,
    );
  return null;
};

const look = async (
  github: Client,
  asked: Opening,
): Promise<Refused | null> => {
  const read = await github.graphql(LOOK, {
    owner: asked.owner,
    name: asked.repo,
    head: asked.head,
    headRef: `refs/heads/${asked.head}`,
    baseRef: `refs/heads/${asked.base}`,
  });
  if (read.kind === "fault")
    return isMissingRepository(read.fault)
      ? noRepository(asked)
      : faultRefusal(read.fault);
  const decoded = decodeWith(lookShape, read.value);
  if (decoded.kind === "refused")
    return faultRefusal({ kind: "decode", why: decoded.why });
  const repository = decoded.value.repository;
  const open =
    repository.pullRequests.nodes.find((one) => !one.isCrossRepository) ?? null;
  if (open !== null)
    return invalid(
      `${asked.head} already has an open pull request, #${open.number} ${open.url}: ${SENT_NONE}`,
    );
  if (repository.head === null)
    return invalid(
      `${asked.owner}/${asked.repo} has no branch ${asked.head}: push it first with branch.push; ${SENT_NONE}`,
    );
  if (repository.base === null)
    return gone(
      `${asked.owner}/${asked.repo} has no branch ${asked.base}: ${SENT_NONE}`,
    );
  return null;
};

const changedFiles = async (
  tend: Tend,
  checkout: string,
  asked: Opening,
): Promise<number | string> => {
  const output = await tend.world.processes.run(
    {
      program: "git",
      args: [
        "-C",
        checkout,
        "diff",
        "--name-only",
        "--find-renames",
        "--end-of-options",
        `refs/remotes/origin/${asked.base}...refs/remotes/origin/${asked.head}`,
      ],
      cwd: checkout,
      env: handedToChildren(tend.world.env),
      stdin: new Uint8Array(),
    },
    tend.signal,
  );
  const decoder = new TextDecoder();
  if (!succeeded(output))
    return (
      decoder.decode(output.stderr).trim() ||
      (output.exit.kind === "not-started"
        ? output.exit.why
        : `git exited ${JSON.stringify(output.exit)}`)
    );
  return decoder
    .decode(output.stdout)
    .split("\n")
    .filter((line) => line !== "").length;
};

const overMostFiles = async (
  tend: Tend,
  asked: Opening,
): Promise<Refused | null> => {
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused") return invalid(ruled.refusal.why);
  const most = ruled.rulings.mostFiles;
  if (most === null) return null;
  const changes = `the files ${asked.head} changes against ${asked.base}`;
  const checkout = checkoutOf(tend);
  if (checkout === null)
    return invalid(
      `${changes} are counted in the checkout that pushed it, and you stand in none: open it from there; ${SENT_NONE}`,
    );
  const counted = await changedFiles(tend, checkout, asked);
  if (typeof counted === "string")
    return invalid(
      `${changes} could not be counted in ${checkout}: ${counted}; ${SENT_NONE}`,
    );
  return counted > most
    ? invalid(
        `${asked.head} changes ${counted} files against ${asked.base}, more than the ${most} a pull request may change: split it into pull requests of at most ${most} files each; ${SENT_NONE}`,
      )
    : null;
};

const mayHaveLanded = (fault: Fault, asked: Opening): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "unreachable",
  why: `${faultWords(fault)}, so opening it may have landed: look with pr.find, head ${asked.head}, before you repeat it`,
});

const refusedSend = async (
  github: Client,
  fault: Fault,
  asked: Opening,
): Promise<Refused> => {
  if (fault.kind === "status" && fault.status === 404)
    return noRepository(asked);
  if (lost(fault)) return mayHaveLanded(fault, asked);
  if (fault.kind !== "status" || fault.status !== 422)
    return faultRefusal(fault);
  return (
    (await look(github, asked)) ??
    invalid(
      `GitHub answered HTTP 422 and opened nothing: ${asked.head} may have no commits that ${asked.base} lacks`,
    )
  );
};

export const open = async (tend: Tend, asked: Opening): Promise<Wrote> => {
  const refused = before(asked);
  if (refused !== null) return refused;
  const github = client(tend);
  const standing = await look(github, asked);
  if (standing !== null) return standing;
  const over = await overMostFiles(tend, asked);
  if (over !== null) return over;
  const request = {
    title: clipped(asked.title, TITLE_LIMIT),
    head: asked.head,
    base: asked.base,
    body: clipped(asked.body, BODY_LIMIT),
    draft: true,
  };
  const sent = await sentOnce(tend, github, (within) =>
    within.rest("POST", `${repoPath(asked)}/pulls`, request),
  );
  if (sent.kind === "fault") return refusedSend(github, sent.fault, asked);
  const opened = decodeWith(openedShape, sent.value);
  if (opened.kind === "refused")
    return mayHaveLanded({ kind: "decode", why: opened.why }, asked);
  const {
    number,
    html_url: url,
    head: { sha: head },
  } = opened.value;
  const unkept = await startTending(
    tend,
    { owner: asked.owner, repo: asked.repo, number },
    tend.caller.garden,
    callerOf(tend),
    asked.head,
  );
  if (unkept !== null)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `#${number} ${url} is open, and pr could not keep that you hold it (${unkept.why}): take it with pr.take`,
    };
  return wrote({ number, url, head });
};
