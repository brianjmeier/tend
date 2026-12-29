import { stampOf, titled, unnamedReference, type Trouble } from "tend";

export const STEP_BACK_AFTER = 3;

const WORD_CHARS = 40;

const shortWord = (word: string): string =>
  word.length > WORD_CHARS ? `${word.slice(0, WORD_CHARS - 1)}…` : word;

/** At most that many words, as a card of a graph or a row of a list holds. */
export const clipped = (said: string, most: number): string => {
  const all = said.split(/\s+/).filter((word) => word !== "");
  const kept =
    all.length <= most ? all : [...all.slice(0, most - 1), `${all[most - 1]}…`];
  return kept.map(shortWord).join(" ");
};

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000;

export type TitledPull = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly url: string;
  readonly title: string;
};

const numbered = ({
  owner,
  repo,
  number,
}: Pick<TitledPull, "owner" | "repo" | "number">): string =>
  `${owner}/${repo}#${number}`;

const byNumber = (pull: TitledPull): string =>
  titled(pull.title, numbered(pull));

const byLink = (pull: TitledPull): string => titled(pull.title, pull.url);

const shortOf = (head: string): string => head.slice(0, 7);

export const reviewerGoneKey = (record: string): string =>
  `reviewer-ended-${record}`;

export const reviewerGoneTrouble = (
  name: string,
  record: string,
  tendy: string,
  head: string,
  round: number,
  now: number,
): Trouble => ({
  key: reviewerGoneKey(record),
  holdsUp: `the review of ${name}'s work`,
  context: `The Reviewer of ${name}'s work ended before it posted its review, so that work is not reviewed, and it does not land unreviewed.`,
  questions: [
    {
      question: `What should ${name}'s work do?`,
      options: [
        {
          label: "Hand it in again",
          consequence: `A new Reviewer reads ${name}'s work at ${shortOf(head)}, round ${round}.`,
          lean: true,
          whole: null,
          call: {
            tool: "build-and-land.reviewAgain",
            input: { tendy, head, round },
          },
        },
      ],
      several: false,
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
});

export const PROOF_JUDGED =
  "The agreement below says how this change is proven and whether it needs the person. Judge it with the change. Is that proof strong enough for what the change risks, and does what was shown hold when you check it yourself? A change to permissions or to who sees customer data asks for every role against every route, or a formal model. A proof that is too weak, a need for the person it leaves out, or a reason a file is safe that does not hold is a finding.";

export const proofKey = (url: string): string => `proof:${url}`;

// The words open with a name for the work, up to the colon: a stall says them to a person on their own.
export const proofLetter = (
  pull: Pick<TitledPull, "owner" | "repo" | "number" | "url">,
  head: string,
  owes: readonly string[],
): string =>
  `the proof ${numbered(pull)} still needs: ${owes.join("; ")}. Show it for ${pull.url} at ${shortOf(head)} and record it with pr.proved, or change what proves it with pr.agree. Its Reviewer reads the change once that is in.`;

export const roundsKey = (tendy: string): string => `rounds-used-up-${tendy}`;

export const STEP_BACK =
  "Step back and check the change against its original goal. Recheck the earlier findings on this head. If they share a root cause, describe it once and give the smallest test that exposes it. Block only on concrete defects. Separate optional improvements from required fixes.";

export const reviewDirection = (
  name: string,
  url: string,
  head: string,
  findings: readonly string[],
): string =>
  [
    `The step-back review of ${name} at ${shortOf(head)} still found blockers on ${url}.`,
    ...findings,
    `Choose a way through the blocker and give ${name} one concrete next step. The same Reviewer checks the next hand-in or push. Keep the change unmerged until it passes review. Ask the person only if a specific product decision or permission is missing.`,
  ].join("\n");

export const CONTINUED_REVIEW =
  "The Reviewer will check the remaining findings with this garden. No decision is needed from you.";

export const reviewerGoneLetter = (name: string): string =>
  `The Reviewer of ${name}'s work ended before its review: the person is asked what comes next.`;

export const landedLetter = (url: string): string => `${url} landed.`;

export const landsByYouTrouble = (
  pull: TitledPull,
  head: string,
  reasons: readonly string[],
  now: number,
): Trouble => ({
  key: `lands-by-you-${pull.number}-${head}`,
  holdsUp: `${byNumber(pull)}, which lands only once you act`,
  context: [
    `${byLink(pull)} passed review in Build and land at ${shortOf(head)}, and Tend does not merge it while one of these stands, as only you can clear it:`,
    ...reasons.map((one) => `- ${one}`),
  ].join("\n"),
  questions: [
    {
      question: `Who clears what holds ${byNumber(pull)}?`,
      options: [
        {
          label: "I do it",
          consequence: `You clear each one, and Tend merges it once nothing else holds it.`,
          lean: true,
          whole: null,
          call: null,
        },
      ],
      several: false,
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
});

export const MOVED_SINCE_ASKED =
  "the work moved since the person was asked, so nothing was done";

export const HANDED_IN_AGAIN_WHY =
  "its work was handed in again since, so nothing waits on the Reviewer that ended";

export const NO_REVIEW_WAITS_WHY =
  "its Builder ended or its pull request is no longer open, so nothing waits on the Reviewer that ended";

export const PICKED_BY_THE_PERSON =
  "this runs on the person's word, picked on Build and land's ask or called by them, never routed by a Tendy";

export const MOVED_LINE = "moved after review, nobody carries it";

export const notMergedLetter = (
  url: string,
  head: string,
  why: string,
): string =>
  `GitHub did not merge ${url} at ${shortOf(head)}: ${why}. Tend tries the merge again at a new head, or once the person answers its ask.`;

export const githubNoReason = (why: string): string =>
  `GitHub did not merge it: ${why}`;

export const ASKED_AT_THE_NEW_HEAD =
  "the change has a new head since, and you are asked about that one";

export const ASKED_ON_THE_CHANGE =
  "Tend asks for your yes on the pull request's own card now, only where it needs one, so nothing is asked here";

export const unreviewedLetter = (url: string, head: string): string =>
  `${url} moved to ${shortOf(head)} after its review, and nobody works on it, so that head is neither reviewed nor merged. Start a Fixer that takes it, and put it in with build-and-land.take.`;

export const DEQUEUED = "it left the merge queue at this head";

export const CI_WAITING = "CI running";

export const CI_FAILING = "CI failing";

export type Unlanded = "closed" | "ended" | "stopped" | "held" | "dropped";

const CANNOT_LAND: { readonly [how in Unlanded]: (on: string) => string } = {
  closed: (on) => `${on}'s pull request closed unmerged`,
  ended: (on) => `${on}'s Builder ended, no pull request`,
  stopped: (on) => `${on}'s Builder stopped, no pull request`,
  held: (on) => `${on} waits on what cannot land`,
  dropped: (on) => `${on} was dropped`,
};

export const cannotLandWords = (on: string, how: Unlanded): string =>
  CANNOT_LAND[how](on);

export const landsWords = (on: string): string => `${on} to land`;

export const waitClosedKey = (key: string): string => `waits-on-closed-${key}`;

export type Named = { readonly key: string; readonly brief: string | null };

const TITLE_CHARS = 90;

// A ticket's key is what the head called it. Where that is only a number, its brief's first line says what it is.
const firstLine = (brief: string | null): string =>
  brief?.trim().split("\n")[0] ?? "";

const shortened = (first: string): string =>
  first.length > TITLE_CHARS ? `${first.slice(0, TITLE_CHARS - 1)}…` : first;

/** A ticket by its key where that says what it is, else by what its brief opens with and the key. */
export const ticketNamed = (
  { key, brief }: Named,
  cut: (first: string) => string = shortened,
): string => {
  const first = cut(firstLine(brief));
  return unnamedReference([key]) === null || first === ""
    ? key
    : titled(first, key);
};

export const waitClosedTrouble = (
  waiting: Named,
  closed: Named,
  how: Unlanded,
  now: number,
): Trouble => {
  const { key } = waiting;
  return {
    key: waitClosedKey(key),
    holdsUp: `the ticket ${ticketNamed(waiting)}`,
    context: `${ticketNamed(waiting)} waits on ${ticketNamed(closed)}, and ${cannotLandWords(closed.key, how)}, so no Builder starts for it.`,
    questions: [
      {
        question: `What becomes of ${ticketNamed(waiting)}?`,
        options: [
          {
            label: "I do it",
            consequence: `It starts no Builder by itself: you tell this garden's Tendy to start it or drop it.`,
            lean: true,
            whole: null,
            call: null,
          },
        ],
        several: false,
      },
    ],
    wait: { kind: "blocks" },
    answerBy: stampOf(now + ANSWER_WITHIN_MS),
  };
};

export const unknownWaitWords = (key: string): string =>
  `${key} is no ticket you started or that waits: start the tickets it waits on first, then this one`;

export const noWaitWords = (key: string): string =>
  `${key} is no ticket that waits, so there is nothing to drop: only a ticket that waits is dropped`;

export const waitedOnWords = (key: string, by: string): string =>
  `${by} waits on ${key}, so ${key} is not dropped: drop ${by} first`;

export const startingWords = (key: string): string =>
  `${key} is starting its Builder already, so it is not dropped`;

export const droppedWhy = (key: string): string =>
  `${key} was dropped, so it waits no more`;

export const startedWhy = (key: string): string =>
  `${key} was started, so it waits no more`;

export const resumedWhy = (key: string): string =>
  `what ${key} waits on is under way again, so ${key} waits for it as before`;

export const otherBriefWords = (key: string): string =>
  `${key} is starting its Builder already, so its brief is not replaced: tell its Builder what changed`;

export const notBelowWords = (tendy: string): string =>
  `${tendy} is not a Tendy one level down in your garden, so its work is not put in: name one you started`;

export const notTenderWords = (
  name: string,
  link: string,
  holder: string | null,
): string =>
  holder === null
    ? `Nobody tends ${link}. ${name} can go into Build and land once it takes the pull request with pr.take.`
    : `${holder} tends ${link}. Only the Tendy that tends it can go into Build and land for it. ${name} was not added.`;

export const START_SAYS = `Starts a Builder in your garden for one ticket of a plan the person agreed: call it once for each ticket they asked to build, with a key of that ticket's own and a brief that holds the person's words as they said them, where the ticket lives, and what the Builder needs that the ticket does not hold, since it starts from that brief. Asked again with the same key and brief it answers the Builder it started and starts none. A ticket that still waits takes a new brief under its key, and its Builder starts from the brief kept last. waitsOn names, by key, the tickets of the same plan it waits on, or none: a ticket that waits starts no Builder until the last one it waits on lands. The Builder names with pr.agree how its change is proven and whether it needs the person. At each head a Reviewer checks the change, its terms and the proof shown. Tend keeps it in draft until those pass, checks and dependencies clear and the person says yes where needed. It then opens for review on GitHub and lands once approved, unless the person takes over. Start each ticket's Builder with this; a Tendy already started that tends a pull request goes in with build-and-land.take. After your last start, flag any landing warning that conflicts with the goal and point to the live board. What waits on what is drawn by the graph build-and-land.flow, which the person can have beside the tickets.`;

export const NEW_TICKET_SAYS =
  "Runs when the person presses New ticket on the ticket board: a Builder's garden stands in New with an empty ticket on it, which the person writes and begins. It runs on the person's press only.";

export const BLANK_TICKET =
  'Writing("", "What is wrong, or missing?", [["Why", "Who runs into it, and when?", ""], ["What", "What should be true instead?", ""], ["How to verify", "What would you look at to know it is fixed?", ""]])';

export const DRAFT_IT_YOURSELF =
  "only the person's press makes an empty ticket: draft one with its words on it with garden.draft, giving it a card that holds a Writing";

export const DROP_SAYS =
  "Drops a ticket of yours that waits, by its key, once the person asks you to: it starts no Builder, leaves your board, and the ask about it closes. A ticket another one waits on is dropped after that one.";

export const TAKE_SAYS =
  "Puts work already in progress in Build and land: tendy is a Tendy one level down in your garden that tends the pull request owner/repo#number, such as a Fixer on one that already exists. A ticket it built here that stopped before a pull request goes on with this one. It keeps its role. With terms agreed through pr.agree, a Reviewer checks the change and proof at each new head before Tend marks it ready and lands it. Without terms, or if the person took over, it is manual: only the person marks it ready and merges it.";

export const REVIEW_AGAIN_SAYS =
  "Runs when the person picks Hand it in again on the ask a Reviewer gone raised: a new Reviewer under your garden reads the work tendy handed in at head, round round. The same again answers the same Reviewer, and work that moved since is refused. It runs on the person's word only, never yours.";

export const FLOW_NAME = "Who builds what";

export const TICKETS_PROPOSED =
  "Tickets: the garden of each, in the column where it stands";

export const NOTHING_STARTED =
  "No Builder yet: agree a plan with this garden's Tendy, and one Builder starts for each ticket.";

export const FLOW_SAYS =
  "The progress counts cover all changes before the graph limit. Landing warnings apply to this garden. Check them before promising unattended merges. Each change Build and land holds in your garden and in every garden under yours, as the person sees it on your board: one work node per change, titled by its pull request, or by its ticket while it has none. Its state says who has it now: waiting for another ticket, its Builder, its Fixer, our Reviewer, checks, the review bot, people on GitHub, you (the person, while a card asks them), manual (the person's own to land, with no card open yet), its turn in a stack, Tend, merge queue, landed, closed (its pull request closed unmerged), stalled or stopped. Its line says what it still waits for, and opens with draft while it is one. Its web address is its pull request. Each node stands in the lane of the garden that runs it. In your own garden its Builder and its Reviewer stand beside it, and a ticket that waits has an edge to each it waits on. A change that reads stalled names what holds it on its line. A pull request a Builder of yours handed in outside Build and land reads stalled at its address, as Build and land neither reviews it nor knows if it is still open: check it, and put it in with build-and-land.take if it still needs review. So does a pull request a Tendy of your own garden tends that Build and land does not hold: put it in with build-and-land.take unless it comes from a fork, which the person reviews by hand. An agreed change waits in draft for our Reviewer to accept the proof at that head, checks and dependencies to clear, and any yes it needs from the person. Tend then opens it for GitHub review and lands it once approved. Only the person marks a manual change ready and merges it. Use the live build-and-land.progress columns across gardens for the full list. Needs you includes manual changes and open decisions. The title there opens the garden and GitHub opens the pull request. Report blockers when asked for progress or when they change an agreed goal.";

export const leftOutName = (count: number, open: number): string =>
  open === 0
    ? `${FLOW_NAME}, ${count} left out`
    : `${FLOW_NAME}, ${count} left out, ${open} of them open`;

export const roundLine = (round: number): string =>
  round === 0 ? "" : `round ${round}`;

export const draftLine = (line: string): string =>
  line === "" ? "draft" : `draft · ${line}`;

export const owesLine = (what: readonly string[]): string =>
  `owes its proof: ${what[0] ?? "to be named"}`;

export const REVIEW_APPROVED = "our Reviewer approved";

export const LATER_PUSH_LINE = "takes the later push next";

export const thenLine = (line: string): string => `then ${line}`;

export const ONLY_YOU_LINE = "only you mark it ready and merge it";

export const NOT_MERGED_LINE = "GitHub did not merge it";

export const standingLine = (words: readonly string[]): string =>
  words.length <= 1
    ? (words[0] ?? "")
    : `${words[0]} · ${words.length - 1} more`;

export const REVIEWER_ENDED_LINE = "its Reviewer ended before its review";

export const noReviewerLine = (why: string): string => `no Reviewer · ${why}`;

export const noReviewerLetter = (
  name: string,
  url: string,
  head: string,
  why: string,
): string =>
  `No Reviewer starts for ${name}'s hand-in at ${shortOf(head)} on ${url}: ${why}. Build and land tries again at each look and tells you again only if the cause changes. Clear the cause; nothing lands unreviewed meanwhile.`;

export const UNLOOPED_LINE =
  "handed in outside Build and land: check it, then build-and-land.take it if still open";

export const TENDED_OUTSIDE_LINE =
  "tended outside Build and land: build-and-land.take it";

export const FORKED_OUTSIDE_LINE = "a fork: the person reviews it by hand";

export const idleLine = (name: string): string =>
  `${name} idle · changes asked`;

export const githubHeldLetter = (
  name: string,
  url: string,
  head: string,
  whys: readonly string[],
): string =>
  [
    `${name} is idle on ${url} at ${shortOf(head)}. Its Reviewer here passed it, but GitHub still holds it for these causes.`,
    ...whys.map((one) => `- ${one}`),
    `Have ${name} read pr.owes and the waits in pr.view, which say who each cause waits on and whether Tend asks again by itself. Where Tend does not, as when a request was taken off or refused or the pull request is not from Tend's login, ask the person named yourself. Give ${name} each change still owed as one concrete step. You are told this once a head.`,
  ].join("\n");

export const GITHUB_HOLDS_WHY =
  "GitHub holds it now on a review named on the flow, so landing is not asked of you yet";

export const pullEndedWhy = (state: string): string =>
  `its pull request ${state}, so nothing is left to clear`;

export const CLOSED_LINE = "its pull request closed unmerged";

export const ENDED_LINE = "its Tendy ended";

export const PLAN_TO_BUILDERS = "from-a-plan-to-builders";

export const PLAN_TO_BUILDERS_WHEN =
  "Read when the person agrees a plan of tickets, or asks you to build some of them: how one Builder is started for each ticket, and what you do after.";

export const PLAN_TO_BUILDERS_BODY = `When the person agrees a plan to build, start one Builder for each ticket with \`build-and-land.start\`. When they ask for some tickets only, start those only. Start nothing before they agree, and nothing for a question about the plan: what is left, what a ticket means or how long it takes is answered in words.

Before promising a merge without the person, read \`build-and-land.flow\` in the garden doing the work. Check its landing warnings and open decisions. Flag conflicting settings while the person is here. A request to keep working grants no approval. Continue independent work.

Each start takes:

- key: that ticket's own name, as its id or a few words, and another ticket takes another key. The same key and brief again starts no second Builder.
- brief: the person's words as they said them, and the agreed verification, where the ticket lives when it has one, then what the Builder needs that the ticket does not hold: where in the code to begin, and what must not change. It starts from the brief and not from this conversation. Keep decisions in the ticket, so a Builder that starts later reads them there; when one is made while a ticket waits, start it again under its key with the brief changed.
- waitsOn: the keys of the tickets it waits on, empty when it waits on none. Start those first. A ticket that waits starts its Builder by itself once the last one it waits on lands.

Start every ticket asked for in one turn. The Builder and Reviewer handle ordinary corrections. If a step-back review sends you a blocker, settle it with the worker and agree on a concrete next step. Bring the person only a decision that requires them. Each Builder agrees how to prove its change. Tend keeps it in draft for review of that proof and asks for the person's yes where needed before opening it for GitHub review. Unless the person takes over, Tend lands it once all checks and reviews pass. For ongoing tracking, offer the live build-and-land.progress columns with \`board.add\` if missing. They refresh each minute across gardens. Point to the board and flag any decision blocking the goal. Do not forward routine reviews or answer for the workers: the person speaks to each one directly. When you need to know where each stands, read \`build-and-land.flow\`.`;
