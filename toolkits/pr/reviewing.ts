import {
  actsFor,
  alive,
  branchRef,
  callerOf,
  decodeWith,
  defineTool,
  doneAll,
  getTendy,
  json,
  list,
  nullable,
  parseBranch,
  parseCommitId,
  parseRefName,
  quoted,
  refused,
  struct,
  succeeded,
  text,
  union,
  valueOf,
  whole,
  type Answer,
  type Json,
  type ReadingAt,
  type Tend,
  type TendyId,
} from "tend";

import { preflightClient, type Client } from "../github/client";
import { handedToChildren } from "../github/sign-in";
import { sameLogin, type PrFacts } from "../github/facts";
import { byReviewCheck, directReviewRefusal, thePersonReviews } from "./acting";
import { isReviewedFor } from "./agreed-for";
import { refusingOf, sameRef, tendersOf } from "./tender";
import { fresh, repositoryIn, type PrRef, invalid } from "./reads";
import {
  beforeReview,
  inputRefusal,
  review,
  type LineComment,
  type Verdict,
} from "./review";
import { denied, named, short, wrote, type Wrote } from "./send";
import { answered, PR, refOf, refusing } from "./tools/answers";
import {
  CHANGE_ENDED,
  findingLines,
  thenSince,
  type Receiver,
} from "../review/index";

const NONE_TO_REVIEW =
  "has no repository chosen, so a Reviewer has none whose pull requests it reviews";

export const unchosenWords = (home: boolean): string =>
  home
    ? `Home ${NONE_TO_REVIEW}: Home's is the person's to choose, so start a garden inside Home for the reviews, choose its repository with garden.chooseRepository, naming that garden, and start the Reviewer there`
    : `This garden ${NONE_TO_REVIEW}: choose one with garden.chooseRepository, garden "own" and a repository garden.repositories lists as held, then start the Reviewer again`;

export const notThisGarden = (asked: string, mine: string): string =>
  `${asked} is not this garden's repository, ${mine}: a Reviewer started here reviews only its pull requests`;

export const OWN_PULL =
  "posted as a comment that says the verdict, because GitHub takes no verdict on one's own pull request and this one was opened by the account Tend signs in with";

export const FORKED_PULL =
  "this pull request comes from a fork, so a Tendy does not read it in a checkout of its own: the person reviews it by hand";

export const notYoursWords = (ref: PrRef): string =>
  `nothing was posted on ${named(ref)}: it is not yours to review, as pr.assignReview did not give it to you`;

const GIVEN_ON = {
  approve:
    "If Tend offers approval, use the pull request’s card or the Reviewer’s card.",
  "request-changes":
    "If the pull request has a Reviewer in Tend, tell it what needs to change.",
};

const standsWords = (at: ReadingAt): string =>
  at.kind === "commit" ? at.commit : "the tip of the default branch";

export const notTheCommitWords = (asked: string, at: string): string =>
  `nothing was posted: ${short(asked)} is not the commit your checkout stands at, ${short(at)}; review the change there and name that commit`;

export const headMovedWords = (ref: PrRef, now: string): string =>
  `nothing was posted: ${named(ref)}'s head moved to ${short(now)}, and your checkout now stands at ${short(now)}; read the change again there, check each of your findings again, and review that commit`;

const unmovedWords = (ref: PrRef, now: string, why: string): string =>
  `nothing was posted: ${named(ref)}'s head moved to ${short(now)}, and your checkout could not be put there: ${why}`;

export const headPassedWords = (ref: PrRef, now: string): string =>
  `nothing was posted: ${named(ref)}'s head moved to ${short(now)}, past the commit you read, and the new head comes to you as your next round`;

const personMovedWords = (ref: PrRef, now: string, read: string): string =>
  `${named(ref)}'s head is ${short(now)} now, not ${short(read)} that you read, so this review is not posted: read it again with pr.view and pr.diff, then review the head you read`;

export const UNKEPT_REVIEWER =
  "the Reviewer was given the pull request, but that it reviews it could not be kept, so its review cannot post yet: assign it again with the same round, and the same Reviewer takes it";

export const originOf = async (
  tend: Tend,
  folder: string,
): Promise<string | null> => {
  const output = await tend.world.processes.run(
    {
      program: "git",
      args: ["-C", folder, "remote", "get-url", "origin"],
      cwd: folder,
      env: handedToChildren(tend.world.env),
      stdin: new Uint8Array(),
    },
    tend.signal,
  );
  return succeeded(output)
    ? repositoryIn(new TextDecoder().decode(output.stdout))
    : null;
};

type Mine = {
  readonly kind: "mine";
  readonly name: string;
  readonly chosen: string;
};

export const gardenRepository = async (tend: Tend): Promise<Mine | Answer> => {
  const works = valueOf(await tend.repositories(), "works", nullable(text));
  if (works.kind !== "value") return works;
  const chosen = works.value?.trim() ?? "";
  if (chosen === "")
    return refused(
      "invalid",
      unchosenWords(
        getTendy(tend.roster(), actsFor(tend.caller))?.parent === null,
      ),
    );
  const name = repositoryIn(chosen) ?? (await originOf(tend, chosen));
  return name === null
    ? refused(
        "invalid",
        `The repository this garden works in is ${chosen}, which names no repository on GitHub, nor a checkout whose origin is one: choose another on the garden's board`,
      )
    : { kind: "mine", name, chosen };
};

const isMine = (found: Mine | Answer): found is Mine => found.kind === "mine";

export const readingAtHead = (
  ref: PrRef,
  facts: Pick<PrFacts, "head" | "baseRef" | "baseHead">,
): Extract<ReadingAt, { readonly kind: "commit" }> | string => {
  const commit = parseCommitId(facts.head);
  const pulled = parseRefName(`refs/pull/${ref.number}/head`);
  const base = parseBranch(facts.baseRef);
  const against = parseCommitId(facts.baseHead);
  if (typeof commit !== "string")
    return `its head ${facts.head} is not a ${commit.name}`;
  if (typeof pulled !== "string")
    return `refs/pull/${ref.number}/head is not a ${pulled.name}`;
  if (typeof base !== "string")
    return `its base ${facts.baseRef} is not a ${base.name}`;
  if (typeof against !== "string")
    return `its base's head ${facts.baseHead} is not a ${against.name}`;
  return {
    kind: "commit",
    commit,
    base: against,
    from: { kind: "remote", refs: [pulled, branchRef(base)] },
  };
};

type Reviewable = {
  readonly kind: "reviewable";
  readonly ref: PrRef;
  readonly facts: PrFacts;
  readonly reads: Extract<ReadingAt, { readonly kind: "commit" }>;
  readonly chosen: string;
};

const reviewable = async (
  tend: Tend,
  input: PrRef,
): Promise<Reviewable | Answer> => {
  const mine = await gardenRepository(tend);
  if (!isMine(mine)) return mine;
  const asked = `${input.owner}/${input.repo}`;
  if (asked.toLowerCase() !== mine.name.toLowerCase())
    return refused("denied", notThisGarden(asked, mine.name));
  const ref = refOf(input);
  const found = await fresh(tend, ref, "review");
  if (found.kind !== "found") return refusing(found);
  if (found.facts.state !== "open")
    return refused(
      "gone",
      `${named(ref)} is ${found.facts.state}, so there is nothing to review`,
    );
  if (found.facts.fork) return refused("denied", FORKED_PULL);
  const reads = readingAtHead(ref, found.facts);
  if (typeof reads === "string" || reads.kind !== "commit")
    return refused(
      "invalid",
      `${named(ref)} cannot be read: ${typeof reads === "string" ? reads : "it has no head"}`,
    );
  return {
    kind: "reviewable",
    ref,
    facts: found.facts,
    reads,
    chosen: mine.chosen,
  };
};

const isReviewable = (found: Reviewable | Answer): found is Reviewable =>
  found.kind === "reviewable";

export const RECEIVER = "pr.reviewed";

export type Delivery =
  { readonly kind: "post" } | Extract<Receiver, { readonly kind: "tool" }>;

const POST: Delivery = { kind: "post" };

const deliveryCodec = union<Delivery>({ post: {}, tool: { tool: text } });

const DELIVERY_SHAPE =
  '{ kind: "post" } to post each review on the pull request, or { kind: "tool", tool } for the tool that receives it';

const sameDelivery = (one: Delivery, other: Delivery): boolean =>
  one.kind === other.kind &&
  (one.kind === "post" || (other.kind === "tool" && one.tool === other.tool));

const deliveryWords = (one: Delivery): string =>
  one.kind === "post" ? "post" : one.tool;

const receiverOf = (delivery: Delivery): Receiver =>
  delivery.kind === "post" ? { kind: "tool", tool: RECEIVER } : delivery;

type Assigned = PrRef & {
  readonly reviewer: string;
  readonly more: string;
  readonly then: Delivery;
};

const assigned = struct<Assigned>({
  owner: text,
  repo: text,
  number: whole,
  reviewer: text,
  more: text,
  then: deliveryCodec,
});

const ASSIGNED = "assigned/";

const assignedKey = (key: string): string => `${ASSIGNED}${key}`;

const assignedAt = async (
  tend: Tend,
  key: string,
): Promise<Assigned | null> => {
  const kept = decodeWith(
    assigned,
    thenSince(await tend.store.get(assignedKey(key)), POST),
  );
  return kept.kind === "decoded" ? kept.value : null;
};

const reviewerKey = (tendy: TendyId): string => `reviewing/${tendy}`;

type Assignment = { readonly key: string; readonly to: Assigned };

const assignmentOf = async (
  tend: Tend,
  ref: PrRef,
  reviewer: TendyId,
): Promise<Assignment | null> => {
  const key = decodeWith(text, await tend.store.get(reviewerKey(reviewer)));
  const to = key.kind === "decoded" ? await assignedAt(tend, key.value) : null;
  return key.kind === "decoded" &&
    to !== null &&
    to.reviewer === reviewer &&
    sameRef(refOf(to), ref)
    ? { key: key.value, to }
    : null;
};

export const notGivenWords = (reviewer: string, ref: PrRef): string =>
  `${reviewer} was given no ${named(ref)} by pr.assignReview, so nothing was given: name null to give it to the Reviewer it holds for you`;

export const otherThenWords = (reviewer: string, then: Delivery): string =>
  `${reviewer} was given it with then ${deliveryWords(then)}, so nothing was given: name the same then to give it its next round, or name null as reviewer for a Reviewer of your own`;

const besideKey = (url: string, by: string): string => `${url} for ${by}`;

const ownKey = async (tend: Tend, url: string): Promise<string> => {
  if (tend.caller.kind !== "tendy") return url;
  const me = tend.caller.who.tendy;
  const own = besideKey(url, me);
  if ((await assignedAt(tend, own)) !== null) return own;
  const held = await assignedAt(tend, url);
  const reviewer =
    held === null ? null : getTendy(tend.roster(), held.reviewer as TendyId);
  return reviewer !== null && reviewer.parent !== me ? own : url;
};

/** Has every Reviewer of a pull request wait for its next head while it is open, and for nothing once it ended. Safety judges each call of an act, so an act names only a Reviewer pr knows of. A look, whose calls it lets through, also finds one that an earlier version kept no note of. */
export const reviewersWait = async (
  tend: Tend,
  ref: PrRef,
  url: string,
  open: boolean,
): Promise<void> => {
  const beside = assignedKey(besideKey(url, ""));
  const given = (await tend.store.keys())
    .filter((one) => one === assignedKey(url) || one.startsWith(beside))
    .map((one) => one.slice(ASSIGNED.length));
  const isLooped =
    tend.madeBy.kind === "listener" || (await isReviewedFor(tend, ref));
  for (const key of new Set([...(isLooped ? [url] : []), ...given]))
    await tend.call("review.follow", { key, open });
};

const keyFor = async (
  tend: Tend,
  found: Reviewable,
  reviewer: string | null,
  then: Delivery,
): Promise<string | Answer> => {
  if (reviewer === null) return ownKey(tend, found.facts.url);
  const given = await assignmentOf(tend, found.ref, reviewer as TendyId);
  if (given === null)
    return refused("invalid", notGivenWords(reviewer, found.ref));
  return sameDelivery(given.to.then, then)
    ? given.key
    : refused("invalid", otherThenWords(reviewer, given.to.then));
};

export const READ_PULL =
  "read its title, description and discussion with pr.view and its checks with pr.logs.";

const againstOf = (ref: PrRef, link: string, more: string): string =>
  [
    `${named(ref)}, ${link}: ${READ_PULL}`,
    ...(more.trim() === "" ? [] : [more.trim()]),
  ].join("\n\n");

export const changeAt = (
  repository: string,
  facts: Pick<PrFacts, "head" | "baseHead">,
  reads: Extract<ReadingAt, { readonly kind: "commit" }>,
): Json => ({
  repository,
  base: facts.baseHead,
  head: facts.head,
  from: reads.from as unknown as Json,
});

const assignOn = async (
  tend: Tend,
  found: Reviewable,
  given: string | null,
  role: string,
  round: number,
  more: string,
  then: Delivery,
): Promise<Answer> => {
  const key = await keyFor(tend, found, given, then);
  if (typeof key !== "string") return key;
  const answer = await tend.call("review.assign", {
    key,
    role,
    change: changeAt(found.chosen, found.facts, found.reads),
    round,
    against: againstOf(found.ref, found.facts.url, more),
    then: receiverOf(then),
  });
  const reviewer = valueOf(answer, "reviewer", text);
  if (reviewer.kind !== "value") return answer;
  const assignedTo = doneAll({ reviewer: reviewer.value, key });
  if (getTendy(tend.roster(), reviewer.value as TendyId) === null)
    return assignedTo;
  const kept = await tend.store.put(assignedKey(key), {
    ...found.ref,
    reviewer: reviewer.value,
    more,
    then,
  });
  const indexed =
    kept.kind === "written"
      ? await tend.store.put(reviewerKey(reviewer.value as TendyId), key)
      : kept;
  return indexed.kind === "written"
    ? assignedTo
    : refused("unreachable", UNKEPT_REVIEWER);
};

type ExpectedHead =
  | { readonly kind: "current" }
  | { readonly kind: "exact"; readonly head: string };

const expectedHeadCodec = union<ExpectedHead>({
  current: {},
  exact: { head: text },
});

const HEAD_CHOICE =
  '{ kind: "current" } to review the current head, or { kind: "exact", head } to refuse if the pull request has moved';

export const assignReview = defineTool({
  says:
    'Gives a pull request of this garden\'s repository to a Reviewer in role: the first starts one under you, its checkout at the head with the base beside it, and the same head and round again answer the same Reviewer; a new head or a higher round goes to that Reviewer. reviewer names a Reviewer pr.assignReview gave this pull request, to give it its next round with the then it was given, or is null for the Reviewer it holds for you. more is said to it after the link, "" for nothing more. then is { kind: "post" } to post each review on the pull request, or { kind: "tool", tool } for the tool that receives it. expectedHead is ' +
    HEAD_CHOICE +
    ". Its answer names the Reviewer and the key its reviews are kept under, which review.reviewed reads.",
  input: {
    ...PR,
    expectedHead: {
      type: "schema",
      schema: expectedHeadCodec.schema,
      description: HEAD_CHOICE,
    },
    role: "string",
    round: "number",
    reviewer: {
      type: "schema",
      schema: { type: ["string", "null"] },
      description: "a Reviewer pr.assignReview gave this pull request, or null",
    },
    more: "string",
    then: {
      type: "schema",
      schema: { type: "object" },
      description: DELIVERY_SHAPE,
    },
  },
  onlyReads: false,
  calledBy: "anyone",
  call: async (tend, input) => {
    const expected = decodeWith(expectedHeadCodec, input.expectedHead);
    if (expected.kind === "refused")
      return refused(
        "invalid",
        `expectedHead is ${HEAD_CHOICE}: ${expected.why}`,
      );
    const then = decodeWith(deliveryCodec, input.then);
    if (then.kind !== "decoded")
      return refused("invalid", `then is ${DELIVERY_SHAPE}: ${then.why}`);
    const reviewer = decodeWith(nullable(text), input.reviewer);
    if (reviewer.kind !== "decoded")
      return refused(
        "invalid",
        `reviewer names a Reviewer pr.assignReview gave this pull request, or is null: ${reviewer.why}`,
      );
    const found = await reviewable(tend, input);
    if (!isReviewable(found)) return found;
    if (
      expected.value.kind === "exact" &&
      expected.value.head !== found.facts.head
    )
      return refused(
        "invalid",
        `${named(found.ref)} moved to ${found.facts.head} before assignment. Check that head before assigning a review.`,
      );
    return assignOn(
      tend,
      found,
      reviewer.value,
      input.role,
      input.round,
      input.more,
      then.value,
    );
  },
});

export const NOT_ASSIGNED_HERE =
  "pr assigned no review under this key, so there is nothing to post";

export const notItsReviewerWords = (key: string): string =>
  `only the Reviewer pr assigned ${key} posts its review`;

const VERDICT_OF: { readonly [verdict: string]: Verdict } = {
  approve: "approve",
  changes: "request-changes",
};

type Reviewed = {
  readonly verdict: string;
  readonly summary: string;
  readonly findings: readonly LineComment[];
};

const reviewedCodec = struct<Reviewed>({
  verdict: text,
  summary: text,
  findings: list(struct<LineComment>({ path: text, line: whole, body: text })),
});

type Changed = {
  readonly repository: string;
  readonly base: string;
  readonly head: string;
  readonly from: Json;
};

const changedCodec = struct<Changed>({
  repository: text,
  base: text,
  head: text,
  from: json,
});

const moveOn = async (
  tend: Tend,
  key: string,
  ref: PrRef,
  more: string,
  role: string,
  round: number,
  now: PrFacts,
): Promise<Answer> => {
  const reads = readingAtHead(ref, now);
  if (typeof reads === "string" || reads.kind !== "commit")
    return refused(
      "invalid",
      unmovedWords(
        ref,
        now.head,
        typeof reads === "string" ? reads : "it has no head",
      ),
    );
  const chosen = valueOf(await tend.repositories(), "works", nullable(text));
  if (chosen.kind !== "value") return chosen;
  const moved = await tend.call("review.assign", {
    key,
    role,
    change: changeAt(chosen.value ?? "", now, reads),
    round,
    against: againstOf(ref, key, more),
    then: receiverOf(POST),
  });
  return refused(
    "invalid",
    moved.kind === "refused"
      ? unmovedWords(ref, now.head, moved.refusal.why)
      : headMovedWords(ref, now.head),
  );
};

export const reviewed = defineTool({
  says: "Receives a review a Reviewer pr assigned leaves with review.post, inside that call, and posts it on the pull request: approve as an approval, changes as a request for changes, its findings as line comments.",
  input: {
    key: "string",
    change: { type: "schema", schema: { type: "object" } },
    round: "number",
    review: { type: "schema", schema: { type: "object" } },
  },
  onlyReads: false,
  calledBy: "toolkit:review",
  call: async (tend, input) => {
    const kept = await assignedAt(tend, input.key);
    if (kept === null) return refused("denied", NOT_ASSIGNED_HERE);
    if (callerOf(tend) !== kept.reviewer)
      return refused("denied", notItsReviewerWords(input.key));
    const refusal = directReviewRefusal(tend);
    if (refusal !== null) return refused("denied", refusal);
    const read = decodeWith(reviewedCodec, input.review);
    const change = decodeWith(changedCodec, input.change);
    if (read.kind !== "decoded") return refused("invalid", read.why);
    if (change.kind !== "decoded") return refused("invalid", change.why);
    const verdict = VERDICT_OF[read.value.verdict];
    if (verdict === undefined)
      return refused(
        "invalid",
        `${read.value.verdict} is no verdict pr posts: approve or changes`,
      );
    const ref = refOf(kept);
    const github = preflightClient(tend);
    const found = await fresh(tend, ref, "review", github);
    if (found.kind !== "found") return refusing(found);
    if (found.facts.head !== change.value.head)
      return moveOn(
        tend,
        input.key,
        ref,
        kept.more,
        getTendy(tend.roster(), kept.reviewer as TendyId)?.role ?? "",
        input.round,
        found.facts,
      );
    const told = answered(
      await delivering(
        tend,
        github,
        ref,
        verdict,
        read.value.summary,
        read.value.findings,
        found.facts,
      ),
    );
    return told.kind === "done" && found.facts.state !== "open"
      ? doneAll({ ...told.done, [CHANGE_ENDED]: true })
      : told;
  },
});

const openedBySignedIn = (facts: PrFacts): boolean =>
  facts.tend !== null && sameLogin(facts.tend, facts.author.login);

// The successful preflight determines whose pull this is. Reuse its
// client so a sign-in change cannot silently move the write to another account.
const posting = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  verdict: Verdict,
  body: string,
  comments: readonly LineComment[],
  facts: PrFacts,
  requireVerdict: boolean,
): Promise<Wrote> => {
  if (!openedBySignedIn(facts))
    return review(
      tend,
      github,
      ref,
      verdict,
      verdict,
      body,
      comments,
      facts.head,
    );
  if (requireVerdict && verdict !== "comment")
    return invalid(
      "The signed-in account cannot approve or request changes on its own pull request.",
    );
  const posted = await review(
    tend,
    github,
    ref,
    "comment",
    verdict,
    body,
    comments,
    facts.head,
  );
  return posted.kind === "done"
    ? wrote({ ...posted.done, why: OWN_PULL })
    : posted;
};

export const HANDED_TO_TENDER =
  "not posted: a Tendy of this garden tends this pull request, so the review went to it instead";

export const handToTender = async (
  tend: Tend,
  tender: TendyId,
  url: string,
  head: string,
  verdict: Verdict,
  summary: string,
  findings: readonly LineComment[],
): Promise<Answer> => {
  const approved = verdict === "approve";
  if (approved && findings.length === 0) return doneAll({ reviewed: verdict });
  const opening = `This garden's Reviewer read ${url} at ${short(head)}`;
  const letter = [
    approved
      ? `${opening} and approved it with optional findings. They are private to Tend. The approval does not clear anyone else's change request.`
      : `${opening} and asks for changes. Its review is handed to you here and is not on the pull request, so answer none of it there: check each finding against the code, fix what holds, and push. The same Reviewer reads the next head.`,
    ...(summary.trim() === "" ? [] : [quoted(summary.trim())]),
    ...findingLines(findings).map(quoted),
  ].join("\n");
  return approved
    ? tend.fyi(tender, letter)
    : tend.assign(tender, letter, null);
};

const liveTender = async (tend: Tend, ref: PrRef): Promise<TendyId | null> =>
  [...(await tendersOf(tend, ref))].find((one) => alive(tend, one)) ?? null;

const delivering = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  verdict: Verdict,
  body: string,
  comments: readonly LineComment[],
  facts: PrFacts,
  requireVerdict = false,
): Promise<Wrote> => {
  const tender = await liveTender(tend, ref);
  if (tender === null)
    return posting(
      tend,
      github,
      ref,
      verdict,
      body,
      comments,
      facts,
      requireVerdict,
    );
  const told = await handToTender(
    tend,
    tender,
    facts.url,
    facts.head,
    verdict,
    body,
    comments,
  );
  if (told.kind === "refused")
    return {
      kind: "refused",
      missingPull: false,
      refusing: refusingOf(told),
      why: told.refusal.why,
    };
  return wrote({ reviewed: verdict, handedTo: tender, why: HANDED_TO_TENDER });
};

const byThePerson = async (
  tend: Tend,
  ref: PrRef,
  verdict: Verdict,
  body: string,
  comments: readonly LineComment[],
  commit: string,
  requireVerdict: boolean,
): Promise<Wrote> => {
  const github = preflightClient(tend);
  const found = await fresh(tend, ref, "review", github);
  if (found.kind !== "found") return beforeReview(found);
  if (found.facts.head !== commit)
    return invalid(personMovedWords(ref, found.facts.head, commit));
  return posting(
    tend,
    github,
    ref,
    verdict,
    body,
    comments,
    found.facts,
    requireVerdict,
  );
};

const byItsReviewer = async (
  tend: Tend,
  me: TendyId,
  ref: PrRef,
  verdict: Verdict,
  body: string,
  comments: readonly LineComment[],
  commit: string,
  requireVerdict: boolean,
): Promise<Wrote> => {
  if ((await assignmentOf(tend, ref, me)) === null)
    return denied(notYoursWords(ref));
  const refusal = directReviewRefusal(tend);
  if (refusal !== null && !byReviewCheck(tend)) return denied(refusal);
  const stands = tend.readingOf(me);
  if (stands.kind === "refused") return invalid(stands.why);
  const pinned = stands.kind === "commit" && stands.commit === commit;
  const github = preflightClient(tend);
  const found = await fresh(tend, ref, "review", github);
  if (found.kind !== "found") return beforeReview(found);
  const live = found.facts.head;
  if (!pinned && live !== commit)
    return invalid(notTheCommitWords(commit, standsWords(stands)));
  if (found.facts.fork)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "denied",
      why: FORKED_PULL,
    };
  if (live !== commit)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "gone",
      why: headPassedWords(ref, live),
    };
  if (!pinned) {
    const reads = readingAtHead(ref, found.facts);
    if (typeof reads === "string")
      return invalid(unmovedWords(ref, live, reads));
    const moved = await tend.moveReading(me, reads);
    return invalid(
      moved.kind === "refused"
        ? unmovedWords(ref, live, moved.refusal.why)
        : headMovedWords(ref, live),
    );
  }
  return delivering(
    tend,
    github,
    ref,
    verdict,
    body,
    comments,
    found.facts,
    requireVerdict,
  );
};

export const reviewOnGitHub = async (
  tend: Tend,
  ref: PrRef,
  verdict: Verdict,
  body: string,
  comments: readonly LineComment[],
  commit: string,
  requireVerdict = false,
): Promise<Wrote> => {
  const unfit = inputRefusal(verdict, body, comments);
  if (unfit !== null) return unfit;
  if (tend.caller.kind === "person") {
    if (verdict !== "comment" && !thePersonReviews(tend))
      return denied(GIVEN_ON[verdict]);
    return byThePerson(
      tend,
      ref,
      verdict,
      body,
      comments,
      commit,
      requireVerdict,
    );
  }
  const me = callerOf(tend);
  if (me === null)
    return {
      kind: "refused",
      missingPull: false,
      refusing: "denied",
      why: notYoursWords(ref),
    };
  return byItsReviewer(
    tend,
    me,
    ref,
    verdict,
    body,
    comments,
    commit,
    requireVerdict,
  );
};

export const endReviewing = async (
  tend: Tend,
  tendy: TendyId,
): Promise<void> => {
  const key = decodeWith(text, await tend.store.get(reviewerKey(tendy)));
  if (
    key.kind === "decoded" &&
    (await assignedAt(tend, key.value))?.reviewer === tendy
  )
    await tend.store.remove(assignedKey(key.value));
  await tend.store.remove(reviewerKey(tendy));
};
