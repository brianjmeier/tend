import { stampOf, titled, unnamedReference, type Trouble } from "tend";

export const STEP_BACK_AFTER = 3;

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000;

export type TitledPull = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly url: string;
  readonly title: string;
};

const byNumber = (pull: TitledPull): string =>
  titled(pull.title, `${pull.owner}/${pull.repo}#${pull.number}`);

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

export const proofLetter = (
  url: string,
  head: string,
  named: boolean,
  owes: readonly string[],
): string =>
  named
    ? `${url} at ${shortOf(head)} still owes its proof: ${owes.join("; ")}. Show it at that head and record it with pr.proved, or change what proves it with pr.agree. Its Reviewer reads the change once that is in.`
    : `${url} has no agreed proof. Say with pr.agree how it is proven and whether it needs the person, then record what you show at ${shortOf(head)} with pr.proved. Its Reviewer reads the change once that is in.`;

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

const contextOf = (
  pull: TitledPull,
  head: string,
  approvedAt: string,
  reasons: readonly string[],
): string => {
  if (head !== approvedAt)
    return `${byLink(pull)} moved to ${shortOf(head)} after it was approved at ${shortOf(approvedAt)}, and its Builder ended, so nobody reviews or merges it. Review it and merge it yourself, or leave it.`;
  if (reasons.length === 0)
    return `${byLink(pull)} passed review in Build and land at ${shortOf(head)} and nothing holds it, but its Builder ended, so Tend merges it only on your word.`;
  return [
    `${byLink(pull)} passed review in Build and land at ${shortOf(head)}, but its Builder ended, so Tend does not merge it. Only you can clear what holds it:`,
    ...reasons.map((one) => `- ${one}`),
    `Clear them and merge it yourself, or leave it.`,
  ].join("\n");
};

export const builderEndedKey = (number: number, head: string): string =>
  `builder-ended-${number}-${head}`;

const LEAVE_IT = {
  label: "Leave it",
  consequence:
    "It stays open and unmerged, and Tend asks nothing more about it at this head.",
  lean: false,
  whole: null,
  call: null,
};

export const builderEndedTrouble = (
  pull: TitledPull,
  head: string,
  approvedAt: string,
  reasons: readonly string[],
  now: number,
): Trouble => ({
  key: builderEndedKey(pull.number, head),
  holdsUp: `${byNumber(pull)}, which nobody carries now`,
  context: contextOf(pull, head, approvedAt, reasons),
  questions: [
    {
      question: `What becomes of ${byNumber(pull)}?`,
      options:
        head === approvedAt && reasons.length === 0
          ? [
              {
                label: "Merge it",
                consequence: `Tend merges it at ${shortOf(head)} by squash, or joins the merge queue there, and the board reads it landed once GitHub has merged it.`,
                lean: true,
                whole: null,
                call: {
                  tool: "build-and-land.merge",
                  input: { number: pull.number, head },
                },
              },
              LEAVE_IT,
            ]
          : [{ ...LEAVE_IT, lean: true }],
      several: false,
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
});

export const adrAskKey = (
  owner: string,
  repo: string,
  number: number,
  head: string,
): string => `adr-merge-${owner}/${repo}#${number}-${head}`;

export const adrMergesItself = (why: string): string =>
  `it is a draft ADR and ${why}, so marking it ready could merge it: end that on GitHub, or mark it ready yourself`;

export const ADR_READY_WHY =
  "it is ready now, so the ask that stands is whether Tend merges it";

export const ADR_HELD_WHY =
  "something holds it now, so Tend merges nothing and asks again once nothing does";

export const adrMergeTrouble = (
  pull: TitledPull,
  head: string,
  now: number,
): Trouble => ({
  key: adrAskKey(pull.owner, pull.repo, pull.number, head),
  holdsUp: `${byNumber(pull)}, an ADR that merges only on your word`,
  context: `${byLink(pull)} is an ADR. It passed review in Build and land at ${shortOf(head)}, and nothing else holds it: it is approved, ready, green, mergeable and unblocked. Tend merges an ADR only if you say so here.`,
  questions: [
    {
      question: `Should Tend merge the ADR ${byNumber(pull)}?`,
      options: [
        {
          label: "Merge it",
          consequence: `Tend merges it at ${shortOf(head)} by squash, or joins the merge queue there. If it moved or anything holds it by then, nothing merges.`,
          lean: false,
          whole: null,
          call: {
            tool: "build-and-land.mergeAdr",
            input: {
              owner: pull.owner,
              repo: pull.repo,
              number: pull.number,
              head,
            },
          },
        },
        LEAVE_IT,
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

export const STILL_DRAFT = "it is still a draft: mark it ready for review";

export const HEAD_MOVED_WHY =
  "its head moved, so the ask about it that stands now is at its new head";

export const MOVED_LINE = "moved after review, nobody carries it";

export const tendedNowWhy = (name: string): string =>
  `${name} tends it now, so it is not yours alone`;

export const HANDED_BACK_WHY =
  "its Builder ended, so Tend does not merge it: the ask about it that stands now names what holds it";

export const BACK_TO_DRAFT =
  "it went back to draft after Tend readied it at this head: mark it ready yourself once it may land";

export const notMergedLetter = (
  url: string,
  head: string,
  why: string,
): string =>
  `GitHub did not merge ${url} at ${shortOf(head)}: ${why}. Tend tries the merge again at a new head, or once the person answers its ask.`;

export const githubNoReason = (why: string): string =>
  `GitHub did not merge it: ${why}`;

export const DEQUEUED = "it left the merge queue at this head";

export const CI_WAITING = "waiting for CI";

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
const ticketNamed = ({ key, brief }: Named): string => {
  const first = brief?.trim().split("\n")[0] ?? "";
  const short =
    first.length > TITLE_CHARS ? `${first.slice(0, TITLE_CHARS - 1)}…` : first;
  return unnamedReference([key]) === null || short === ""
    ? key
    : titled(short, key);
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

export const START_SAYS = `Starts a Builder in your garden for one ticket of a plan the person agreed: call it once for each ticket they asked to build, with a key of that ticket's own and a brief that holds the person's words as they said them, where the ticket lives, and what the Builder needs that the ticket does not hold, since it starts from that brief. Asked again with the same key and brief it answers the Builder it started and starts none. A ticket that still waits takes a new brief under its key, and its Builder starts from the brief kept last. waitsOn names, by key, the tickets of the same plan it waits on, or none: a ticket that waits starts no Builder until the last one it waits on lands. Its work is reviewed when it hands it in, and approved work leaves draft once its checks pass and merges once nothing holds it, or the person is asked when only they can clear what does. Start a Builder with this, not \`garden.start\`, whose Builder nothing reviews; a Tendy already started that tends a pull request goes in with build-and-land.take. After your last start, tell the person in one line that the Builders stand on your board's graph, where they speak to each one: do not relay what a Builder says.`;

export const DROP_SAYS =
  "Drops a ticket of yours that waits, by its key, once the person asks you to: it starts no Builder, leaves your board's graph, and the ask about it closes. A ticket another one waits on is dropped after that one.";

export const TAKE_SAYS =
  "Puts work already in progress in Build and land: tendy is a Tendy one level down in your garden that tends the pull request owner/repo#number, such as a Fixer on one that already exists. A ticket it built here that stopped before a pull request goes on with this one. It keeps its role, and a Reviewer is assigned that pull request now and at each new head it shows, posting its review on it.";

export const REVIEW_AGAIN_SAYS =
  "Runs when the person picks Hand it in again on the ask a Reviewer gone raised: a new Reviewer under your garden reads the work tendy handed in at head, round round. The same again answers the same Reviewer, and work that moved since is refused. It runs on the person's word only, never yours.";

export const MERGE_SAYS =
  "Runs when the person picks Merge it on the ask a Builder that ended raised: the approved pull request number of your garden is merged by squash at head through pr.merge, once nothing holds it. Merged already it answers so, and one that moved since, or that someone tends now, is refused. It runs on the person's word only, never yours.";

export const MERGE_ADR_SAYS =
  "Runs only when the person picks Merge it on the ask Build and land raised about an ADR: the ADR owner/repo#number of your garden, approved in Build and land at head, is merged by squash at that head, or joins its merge queue, through pr.merge with the person's consent. Refused unless that ask stands at that head, it is still an ADR, nothing else holds it, it is on no train and its tender is the one Build and land holds or nobody. Neither you nor any other ask can call it, and nobody's word that the person agreed counts.";

export const FLOW_NAME = "Who builds what";

export const FLOW_PROPOSED = `${FLOW_NAME}: each Builder, its Reviewer and where it stands`;

export const NOTHING_STARTED =
  "No Builder yet: agree a plan with this garden's Tendy, and one Builder starts for each ticket.";

export const FLOW_SAYS =
  "Each change Build and land holds in your garden and in every garden under yours, as the person sees it on your board: one work node per change, titled by its key, its line the round and the verdict, its state one of waiting, assigned, building, handed in, in review, changes asked, approved, ready, waits on you, in merge queue, landed, stalled or stopped, and its web address its pull request. Each node stands in the lane of the garden that runs it. In your own garden its Builder and its Reviewer stand beside it, and a ticket that waits has an edge to each it waits on. A change that reads stalled names what holds it on its line. A pull request a Builder of yours handed in outside Build and land reads stalled at its address, as Build and land neither reviews it nor knows if it is still open: check it, and put it in with build-and-land.take if it still needs review. So does a pull request a Tendy of your own garden tends that Build and land does not hold: put it in with build-and-land.take to have it reviewed, unless its line says it comes from a fork, which take refuses and the person reviews by hand. Approved in Build and land is not approved on GitHub: a line that says not on GitHub names the reviewers who still hold it and who clears that, and Tend neither merges nor asks the person to land it meanwhile. The person reads the same graph, so do not tell them what it shows.";

export const leftOutName = (count: number, open: number): string =>
  open === 0
    ? `${FLOW_NAME}, ${count} left out`
    : `${FLOW_NAME}, ${count} left out, ${open} of them open`;

export const roundLine = (round: number, verdict: string): string => {
  if (round === 0) return "";
  if (verdict) return `round ${round}, ${verdict}`;
  return round > STEP_BACK_AFTER
    ? `round ${round} · step back`
    : `round ${round}`;
};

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

export type HeldOn = {
  readonly changes: readonly string[];
  readonly waiting: readonly string[];
  readonly unknown: boolean;
  readonly unapproved: boolean;
  readonly adr: boolean;
};

const logins = (named: readonly string[]): string =>
  named.map((login) => `@${login}`).join(", ");

export const githubHeldLine = (held: HeldOn): string => {
  const parts = [
    ...(held.changes.length > 0 ? [`changes ${logins(held.changes)}`] : []),
    ...(held.waiting.length > 0 ? [`waiting ${logins(held.waiting)}`] : []),
    ...(held.unknown ? ["review state unknown"] : []),
    ...(held.unapproved ? ["needs GitHub approval"] : []),
    ...(held.adr ? ["ADR"] : []),
  ];
  const line = parts.length > 0 ? parts.join(" · ") : "held on GitHub";
  return `${line.charAt(0).toUpperCase()}${line.slice(1)}`;
};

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

export const PLAN_TO_BUILDERS_BODY = `When the person agrees a plan, start one Builder for each ticket with \`build-and-land.start\`. When they ask for some tickets only, start those only. Start nothing before they agree, and nothing for a question about the plan: what is left, what a ticket means or how long it takes is answered in words.

Each start takes:

- key: that ticket's own name, as its id or a few words, and another ticket takes another key. The same key and brief again starts no second Builder.
- brief: the person's words as they said them, and where the ticket lives when it has one, then what the Builder needs that the ticket does not hold: where in the code to begin, and what must not change. It starts from the brief and not from this conversation. Keep decisions in the ticket, so a Builder that starts later reads them there; when one is made while a ticket waits, start it again under its key with the brief changed.
- waitsOn: the keys of the tickets it waits on, empty when it waits on none. Start those first. A ticket that waits starts its Builder by itself once the last one it waits on lands.

Start every ticket asked for in one turn. The Builder and Reviewer handle ordinary corrections. If a step-back review sends you a blocker, settle it with the worker and agree on a concrete next step. Bring the person only a decision that requires them. Each Builder hands its work to a Reviewer, and an approved pull request leaves draft by itself once its checks pass and merges once nothing holds it; when only the person can clear what holds it, they are asked. Tell the person in one line that the Builders stand on this garden's graph, then stop. Do not forward routine reviews or answer for the workers: the person speaks to each one directly. When you need to know where each stands, read \`build-and-land.flow\`.`;
