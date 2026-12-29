import { basename, extname, join, normalize } from "node:path";

import {
  titled,
  decodeWith,
  flag,
  isRecord,
  refused,
  quoted,
  stampOf,
  type Answer,
  succeeded,
  text,
  union,
  type Json,
  type Tend,
} from "tend";

import { client, faultWords, type Client, type Fault } from "../github/client";
import { handedToChildren } from "../github/sign-in";
import {
  absentOr,
  AT_ANY_HEAD,
  dismissalOf,
  foundOf,
  mention,
  shape,
  type PrFacts,
} from "../github/facts";
import { commented, ownWords, replied, type Reply } from "../garden/voice";
import { drawSeed } from "./progress";
import {
  discussion,
  fresh,
  invalid,
  READ_STALL_MS,
  type PrRef,
  type Refused,
} from "./reads";
import {
  REFUSED_BY_GITHUB,
  reviewerOf,
  sameReviewer,
  together,
} from "./reviewers";
import { readRecord } from "./record";
import { dismissalChoices } from "./gates";
import { decisionKey, dismissalAction, rememberDismissal } from "./dismissals";
import { actingOf, byWatch } from "./acting";
import { atWrite, type Local } from "./at-write";
import { watchAsks } from "./asking";
import { afterBot, CLEAR, hold, release } from "./after-bot";
import { unedited } from "./depends";
import { closesFence, opensFence, underOf } from "./fences";
import { answerMarker } from "./owes";
import { headMovedWords } from "./landing";
import {
  attemptClaimed,
  leftWords,
  replanned,
  unmoved,
  watchNo,
} from "./outvoted-plan";
import { peopleAfterBotOf, rulingsOf } from "./rulings";
import { forTender } from "./tender";
import {
  answeredRefusal,
  blank,
  denied,
  BODY_LIMIT,
  clipped,
  commentsPath,
  named,
  pullPath,
  sentOnce,
  short,
  stops,
  TITLE_LIMIT,
  urlOf,
  wrote,
  wroteRefusal,
  type Wrote,
} from "./send";

export type Change =
  | { readonly kind: "title"; readonly title: string }
  | { readonly kind: "body"; readonly body: string }
  | { readonly kind: "both"; readonly title: string; readonly body: string };

export const changeCodec = union<Change>({
  title: { title: text },
  body: { body: text },
  both: { title: text, body: text },
});

export const edit = async (
  tend: Tend,
  ref: PrRef,
  change: Change,
): Promise<Wrote> => {
  if (change.kind !== "body" && blank(change.title))
    return invalid("a pull request's title cannot be empty");
  const fields = {
    ...(change.kind === "body"
      ? {}
      : { title: clipped(change.title, TITLE_LIMIT) }),
    ...(change.kind === "title"
      ? {}
      : { body: clipped(change.body, BODY_LIMIT) }),
  };
  const sent = await sentOnce(tend, client(tend), (github) =>
    github.rest("PATCH", pullPath(ref), fields),
  );
  if (sent.kind === "fault") return wroteRefusal(sent.fault, ref, "the edit");
  return wrote({ changed: Object.keys(fields), url: urlOf(sent.value) });
};

const ADD_REPLY = `
mutation($thread: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { url } }
}`;

const RESOLVE = `
mutation($thread: ID!) {
  resolveReviewThread(input: { threadId: $thread }) { thread { id isResolved } }
}`;

const DISMISS = `
mutation($review: ID!, $message: String!) {
  dismissPullRequestReview(input: { pullRequestReviewId: $review, message: $message }) { pullRequestReview { id state } }
}`;

const replyUrl = shape<{
  readonly addPullRequestReviewThreadReply: {
    readonly comment: { readonly url: string };
  };
}>({
  addPullRequestReviewThreadReply: shape({ comment: shape({ url: text }) }),
});

const threadReplyUrl = (value: Json): string => {
  const read = decodeWith(replyUrl, value);
  return read.kind === "decoded"
    ? read.value.addPullRequestReviewThreadReply.comment.url
    : "";
};

const foreignThread = (ref: PrRef, thread: string): string =>
  `${named(ref)} has no review thread ${thread}: pr.view lists its threads; nothing was sent for it`;

const ownsThread = (facts: PrFacts, thread: string): boolean =>
  facts.threads.some((one) => one.id === thread);

export const NO_COMMIT =
  'a reply with outcome "fixed" names in commit the hash of the commit that fixed it; nothing was sent for it';

type OnThread = {
  readonly thread: string;
  readonly body: string;
  readonly resolve: boolean;
};

type OnFinding = { readonly finding: string; readonly body: string };

type Outcomes<On> =
  | ({ readonly kind: "fixed"; readonly commit: string } & On)
  | ({ readonly kind: "left as it is" } & On)
  | ({ readonly kind: "asked" } & On);

type ReplyKind =
  | Outcomes<OnThread>
  | Outcomes<OnFinding>
  | { readonly kind: "comment"; readonly body: string };

export type ReplyItem = ReplyKind extends infer One
  ? One extends { readonly kind: infer Outcome }
    ? Omit<One, "kind"> & { readonly outcome: Outcome }
    : never
  : never;

const ON_THREAD = { thread: text, body: text, resolve: flag };

const replyKind = union<ReplyKind>({
  fixed: { ...ON_THREAD, commit: text },
  "left as it is": ON_THREAD,
  asked: ON_THREAD,
  comment: { body: text },
});

const ON_FINDING = { finding: text, body: text };

const findingKind = union<Outcomes<OnFinding>>({
  fixed: { ...ON_FINDING, commit: text },
  "left as it is": ON_FINDING,
  asked: ON_FINDING,
});

const variant = (
  outcome: string,
  fields: Readonly<Record<string, Json>>,
): Json => ({
  type: "object",
  properties: { outcome: { const: outcome }, ...fields },
  required: ["outcome", ...Object.keys(fields)],
  additionalProperties: false,
});

const STRING = { type: "string" };

const THREAD_FIELDS = {
  thread: {
    type: "string",
    description: "The review thread it answers, by its id from pr.view.",
  },
  body: STRING,
  resolve: {
    type: "boolean",
    description: "Whether to resolve the thread once the reply is sent.",
  },
};

const FINDING_FIELDS = {
  finding: {
    type: "string",
    description:
      "The finding with no thread it answers, as pr.owes names it: comment-review:, comment: or approval: and its id.",
  },
  body: STRING,
};

const COMMIT_FIELD = {
  commit: {
    type: "string",
    description: "The hash of the commit that fixed it.",
  },
};

export const REPLY_SCHEMA: Json = {
  oneOf: [
    variant("fixed", { ...THREAD_FIELDS, ...COMMIT_FIELD }),
    variant("left as it is", THREAD_FIELDS),
    variant("asked", THREAD_FIELDS),
    variant("fixed", { ...FINDING_FIELDS, ...COMMIT_FIELD }),
    variant("left as it is", FINDING_FIELDS),
    variant("asked", FINDING_FIELDS),
    variant("comment", { body: STRING }),
  ],
};

export type ReadReply =
  | { readonly kind: "decoded"; readonly value: ReplyItem }
  | { readonly kind: "refused"; readonly why: string };

export const decodeReply = (value: Json): ReadReply => {
  if (!isRecord(value))
    return { kind: "refused", why: "a reply is an object with its outcome" };
  const { outcome, ...rest } = value;
  const read = decodeWith<ReplyKind>(
    "finding" in rest ? findingKind : replyKind,
    {
      kind: outcome,
      ...rest,
    },
  );
  if (read.kind === "refused")
    return {
      kind: "refused",
      why: `outcome is fixed (thread, commit, body, resolve), left as it is or asked (thread, body, resolve), or comment (body); a finding with no thread is answered with finding in place of thread and no resolve: ${read.why.replace("value.kind", "outcome")}`,
    };
  const { kind, ...fields } = read.value;
  return { kind: "decoded", value: { outcome: kind, ...fields } as ReplyItem };
};

const COMMIT = /^[0-9a-f]{7,40}$/i;

const replyOf = (
  item: Exclude<ReplyItem, { readonly outcome: "comment" }>,
  login: string | null,
  sentBy: "tendy" | "person",
): Reply | string => {
  if (item.outcome === "fixed")
    return COMMIT.test(item.commit.trim())
      ? { kind: "fixed", commit: item.commit.trim() }
      : NO_COMMIT;
  if (item.outcome === "asked") return { kind: "asked", login };
  return { kind: "left as it is", sentBy };
};

const toOf = (item: ReplyItem): string => {
  if (item.outcome === "comment") return "comment";
  return "finding" in item ? item.finding : item.thread;
};

const THREADLESS = /^(?:comment-review|comment|approval):\S+$/;

const foreignFinding = (ref: PrRef, finding: string): string =>
  THREADLESS.test(finding)
    ? `${named(ref)} has no finding ${finding}: pr.owes names its findings; nothing was sent for it`
    : `a finding with no thread is named as pr.owes names it, comment-review:, comment: or approval: and its id, not ${finding}; a thread is answered by thread; nothing was sent for it`;

const ownsFinding = (facts: PrFacts, finding: string): boolean =>
  THREADLESS.test(finding) && foundOf(facts, AT_ANY_HEAD, finding) !== null;

type Where =
  | {
      readonly kind: "thread";
      readonly thread: string;
      readonly resolve: boolean;
    }
  | { readonly kind: "conversation"; readonly marker: string | null };

const whereOf = (item: ReplyItem): Where => {
  if (item.outcome === "comment") return { kind: "conversation", marker: null };
  return "finding" in item
    ? { kind: "conversation", marker: answerMarker(item.finding) }
    : { kind: "thread", thread: item.thread, resolve: item.resolve };
};

const marked = (words: string, marker: string | null): string =>
  marker === null
    ? clipped(words, BODY_LIMIT)
    : `${marker}\n\n${clipped(words, BODY_LIMIT - marker.length - 2)}`;

type ItemAnswer =
  | { readonly kind: "item"; readonly item: { readonly [field: string]: Json } }
  | { readonly kind: "stop"; readonly refused: Refused };

const replyOne = async (
  tend: Tend,
  github: Client,
  ref: PrRef,
  facts: PrFacts,
  item: ReplyItem,
): Promise<ItemAnswer> => {
  const to = toOf(item);
  const failed = (why: string): ItemAnswer => ({
    kind: "item",
    item: { to, ok: false, why },
  });
  if (blank(item.outcome === "fixed" ? item.body : ownWords(item.body)))
    return failed("the reply's body is empty; nothing was sent for it");
  const where = whereOf(item);
  if (where.kind === "thread" && !ownsThread(facts, where.thread))
    return failed(foreignThread(ref, where.thread));
  if ("finding" in item && !ownsFinding(facts, item.finding))
    return failed(foreignFinding(ref, item.finding));
  const sentBy = tend.caller.kind === "person" ? "person" : "tendy";
  const reply =
    item.outcome === "comment" ? null : replyOf(item, facts.tend, sentBy);
  if (typeof reply === "string") return failed(reply);
  const body = marked(
    reply === null
      ? commented(item.body)
      : replied(reply, drawSeed(tend.world), item.body),
    where.kind === "conversation" ? where.marker : null,
  );
  const sent = await sentOnce(tend, github, (within) =>
    where.kind === "conversation"
      ? within.rest("POST", commentsPath(ref), { body })
      : within.graphql(ADD_REPLY, { thread: where.thread, body }),
  );
  if (sent.kind === "fault" && stops(sent.fault))
    return {
      kind: "stop",
      refused: wroteRefusal(sent.fault, ref, "the reply"),
    };
  if (sent.kind === "fault")
    return failed(wroteRefusal(sent.fault, ref, "the reply").why);
  if (where.kind === "conversation" || !where.resolve)
    return {
      kind: "item",
      item: {
        to,
        ok: true,
        posted:
          where.kind === "conversation"
            ? urlOf(sent.value)
            : threadReplyUrl(sent.value),
      },
    };
  const url = threadReplyUrl(sent.value);
  const resolved = await sentOnce(tend, github, (within) =>
    within.graphql(RESOLVE, { thread: where.thread }),
  );
  if (resolved.kind === "fault")
    return {
      kind: "item",
      item: {
        to,
        ok: true,
        posted: url,
        resolved: false,
        why: wroteRefusal(resolved.fault, ref, "resolving the thread").why,
      },
    };
  return { kind: "item", item: { to, ok: true, posted: url, resolved: true } };
};

export const REPLIES_WITHIN_MS = 30_000;

const UNSENT =
  "not sent: reading the pull request and sending the replies before it took the time pr.reply has; send this one again";

export const reply = async (
  tend: Tend,
  ref: PrRef,
  replies: readonly ReplyItem[],
): Promise<Wrote> => {
  if (replies.length === 0) return invalid("pr.reply needs at least one reply");
  const clock = tend.world.clock;
  const until = clock.now() + REPLIES_WITHIN_MS;
  const github = client(tend);
  const found = await discussion(github, ref);
  if (found.kind !== "found") return found;
  const results: { readonly [field: string]: Json }[] = [];
  let stopped = false;
  for (const item of replies) {
    const to = toOf(item);
    if (stopped || clock.now() >= until) {
      results.push({
        to,
        ok: false,
        why: stopped
          ? "not sent because GitHub refused an earlier reply"
          : UNSENT,
      });
    } else {
      const answered = await replyOne(tend, github, ref, found.facts, item);
      if (answered.kind === "item") results.push(answered.item);
      else {
        if (results.length === 0) return answered.refused;
        results.push({ to, ok: false, why: answered.refused.why });
        stopped = true;
      }
    }
  }
  return wrote({
    posted: results.filter((one) => one.ok === true).length,
    of: results.length,
    results,
  });
};

export const resolve = async (
  tend: Tend,
  ref: PrRef,
  threads: readonly string[],
): Promise<Wrote> => {
  if (threads.length === 0)
    return invalid("pr.resolve needs at least one thread");
  const github = client(tend);
  const found = await discussion(github, ref);
  if (found.kind !== "found") return found;
  const results: { readonly [field: string]: Json }[] = [];
  for (const thread of threads) {
    const standing =
      found.facts.threads.find((one) => one.id === thread) ?? null;
    if (standing === null)
      results.push({ thread, ok: false, why: foreignThread(ref, thread) });
    else if (standing.resolved)
      results.push({
        thread,
        ok: true,
        why: "it was already resolved; nothing was sent",
      });
    else {
      const sent = await sentOnce(tend, github, (within) =>
        within.graphql(RESOLVE, { thread }),
      );
      if (sent.kind === "fault" && stops(sent.fault))
        return wroteRefusal(sent.fault, ref, "resolving the thread");
      results.push(
        sent.kind === "fault"
          ? {
              thread,
              ok: false,
              why: wroteRefusal(sent.fault, ref, "resolving the thread").why,
            }
          : { thread, ok: true },
      );
    }
  }
  return wrote({
    resolved: results.filter((one) => one.ok === true).length,
    of: results.length,
    results,
  });
};

const DISMISSABLE: readonly string[] = ["APPROVED", "CHANGES_REQUESTED"];

export const ONLY_THE_PERSON_DISMISSES =
  "only the person's own press dismisses a review, and pr's watch may dismiss an outvoted change request by itself: ask the person for any other; nothing was dismissed";

const watchClaim = async (
  tend: Tend,
  ref: PrRef,
  facts: PrFacts,
  review: string,
  head: string,
): Promise<Wrote | null> => {
  const claimed = await atWrite<Wrote | null>(tend, ref, (local) => {
    const stop = replanned(
      tend,
      local,
      ref,
      facts,
      (now) =>
        now.kind === "dismiss" && now.review.id === review && now.head === head,
      `dismiss review ${review} at ${short(head)}`,
      "dismissed",
    );
    if (stop !== null) return unedited(stop);
    if (!facts.tend)
      return unedited(denied("GitHub did not identify the dismissal account."));
    const others = new Map(
      attemptClaimed(local, review, head, tend.world.clock.now()),
    );
    const key = decisionKey(
      ref,
      review,
      "CHANGES_REQUESTED",
      facts.tend,
      "person",
    );
    if (local.kept(key) !== true) others.set(key, false);
    return { ...unedited(null), others };
  });
  return claimed.kind === "refused" ? claimed : claimed.value;
};

const dismissRefusal = (
  ref: PrRef,
  facts: PrFacts,
  review: string,
  head: string,
): Wrote | null => {
  if (facts.head !== head)
    return invalid(headMovedWords(ref.number, head, facts.head, "dismiss"));
  const standing = facts.reviews.find((one) => one.id === review) ?? null;
  if (standing === null)
    return invalid(
      `${named(ref)} has no review ${review}: pr.view lists its reviews; nothing was sent`,
    );
  return DISMISSABLE.includes(standing.state)
    ? null
    : invalid(
        `${named(ref)}'s review ${review} is ${standing.state}: GitHub dismisses only an approval or a change request`,
      );
};

export const dismiss = async (
  tend: Tend,
  ref: PrRef,
  review: string,
  head: string,
  message: string,
): Promise<Wrote> => {
  if (blank(ownWords(message)))
    return invalid(
      "pr.dismiss needs a message saying why: GitHub shows it on the pull request",
    );
  const automatic = byWatch(tend);
  if (!automatic && actingOf(tend).kind !== "person")
    return denied(ONLY_THE_PERSON_DISMISSES);
  const github = client(tend);
  const found = await fresh(tend, ref, "all", github);
  if (found.kind !== "found") return found;
  const facts = found.facts;
  const stopped = automatic
    ? await watchClaim(tend, ref, facts, review, head)
    : dismissRefusal(ref, facts, review, head);
  if (stopped !== null) return stopped;
  const sent = await sentOnce(tend, github, (within) =>
    within.graphql(DISMISS, {
      review,
      message: clipped(commented(message), BODY_LIMIT),
    }),
  );
  if (sent.kind === "fault")
    return watchNo(tend, answeredRefusal(sent.fault, ref, "the dismissal"));
  const standing = facts.reviews.find((one) => one.id === review);
  const done = {
    dismissed: review,
    was: standing?.state ?? null,
    by: standing?.by?.login ?? null,
  };
  if (!standing || facts.tend === null) return wrote(done);
  const payload = isRecord(sent.value)
    ? sent.value.dismissPullRequestReview
    : null;
  const result = isRecord(payload) ? payload.pullRequestReview : null;
  const confirmed =
    isRecord(result) && result.id === review && result.state === "DISMISSED";
  const kept =
    confirmed &&
    (await rememberDismissal(
      tend,
      ref,
      review,
      standing.state,
      facts.tend,
      automatic ? "watch" : "person",
    ));
  if (automatic)
    return wrote(
      kept
        ? done
        : {
            ...done,
            troubles: [
              "dismissed, but Tend could not keep that it did, so the person confirms it on the pull request card",
            ],
          },
    );
  if (!confirmed)
    return denied(
      "GitHub did not confirm the named dismissal. Check the pull request before trying again.",
    );
  return kept
    ? wrote(done)
    : denied(
        "GitHub dismissed the review, but Tend could not keep your decision. Confirm the dismissal on the pull request card.",
      );
};

export const confirmDismissal = async (
  tend: Tend,
  ref: PrRef,
  review: string,
  head: string,
): Promise<Wrote> => {
  if (actingOf(tend).kind !== "person")
    return denied("Only the person can confirm a dismissal.");
  const found = await fresh(tend, ref, "all");
  if (found.kind !== "found") return found;
  const facts = found.facts;
  const actor = dismissalOf(facts, review)?.by;
  if (
    facts.head !== head ||
    !actor ||
    !dismissalChoices(facts).some(
      (one) => one.id === review && one.state === "DISMISSED",
    )
  )
    return invalid(
      "That dismissal is no longer awaiting confirmation on this commit. Refresh the pull request.",
    );
  return (await rememberDismissal(
    tend,
    ref,
    review,
    "CHANGES_REQUESTED",
    actor.login,
    "person",
  ))
    ? wrote({ confirmed: review })
    : denied(
        "Tend could not keep your confirmation. Refresh the pull request and try again.",
      );
};

export const requestDismissal = async (
  tend: Tend,
  ref: PrRef,
  review: string,
  head: string,
  message: string,
): Promise<Answer> => {
  const held = await readRecord(tend, ref);
  if (
    tend.caller.kind !== "tendy" ||
    held.kind !== "kept" ||
    !forTender(tend, held.record)
  )
    return refused(
      "denied",
      "Only the Tendy tending this pull request can ask you about a dismissal.",
    );
  if (blank(ownWords(message)) || message.length > 2000)
    return refused("invalid", "Give a reason of at most 2,000 characters.");
  const found = await fresh(tend, ref, "all");
  if (found.kind !== "found") return refused(found.refusing, found.why);
  const facts = found.facts;
  const choice = dismissalChoices(facts).find((one) => one.id === review);
  if (!choice || facts.head !== head)
    return refused(
      "invalid",
      "That change request is no longer outstanding on this commit. Check pr.view.",
    );
  const confirmation = choice.state === "DISMISSED";
  const action = dismissalAction(ref, facts, choice, message);
  const who = mention(choice.by);
  return tend.trouble({
    key: `dismiss-${review}-${head}`,
    holdsUp: `The change request from ${who} on ${titled(facts.title, named(ref))}`,
    context: `${titled(facts.title, facts.url)} at ${short(head)}. ${who} requested changes in review ${review}.\n\n${confirmation ? "GitHub already shows this dismissal under the shared login." : "The dismissal will be public on GitHub with this reason."}\n${quoted(message)}`,
    questions: [
      {
        question: action.question,
        options: [
          {
            label: action.label,
            consequence: action.consequence,
            call: action.call,
            lean: false,
            whole: null,
          },
          {
            label: "Leave it",
            lean: false,
            whole: null,
            call: null,
            consequence: "Leave the review and its status unchanged.",
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "nothing" },
    answerBy: stampOf(tend.world.clock.now() + 24 * 60 * 60_000),
  });
};

const orgOf = (team: string): string => team.slice(0, team.indexOf("/"));

const foreignTeam = (
  ref: PrRef,
  reviewers: readonly string[],
): Refused | null => {
  const team =
    reviewers.find(
      (one) =>
        one.includes("/") &&
        orgOf(one).toLowerCase() !== ref.owner.toLowerCase(),
    ) ?? null;
  if (team === null) return null;
  return invalid(
    `${team} is a team of ${orgOf(team)}, and ${named(ref)} belongs to ${ref.owner}: GitHub asks only a team of the pull request's own organisation, so nobody was asked`,
  );
};

const reviewRefusal = (
  fault: Fault,
  ref: PrRef,
  asking: readonly string[],
): Refused => {
  if (fault.kind !== "status" || fault.status !== 422)
    return wroteRefusal(fault, ref, "the review request");
  return invalid(
    `${REFUSED_BY_GITHUB}${together(asking)} on ${named(ref)} (HTTP 422), so nobody was asked: GitHub refuses the whole request when a name in it cannot review there`,
  );
};

const watchChosen = (
  tend: Tend,
  local: Local,
  ref: PrRef,
  facts: PrFacts,
  asking: readonly string[],
): readonly string[] | Wrote => {
  if (!forTender(tend, local.record))
    return unmoved("changed", `${leftWords(ref)}; nobody was asked`);
  const ruled = rulingsOf(tend);
  if (ruled.kind === "refused")
    return unmoved("changed", `${ruled.refusal.why}; nobody was asked`);
  const due = watchAsks(tend, local, facts, ruled.rulings);
  const now = asking.filter((one) =>
    due.some((login) => sameReviewer(login, one)),
  );
  return now.length > 0
    ? now
    : unmoved(
        "changed",
        `GitHub's latest read of ${named(ref)} owes none of them a new request; nobody was asked`,
      );
};

export const requestReview = async (
  tend: Tend,
  ref: PrRef,
  asked: readonly string[],
): Promise<Wrote> => {
  const reviewers = [
    ...new Set(asked.map(reviewerOf).filter((one) => one !== "")),
  ];
  if (reviewers.length === 0)
    return invalid(
      "pr.requestReview needs at least one GitHub login, or org/team for a team",
    );
  const foreign = foreignTeam(ref, reviewers);
  if (foreign !== null) return foreign;
  const github = client(tend);
  const found = await fresh(tend, ref, "all", github);
  if (found.kind !== "found") return found;
  const author = found.facts.author.login;
  const asking = reviewers.filter((one) => !sameReviewer(one, author));
  const notAsked: { readonly [field: string]: Json } =
    asking.length === reviewers.length
      ? {}
      : {
          notAsked: `${author} wrote ${named(ref)}, so ${author} is not asked to review it`,
        };
  if (asking.length === 0) return wrote({ requested: [], ...notAsked });
  const after = peopleAfterBotOf(tend);
  if (after.kind === "refused")
    return invalid(`${after.refusal.why}; nobody was asked`);
  const order = after.value ? await afterBot(tend, ref, found.facts) : CLEAR;
  if (order.kind === "refused")
    return { ...order, why: `${order.why}; nobody was asked` };
  if (order.kind === "waits" && byWatch(tend))
    return unmoved("changed", `${order.why}; nobody was asked`);
  if (order.kind === "waits")
    return hold(tend, ref, asking, order.why, notAsked);
  const chosen = byWatch(tend)
    ? await atWrite(tend, ref, (local) =>
        unedited(watchChosen(tend, local, ref, found.facts, asking)),
      )
    : { kind: "committed" as const, value: asking };
  if (chosen.kind === "refused") return chosen;
  if (!Array.isArray(chosen.value)) return chosen.value as Wrote;
  const now: readonly string[] = chosen.value;
  const users = now.filter((one) => !one.includes("/"));
  const teams = now
    .filter((one) => one.includes("/"))
    .map((one) => one.slice(one.indexOf("/") + 1));
  const sent = await sentOnce(tend, github, (within) =>
    within.rest("POST", `${pullPath(ref)}/requested_reviewers`, {
      reviewers: users,
      team_reviewers: teams,
    }),
  );
  if (sent.kind === "fault") return reviewRefusal(sent.fault, ref, now);
  await release(tend, ref, now);
  return wrote({
    requested: now,
    ...notAsked,
    ...(order.kind === "spent" ? { afterBot: order.why } : {}),
  });
};

const OUTSIDE = /^\/|^[A-Za-z]:|(^|[\\/])\.\.([\\/]|$)/;
const IMAGES = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"];
const VIDEOS = [".mp4", ".mov", ".webm"];
const MOST_FILES = 50;
const kindOf = (file: string): "image" | "video" | null => {
  const extension = extname(file).toLowerCase();
  if (IMAGES.includes(extension)) return "image";
  if (VIDEOS.includes(extension)) return "video";
  return null;
};

const checkoutOf = (tend: Tend): string | null => {
  if (tend.caller.kind !== "tendy") return null;
  const tendy = tend.caller.who.tendy;
  return (
    tend.roster().entries.find((entry) => entry.id === tendy)?.worktree ?? null
  );
};

const canonical = async (tend: Tend, path: string): Promise<string | null> => {
  try {
    return await tend.world.files.canonicalize(path);
  } catch {
    return null;
  }
};

const altOf = (caption: string | null): string | null => {
  const single =
    caption === null ? "" : caption.replace(/[\r\n]+/g, " ").trim();
  return single.length > 0 ? single : null;
};

type Attachment =
  | { readonly kind: "append" }
  | { readonly kind: "replace"; readonly body: string }
  | { readonly kind: "comment"; readonly body: string };

export const attachmentCodec = union<Attachment>({
  append: {},
  replace: { body: text },
  comment: { body: text },
});

const howAttached = (
  ref: PrRef,
  files: readonly string[],
  to: Attachment,
): string => {
  if (to.kind === "comment")
    return `Attached ${files.join(", ")} in a comment on ${named(ref)}; a video plays inline.`;
  if (to.kind === "append")
    return `Appended ${files.join(", ")} inline to ${named(ref)}'s description.`;
  return `Wrote ${named(ref)}'s description with ${files.join(", ")} attached inline.`;
};

const escapedForPattern = (words: string): string =>
  words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const videoReference = (files: readonly string[]): RegExp | null => {
  const videos = files
    .filter((file) => kindOf(file) === "video")
    .map((file) => escapedForPattern(normalize(file)));
  return videos.length === 0
    ? null
    : new RegExp(
        `!\\[[^\\]\\n]*\\]\\((?:\\./)?(?:${videos.join("|")})\\)`,
        "g",
      );
};

const HEADING = /^ {0,3}#/;
const NOT_PLAIN = /^(\s|>|[-*+]\s|\d+[.)]\s)|\|/;

const inCodeSpan = (line: string, at: number): boolean =>
  (line.slice(0, at).match(/`/g) ?? []).length % 2 === 1;

const paragraphsOf = (
  line: string,
  reference: RegExp,
): readonly string[] | null => {
  const found = [...line.matchAll(reference)].filter(
    (one) => !inCodeSpan(line, one.index),
  );
  if (found.length === 0) return null;
  const cuts = found.flatMap((one) => [one.index, one.index + one[0].length]);
  return [0, ...cuts]
    .map((from, at) => line.slice(from, [...cuts, line.length][at]).trim())
    .filter((piece) => piece !== "");
};

const apart = (words: string, files: readonly string[]): string => {
  const reference = videoReference(files);
  if (reference === null) return words;
  const alone = new RegExp(`^(?:${reference.source})$`);
  const out: string[] = [];
  let fence: string | null = null;
  let under = 0;
  let kept = false;
  let blankAfter = false;
  for (const line of words.split("\n")) {
    if (fence !== null) {
      if (closesFence(fence, line, under)) fence = null;
      out.push(line);
      continue;
    }
    if (line.trim() === "") {
      kept = false;
      blankAfter = false;
      out.push(line);
      continue;
    }
    if (blankAfter) {
      out.push("");
      blankAfter = false;
      kept = false;
    }
    under = underOf(line, under);
    fence = opensFence(line, under);
    if (fence !== null || HEADING.test(line)) {
      kept = false;
      out.push(line);
      continue;
    }
    kept = kept || NOT_PLAIN.test(line);
    const paragraphs = kept ? null : paragraphsOf(line, reference);
    if (paragraphs === null) {
      out.push(line);
      continue;
    }
    if (alone.test(paragraphs[0]!) && (out.at(-1) ?? "").trim() !== "")
      out.push("");
    out.push(paragraphs.join("\n\n"));
    blankAfter = alone.test(paragraphs.at(-1)!);
  }
  return out.join("\n");
};

const RENDERED = `
query($owner: String!, $name: String!, $number: Int!) {
  rateLimit { cost remaining resetAt }
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { body bodyHTML } }
}`;

type Description = { readonly body: string; readonly bodyHTML: string };

const renderedAnswer = shape<{
  readonly repository: { readonly pullRequest: Description | null };
}>({
  repository: shape({
    pullRequest: absentOr(shape({ body: text, bodyHTML: text }), null),
  }),
});

type Rendered =
  | ({ readonly kind: "read" } & Description)
  | { readonly kind: "unread"; readonly why: string };

const readBack = async (tend: Tend, ref: PrRef): Promise<Rendered> => {
  const read = await client(tend).within(READ_STALL_MS, (bounded) =>
    bounded.graphql(RENDERED, {
      owner: ref.owner,
      name: ref.repo,
      number: ref.number,
    }),
  );
  if (read.kind === "fault")
    return { kind: "unread", why: faultWords(read.fault) };
  const answer = decodeWith(renderedAnswer, read.value);
  if (answer.kind === "refused") return { kind: "unread", why: answer.why };
  const shown = answer.value.repository.pullRequest;
  return shown === null
    ? { kind: "unread", why: `GitHub did not show ${named(ref)}` }
    : { kind: "read", ...shown };
};

const ASSET = /user-attachments\/assets\/([0-9A-Fa-f-]{36})/g;

const assetsIn = (words: string): readonly string[] => [
  ...new Set([...words.matchAll(ASSET)].map((one) => one[1]!.toLowerCase())),
];

const PLAYER_NAME = /<span class="m-1">([^<]*)<\/span>/;
const PLAYER = /<video\b[^>]*>/;
const ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi;

const unescapedHtml = (words: string): string =>
  words
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");

type Player = { readonly name: string; readonly ids: readonly string[] };

const playersIn = (html: string): readonly Player[] =>
  [...html.matchAll(/<details\b[\s\S]*?<\/details>/g)].flatMap(([block]) => {
    const name = PLAYER_NAME.exec(block)?.[1];
    const video = PLAYER.exec(block)?.[0];
    return name === undefined || video === undefined
      ? []
      : [
          {
            name: unescapedHtml(name),
            ids: (video.match(ID) ?? []).map((id) => id.toLowerCase()),
          },
        ];
  });

type Shows = "player" | "link" | "not rendered yet" | "not known";

type Shown = { readonly file: string; readonly shows: Shows };

const shownIn = (
  rendered: Rendered,
  before: string,
  files: readonly string[],
): readonly Shown[] => {
  const videos = files.filter((file) => kindOf(file) === "video");
  if (rendered.kind === "unread")
    return videos.map((file) => ({ file, shows: "not known" }));
  const had = new Set(assetsIn(before));
  const added = assetsIn(rendered.body).filter((one) => !had.has(one));
  const html = rendered.bodyHTML.toLowerCase();
  const playing = playersIn(rendered.bodyHTML)
    .filter((player) => player.ids.some((id) => added.includes(id)))
    .map((player) => player.name);
  const unrendered = added.some((id) => !html.includes(id));
  return videos.map((file) => {
    if (playing.includes(basename(file))) return { file, shows: "player" };
    if (added.length === 0) return { file, shows: "not known" };
    return { file, shows: unrendered ? "not rendered yet" : "link" };
  });
};

const unknownWhy = (rendered: Rendered): string =>
  rendered.kind === "unread"
    ? `the description could not be read back: ${rendered.why}`
    : "the description read back holds no new upload";

const howShown = (shown: readonly Shown[], rendered: Rendered): string =>
  [
    ...shown.map(({ file, shows }) => {
      if (shows === "player") return `${file} plays in place.`;
      if (shows === "link")
        return `${file} shows as a plain link, not a player, most often because other text on its line or paragraph keeps the link from standing alone.`;
      if (shows === "not rendered yet")
        return `GitHub has not rendered ${file} in the description yet, so whether it plays is not known.`;
      return `Whether ${file} plays is not known, as ${unknownWhy(rendered)}.`;
    }),
    ...(shown.some(({ shows }) => shows === "link")
      ? [
          "The description is left as written: give each such link a paragraph of its own with pr.edit.",
        ]
      : []),
  ].join(" ");

export const attach = async (
  tend: Tend,
  ref: PrRef,
  files: readonly string[],
  to: Attachment,
  caption: string | null,
): Promise<Wrote> => {
  if (files.length === 0) return invalid("pr.attach needs at least one file");
  if (files.length > MOST_FILES)
    return invalid(
      `pr.attach uploads at most ${MOST_FILES} files at once, not ${files.length}. Nothing was uploaded.`,
    );
  if (to.kind === "comment" && blank(to.body))
    return invalid("Give the words to post with the attachments.");
  if (to.kind === "replace" && blank(to.body))
    return invalid(
      "pr.attach was given a blank body for the description, which would erase it. Choose append to add the files to the end of the description, or give its new text. Nothing was uploaded.",
    );
  const outside = files.filter((file) => OUTSIDE.test(file));
  if (outside.length > 0)
    return invalid(
      `pr.attach takes paths inside your checkout, relative to it; ${outside.join(", ")} is not one`,
    );
  const unknown = files.filter((file) => kindOf(file) === null);
  if (unknown.length > 0)
    return invalid(
      `pr.attach uploads images (${IMAGES.join(", ")}) and videos (${VIDEOS.join(", ")}); ${unknown.join(", ")} is neither. Nothing was uploaded.`,
    );
  const checkout = checkoutOf(tend);
  if (checkout === null)
    return invalid(
      `You stand in no checkout, so pr.attach has no workspace to read ${files.join(", ")} from. Call it from a Tendy's checkout.`,
    );
  const unprintable = files.filter((file) => /[\n\r\0]/.test(file));
  if (unprintable.length > 0)
    return invalid(
      "pr.attach takes file names without line breaks or NUL; rename the file and attach it again. Nothing was uploaded.",
    );
  const hashed = files.filter((file) => file.includes("#"));
  if (hashed.length > 0)
    return invalid(
      `pr.attach takes file names without "#", which gh reads as the start of an image's alt text; rename ${hashed.join(", ")} and attach it again. Nothing was uploaded.`,
    );
  const found = await fresh(tend, ref, "all");
  if (found.kind !== "found") return found;
  const root = await canonical(tend, checkout);
  const real = await Promise.all(
    files.map((file) => canonical(tend, join(checkout, normalize(file)))),
  );
  if (root === null || real.includes(null))
    return invalid(
      `pr.attach could not find ${files.join(", ")} in your workspace, so nothing was uploaded.`,
    );
  const escaped = files.filter((_, at) => !real[at]!.startsWith(`${root}/`));
  if (escaped.length > 0)
    return invalid(
      `pr.attach reads files only inside your workspace; ${escaped.join(", ")} leads outside it, through a link. Copy the file into your workspace and attach the copy.`,
    );
  const alt = files.length === 1 ? altOf(caption) : null;
  const attaching = files.flatMap((file, at) => [
    "--attach",
    kindOf(file) === "image" && alt !== null
      ? `${real[at]!}#${alt}`
      : real[at]!,
  ]);
  const words =
    to.kind === "comment"
      ? commented(apart(to.body, files))
      : to.kind === "replace"
        ? apart(to.body, files)
        : "";
  const command = to.kind === "comment" ? "comment" : "edit";
  const bodyFile = to.kind === "append" ? [] : ["--body-file", "-"];
  const output = await tend.world.processes.run(
    {
      program: "gh",
      args: [
        "pr",
        command,
        String(ref.number),
        "--repo",
        `${ref.owner}/${ref.repo}`,
        ...bodyFile,
        ...attaching,
      ],
      cwd: root,
      env: handedToChildren(tend.world.env),
      stdin: new TextEncoder().encode(clipped(words, BODY_LIMIT)),
    },
    tend.signal,
  );
  const decoder = new TextDecoder();
  const stdout = decoder.decode(output.stdout).trim();
  if (!succeeded(output)) {
    const said =
      decoder.decode(output.stderr).trim() ||
      stdout ||
      (output.exit.kind === "not-started"
        ? output.exit.why
        : `it exited ${JSON.stringify(output.exit)}`);
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `gh pr ${command} --attach could not upload ${files.join(", ")} to ${named(ref)}, so nothing was attached: ${said}`,
    };
  }
  const how = howAttached(ref, files, to);
  if (to.kind === "comment" || !files.some((file) => kindOf(file) === "video"))
    return wrote({
      files: [...files],
      to: to.kind === "comment" ? "comment" : "body",
      url: stdout,
      how,
    });
  const rendered = await readBack(tend, ref);
  const shown = shownIn(rendered, `${found.facts.body}\n${words}`, files);
  return wrote({
    files: [...files],
    to: "body",
    url: stdout,
    videos: shown.map((one) => ({ ...one })),
    how: `${how} ${howShown(shown, rendered)}`,
  });
};
