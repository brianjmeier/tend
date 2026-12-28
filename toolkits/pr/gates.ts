import {
  checksStillRun,
  dismissalOf,
  isTend,
  dismissalCounts,
  mention,
  sameLogin,
  type Comment,
  type PrFacts,
  type Review,
} from "../github/facts";
import { approvedByPerson, approvedFromOutside, byPerson } from "./hands";
import {
  approvedLater,
  outvotedChangeRequests,
  outvotedWords,
  wasChangeRequest,
} from "./outvoted";
import { together } from "./reviewers";
import type { Rulings } from "./rulings";
import { sentence } from "./send";

export type GateName =
  | "readWhole"
  | "approved"
  | "changesAnswered"
  | "ciGreen"
  | "noConflict"
  | "ready"
  | "unstacked"
  | "notHeld";

export type Gate = {
  readonly gate: GateName;
  readonly passes: boolean;
  readonly why: string;
};

export type Reviewers = {
  readonly changes: readonly string[];
  readonly waiting: readonly string[];
};

export type GateReport = {
  readonly lands: boolean;
  readonly gates: readonly Gate[];
  readonly reviewers: Reviewers;
};

const gate = (name: GateName, passes: boolean, why: string): Gate => ({
  gate: name,
  passes,
  why,
});

const readWhole = (facts: PrFacts): Gate => {
  if (facts.tend === null)
    return gate(
      "readWhole",
      false,
      "GitHub did not say which login the sign-in of the machine this runs on is, so no approval or dismissal can be told apart from Tend's own",
    );
  if (!facts.whole)
    return gate(
      "readWhole",
      false,
      "GitHub cut its list of reviews, dismissals or review requests short, so the review state is unknown",
    );
  return gate(
    "readWhole",
    true,
    "every review, dismissal and review request was read",
  );
};

const BOT_LOGIN = /\[bot\]$/i;

export const botLogin = (login: string): boolean => BOT_LOGIN.test(login);

const askedOfPeople = (facts: PrFacts): readonly string[] =>
  facts.requestedReviewers.filter(
    (login) =>
      !botLogin(login) &&
      !sameLogin(login, facts.author.login) &&
      (facts.tend === null || !sameLogin(login, facts.tend)),
  );

const seenAt = (atHead: readonly Review[]): string =>
  atHead.length === 0
    ? "none there"
    : `${atHead.length} there, by ${atHead.map((review) => mention(review.by)).join(", ")}`;

const approved = (facts: PrFacts, rulings: Rulings): Gate => {
  const atHead = approvedByPerson(facts).filter(
    (review) => review.head === facts.head,
  );
  if (
    facts.decision === "REVIEW_REQUIRED" &&
    (atHead.length > 0 || !rulings.landNeedsApproval)
  )
    return gate(
      "approved",
      false,
      `GitHub still requires more approving reviews at the head before it merges: Tend sees ${seenAt(atHead)}`,
    );
  if (!rulings.landNeedsApproval)
    return gate(
      "approved",
      true,
      "the rulings land a pull request without an approval",
    );
  if (atHead.length > 0)
    return gate(
      "approved",
      true,
      `${atHead.map((review) => mention(review.by)).join(", ")} approved the head`,
    );
  if (approvedByPerson(facts).length > 0)
    return gate(
      "approved",
      false,
      "its approval is of an older head: a person must approve the head",
    );
  if (approvedFromOutside(facts).length > 0)
    return gate(
      "approved",
      false,
      "no person with a say in this repository has approved it",
    );
  return gate(
    "approved",
    false,
    "no one but its author and Tend has approved it",
  );
};

export const standingChangeRequests = (facts: PrFacts): readonly Review[] =>
  facts.reviews.filter(
    (review) =>
      wasChangeRequest(facts, review) &&
      !approvedLater(facts, review) &&
      !dismissalCounts(facts, review.id),
  );

export const dismissalChoices = (facts: PrFacts): readonly Review[] =>
  facts.state !== "open" || !facts.whole || !facts.tend
    ? []
    : standingChangeRequests(facts).filter((review) => {
        if (review.state === "CHANGES_REQUESTED") return true;
        const by = dismissalOf(facts, review.id)?.by;
        return !!by && !by.bot;
      });

const uncountedDismissal = (facts: PrFacts, review: Review): string => {
  const unread = dismissalOf(facts, review.id)?.unread ?? [];
  const why = uncountedWhy(facts, review);
  return unread.length === 0
    ? why
    : `${sentence(why)} A decision the person made on another machine may be missing: ${unread.join("; ")}`;
};

const uncountedWhy = (facts: PrFacts, review: Review): string => {
  const asked = mention(review.by);
  const by = dismissalOf(facts, review.id)?.by ?? null;
  if (by === null)
    return `GitHub does not say who dismissed ${asked}'s change request, so it stands until ${asked} approves`;
  if (facts.tend === null)
    return `GitHub did not identify Tend's login, so the dismissal by ${mention(by)} cannot yet be counted`;
  if (by.bot)
    return `${asked}'s change request was dismissed by the bot ${mention(by)}, not a person, so it stands until ${asked} approves`;
  if (!isTend(facts, by))
    return `Tend cannot verify that a person dismissed ${asked}'s review as ${mention(by)}. Check the linked machines or confirm the dismissal on the PR card.`;
  return `${asked}'s change request was dismissed as ${mention(by)}, the login Tend also uses. If you dismissed it or authorized it, confirm the dismissal on the PR card. Otherwise it stands until ${asked} approves`;
};

const UNREAD_CHANGES =
  "GitHub still says changes are requested, though no change request Tend can read explains it: it stands until the reviewer who asked approves on GitHub or a person dismisses that review";

const outvotedNote = (
  facts: PrFacts,
  standing: readonly Review[],
  rulings: Rulings,
): readonly string[] => {
  const outvoted = outvotedChangeRequests(facts, rulings).filter(
    (review) =>
      review.state === "CHANGES_REQUESTED" && standing.includes(review),
  );
  if (outvoted.length === 0) return [];
  const asked = [...new Set(outvoted.map((review) => mention(review.by)))];
  const them =
    asked.length === 1 ? "that change request" : "those change requests";
  const then = rulings.dismissalListsFindings
    ? `, listing each reviewer's findings with the commits pushed since, ask ${together(asked)} to review again, and land the pull request once nothing else holds it`
    : " and land the pull request by itself while nothing else holds it";
  return [
    `${together(asked)} asked on an older head, and ${outvotedWords(facts, rulings)}: pr's watch may dismiss ${them}${then}`,
  ];
};

const changesAnswered = (
  facts: PrFacts,
  standing: readonly Review[],
  rulings: Rulings,
): Gate => {
  if (standing.length === 0 && facts.decision === "CHANGES_REQUESTED")
    return gate("changesAnswered", false, UNREAD_CHANGES);
  if (standing.length === 0)
    return gate("changesAnswered", true, "no change request stands");
  const open = [
    ...new Set(
      standing
        .filter((review) => review.state === "CHANGES_REQUESTED")
        .map((review) => mention(review.by)),
    ),
  ];
  const dismissed = [
    ...new Set(
      standing
        .filter((review) => review.state === "DISMISSED")
        .map((review) => uncountedDismissal(facts, review)),
    ),
  ];
  const asked =
    open.length === 0
      ? []
      : [
          `${open.join(", ")} requested changes: it stands until they approve or a person dismisses it`,
        ];
  return gate(
    "changesAnswered",
    false,
    [...asked, ...dismissed, ...outvotedNote(facts, standing, rulings)].join(
      "; ",
    ),
  );
};

export const changesStand = (facts: PrFacts, rulings: Rulings): boolean =>
  !changesAnswered(facts, standingChangeRequests(facts), rulings).passes;

/** Every check has ended, and those that are red are none GitHub requires. */
const isOnlyOptionalRed = (facts: PrFacts): boolean =>
  facts.ci === "red" && facts.optionalRed.length > 0 && !checksStillRun(facts);

type Checks = Pick<PrFacts, "ci" | "approvalChecks">;

/** Whether every check ended, and those that are red only wait for approvals. */
export const waitsForApprovals = ({ ci, approvalChecks }: Checks): boolean =>
  ci === "red" && approvalChecks.length > 0;

/** Whether every check passed but those that only wait for approvals. */
export const passesButApprovals = (facts: Checks): boolean =>
  facts.ci === "green" || waitsForApprovals(facts);

// How many approvals such a check wants is not known, so once those Tend counts are in it may be red for another reason.
export const approvalWords = (facts: PrFacts, rulings: Rulings): string => {
  const names = together(facts.approvalChecks);
  const isOne = facts.approvalChecks.length === 1;
  return approved(facts, rulings).passes
    ? `${names} ${isOne ? "needs" : "need"} more approvals or a look`
    : `${names} ${isOne ? "waits" : "wait"} for approvals`;
};

const ciGreen = (facts: PrFacts, rulings: Rulings): Gate => {
  if (facts.ci === "green")
    return gate("ciGreen", true, "CI is green at the head");
  if (waitsForApprovals(facts))
    return gate("ciGreen", false, approvalWords(facts, rulings));
  if (isOnlyOptionalRed(facts))
    return gate(
      "ciGreen",
      false,
      `${together(facts.optionalRed)} failed, and GitHub does not require ${facts.optionalRed.length === 1 ? "it" : "them"}`,
    );
  if (facts.ci === "red")
    return gate(
      "ciGreen",
      false,
      facts.failedChecks.length === 0
        ? "CI fails at the head"
        : `CI fails at the head: ${together(facts.failedChecks)}`,
    );
  if (facts.ci === "running")
    return gate("ciGreen", false, "CI is still running at the head");
  return gate("ciGreen", false, "the head has no CI result");
};

const noConflict = (facts: PrFacts): Gate => {
  if (facts.mergeable === "MERGEABLE")
    return gate("noConflict", true, `it merges cleanly into ${facts.baseRef}`);
  if (facts.mergeable === "CONFLICTING")
    return gate("noConflict", false, `it conflicts with ${facts.baseRef}`);
  return gate(
    "noConflict",
    false,
    `GitHub has not worked out yet whether it merges cleanly into ${facts.baseRef}`,
  );
};

const ready = (facts: PrFacts): Gate =>
  facts.draft
    ? gate("ready", false, "it is a draft")
    : gate("ready", true, "it is ready for review");

const unstacked = (facts: PrFacts, rulings: Rulings): Gate => {
  if (!rulings.stackedStayDrafts)
    return gate(
      "unstacked",
      true,
      "the rulings land a stacked pull request into its own base",
    );
  if (facts.defaultBranch === null)
    return gate(
      "unstacked",
      false,
      "GitHub did not say the repository's default branch",
    );
  if (facts.baseRef !== facts.defaultBranch)
    return gate(
      "unstacked",
      false,
      `it is stacked on ${facts.baseRef}: it stays a draft until its base is ${facts.defaultBranch}`,
    );
  return gate("unstacked", true, `its base is ${facts.defaultBranch}`);
};

export const isAdr = (
  facts: Pick<PrFacts, "labels">,
  rulings: Pick<Rulings, "adrLabel">,
): boolean => {
  const label = rulings.adrLabel.toLowerCase();
  return (
    label !== "" && facts.labels.some((name) => name.toLowerCase() === label)
  );
};

const HOUR_MS = 3_600_000;

const escaped = (words: string): string =>
  words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const heldAt = (marker: string, body: string): string | null =>
  new RegExp(`<!--\\s*${escaped(marker)}\\s+head=([0-9a-f]{7,40})\\s*-->`, "i")
    .exec(body)?.[1]
    ?.toLowerCase() ?? null;

type Hold = { readonly by: string; readonly until: number };

const holdOf = (
  facts: PrFacts,
  rulings: Rulings,
  comment: Comment,
): Hold | null => {
  const head = heldAt(rulings.holdMarker, comment.body);
  const written = Date.parse(comment.edited ?? comment.at ?? "");
  if (
    head === null ||
    !facts.head.toLowerCase().startsWith(head) ||
    !byPerson(facts, comment.by) ||
    comment.association === "OTHER" ||
    Number.isNaN(written)
  )
    return null;
  return {
    by: mention(comment.by),
    until: written + rulings.holdHours * HOUR_MS,
  };
};

const notHeld = (facts: PrFacts, rulings: Rulings, now: number): Gate => {
  if (rulings.holdMarker === "")
    return gate(
      "notHeld",
      true,
      "no reviewer can hold it: the rulings name no hold marker",
    );
  const holds = facts.comments.flatMap(
    (comment) => holdOf(facts, rulings, comment) ?? [],
  );
  const open = holds.filter((hold) => hold.until > now);
  if (open.length > 0)
    return gate(
      "notHeld",
      false,
      `${together([...new Set(open.map((hold) => hold.by))])} holds the head for a review of their own: it waits until the hold ends or ${new Date(Math.max(...open.map((hold) => hold.until))).toISOString()}, ${rulings.holdHours} hours after the hold was last written`,
    );
  return holds.length > 0
    ? gate(
        "notHeld",
        true,
        `the hold on the head is older than ${rulings.holdHours} hours`,
      )
    : gate("notHeld", true, "no reviewer holds the head");
};

export const gates = (
  facts: PrFacts,
  rulings: Rulings,
  now: number,
): GateReport => {
  const standing = standingChangeRequests(facts);
  const all = [
    readWhole(facts),
    approved(facts, rulings),
    changesAnswered(facts, standing, rulings),
    ciGreen(facts, rulings),
    noConflict(facts),
    ready(facts),
    unstacked(facts, rulings),
    notHeld(facts, rulings, now),
  ];
  const changes = standing
    .flatMap((review) => (review.by === null ? [] : [review.by.login]))
    .filter(
      (login, at, logins) =>
        logins.findIndex((other) => sameLogin(other, login)) === at,
    );
  return {
    lands: all.every((one) => one.passes),
    gates: all,
    reviewers: { changes, waiting: askedOfPeople(facts) },
  };
};

export type Landing =
  | { readonly kind: "lands" }
  | { readonly kind: "decision"; readonly why: string };

export const landingOf = (
  facts: PrFacts,
  rulings: Rulings,
  now: number,
): Landing | null => {
  const report = gates(facts, rulings, now);
  if (report.lands) return { kind: "lands" };
  const shut = report.gates.filter((one) => !one.passes);
  const only = shut.length === 1 ? shut[0] : undefined;
  return only !== undefined && only.gate === "changesAnswered"
    ? { kind: "decision", why: only.why }
    : null;
};

const personPasses = (facts: PrFacts, { gate: name }: Gate): boolean =>
  name === "notHeld" || (name === "ciGreen" && isOnlyOptionalRed(facts));

export const draftBlocks = (
  facts: PrFacts,
  rulings: Rulings,
  person: boolean,
): readonly Gate[] =>
  [
    ...(passesButApprovals(facts) ? [] : [ciGreen(facts, rulings)]),
    unstacked(facts, rulings),
  ].filter((one) => !one.passes && !(person && personPasses(facts, one)));

/** Whether CI holds nothing up any more: what is red waits for approvals, or for the person's word alone. */
export const isCiIn = (
  facts: Pick<PrFacts, "ci" | "askedChecks" | "approvalChecks">,
): boolean => passesButApprovals(facts) || facts.askedChecks.length > 0;

/** Whether a reviewer holds the head for a look of their own, which the person may pass knowingly. */
export const isHeldByReviewer = (
  facts: PrFacts,
  rulings: Rulings,
  now: number,
): boolean => !notHeld(facts, rulings, now).passes;

export const landBlocks = (
  facts: PrFacts,
  rulings: Rulings,
  person: boolean,
  now: number,
): readonly Gate[] =>
  gates(facts, rulings, now).gates.filter(
    (one) => !one.passes && !(person && personPasses(facts, one)),
  );
