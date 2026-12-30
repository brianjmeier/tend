import { AUTHOR_RULES } from "./authors";

const POST_HERE =
  "Open review-checklist before you begin. Report each check with review-approval.progress as you work. Read post-or-hold before you leave your review. Use review-approval.hold for any approval that needs the person. Your findings are checked against the diff before the review posts.";

const sinceWords = (posted: string): string =>
  `The last review of it was posted at \`${posted.slice(0, 7)}\`, so read most closely what changed since then.`;

export const briefOf = (posted: string | null, closer: boolean): string =>
  [
    ...(posted === null ? [] : [sinceWords(posted)]),
    ...(closer ? [CLOSER_LOOK] : []),
    POST_HERE,
  ].join(" ");

export const CLOSED_ENDS = "the pull request it reviewed is merged or closed";

const shortOf = (commit: string): string => `\`${commit.slice(0, 7)}\``;

export const headMovedWords = (now: string): string =>
  `nothing was posted: the pull request's head moved to ${shortOf(now)}, and your checkout now stands there; read the change again, check each of your findings again, and leave your review of that commit with \`review.post\``;

export const unmovedWords = (now: string, why: string): string =>
  `nothing was posted: the pull request's head moved to ${shortOf(now)}, and your checkout could not be put there: ${why}`;

export const NOTHING_HANDED =
  "no pull request is yours to review: a Reviewer here is started on one by the Lookout of its garden";

export const NOT_OPEN =
  "the pull request you review is merged or closed, so nothing is posted";

export const NOT_A_TENDY =
  "a review of a pull request opened by somebody else is read and posted by the Reviewer started on it";

export const UNKEPT =
  "the Reviewers toolkit could not keep what it did, so nothing changed: it looks again on its next look";

export const noRepositoryWords = (chosen: string): string =>
  `The repository this garden works in is ${chosen}, which names no repository on GitHub, nor a checkout whose origin is one: choose another on the garden's board`;

export const conflictLine = (base: string): string =>
  `This pull request conflicts with \`${base}\`, so I'll review it once the conflicts are resolved.`;

export const listed = (names: readonly string[]): string =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export const failingLine = (
  checks: readonly string[],
  head: string,
): string => {
  const at = `\`${head.slice(0, 7)}\``;
  if (checks.length === 0)
    return `This pull request's checks fail at ${at}, so I'll review it once they pass.`;
  if (checks.length === 1)
    return `The check ${listed(checks)} fails at ${at}, so I'll review this pull request once it passes.`;
  return `The checks ${listed(checks)} fail at ${at}, so I'll review this pull request once they pass.`;
};

export const heldLine = (head: string): string =>
  `I reviewed this pull request at \`${head.slice(0, 7)}\`, and I'll post the review once a person has read it: nothing is needed from you until then.`;

export const HOLD_TAKEN =
  'Your hold is kept at the head you read. Now leave "approve" with `review.post`: it is kept for the person instead of posted.';

export const APPROVAL_KEPT =
  'Your approval is kept for the person and not posted. If the person tells you what must change, leave "changes" with `review.post`.';

export const APPROVAL_ALREADY_KEPT =
  'your approval of this head is kept for the person already, so nothing more was kept: leave "changes" with `review.post` only once the person tells you what must change';

export const HELD_AGAIN =
  'Your approval of this head is kept for the person. Leave nothing more now: once the person tells you what must change, leave "changes" with `review.post`.';

export const needsYesWords = (paths: readonly string[]): string =>
  `nothing was posted: ${
    paths.length === 0
      ? "it changes more files than GitHub lists"
      : `it changes ${listed(paths.length > 3 ? [...paths.slice(0, 3), `${paths.length - 3} more`] : paths)}`
  }, which needs the person's yes. Hold it first with \`review-approval.hold\`, by your skill post-or-hold, then leave "approve" again: Tend draws the migration on their card itself`;

export const NOT_EXERCISED =
  'nothing was posted: an approval needs the changed behavior exercised at this head, as Tend asks of its own changes. Run it, report "Exercise the changed behavior" with `review-approval.progress` at state "done" with what happened, then leave "approve" again. When it cannot run, hold the approval with `review-approval.hold`. When nothing in it runs, report state "skipped" and why';

export const NO_REASON =
  'a hold names at least one reason, and nothing was kept: hold only for a reason your skill post-or-hold names, otherwise leave "approve" with `review.post`';

export const ONLY_THE_PERSON =
  "only the person posts a held approval, with its press on the board of the Reviewer that held it";

export const NOTHING_HELD =
  "nothing is held at that commit of this pull request any more, so nothing was posted";

export const PRESS_MOVED =
  "the pull request has a new head since it was reviewed, so nothing was posted: its Reviewer reads it again";

export const STARTED_BY_THE_PERSON =
  "only the person starts a review with automatic reviews off, with the press on its row of the garden's board";

export const NOT_WANTED =
  "this pull request is not waiting on a review now, so none was started";

export const NOT_SEEN =
  "this garden has not seen that pull request open in its repository, so no review was started";

export const STARTS_ON_THE_NEXT_LOOK = "Its review starts within five minutes.";

export const CLOSER_LOOK =
  "The author gets the closer look: judge the change against the ticket it links, and read it for security more strictly than usual.";

export const notAnAuthor = (login: string, seen: readonly string[]): string =>
  seen.length === 0
    ? `${login} has opened no pull request this garden has seen, and nobody has yet, so nobody can be picked`
    : `${login} has opened no pull request this garden has seen: pick ${listed(seen)}`;

export const ONLY_HERE =
  "an author is added to the list by the person, or by the Lookout of a garden looking at a repository, for that garden";

export const BACK_TO_REVIEWED =
  "the pull request returned to a commit already reviewed";

export const ALREADY_POSTED =
  "your review of this head is posted already, so nothing more was posted: the pull request waits on its author now";

export const waitsWords = (why: string): string =>
  `${why}, so your review is paused and this is not posted: you are told when it can be reviewed again`;

export const waitLetter = (why: string): string =>
  `The pull request you review waits: ${why}. Do not post now; you are told when it can be reviewed again.`;

export const CLEAR_LETTER =
  "The pull request you review can be reviewed again. Leave your review of it with `review.post`.";

export const AUTO_OFF =
  "Automatic reviews are off, so this is not posted. It can be posted once they are on again.";

export const DRAFT_WHY = "it is a draft";

export const UNKNOWN_WHY = "GitHub does not yet know whether it merges cleanly";

export const conflictWhy = (base: string): string =>
  `it conflicts with \`${base}\``;

export const failingWhy = (checks: readonly string[], head: string): string => {
  const at = `\`${head.slice(0, 7)}\``;
  if (checks.length === 0) return `its checks fail at ${at}`;
  if (checks.length === 1) return `the check ${listed(checks)} fails at ${at}`;
  return `the checks ${listed(checks)} fail at ${at}`;
};

export const POST_ASKS = {
  question: "Post this approval?",
  says: "It is posted on GitHub under your name, at the commit that was read.",
};

export const ASK_INSTEAD =
  "To ask for changes instead, tell this Reviewer what must change. It posts the request.";

export const ONLY_ITS_OWN_PRESS =
  "only a press the Reviewers toolkit drew on a board does this, and this one was drawn by something else, so nothing was done";

export const STOPPED_LETTER =
  "The pull request has new commits since the person started this review. Do not post; you are told if they start it again.";

export const STOPPED =
  "the pull request has new commits since the person started this review, so this is not posted: you are told if they start it again";

export const REPOSITORY_MOVED =
  "this garden now looks at another repository than this pull request's, so this is not posted";

export const PRIVATE_REVIEW =
  "This review stayed in Tend. Nothing was posted on GitHub.";

export const BEING_POSTED =
  "Review submission unconfirmed. Check GitHub before taking further action.";

export const RECORD_GONE =
  "this pull request is no longer kept in this garden, so nothing was done";

export const adrWhy = (label: string): string =>
  `it carries the label ${label}`;

export const TAKEN_OFF_BY_THE_PERSON = `Only the person can change this rule. Ask them to choose “Allow routine approvals” for this author under “${AUTHOR_RULES}”.`;

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

const someOf = (names: readonly string[]): string =>
  names.length > 3 ? `${names.slice(0, 3).join(", ")}, …` : names.join(", ");

export const sharedFilesWords = (files: readonly string[]): string =>
  `${plural(files.length, "file", "files")} it changes: ${someOf(files)}`;

export const sharedFoldersWords = (folders: readonly string[]): string =>
  `${plural(folders.length, "folder", "folders")} it changes in: ${someOf(folders)}`;

export const keptWords = (count: number): string =>
  `${plural(count, "memory", "memories")} of its garden about them`;

export const noWorktreeWords = (repository: string): string =>
  `no other Tendy works in a worktree of ${repository}`;

export const NO_SHARED_PATHS = "no Tendy changes these paths";

export const awayWords = (name: string, machine: string): string =>
  `${name} changes these paths on ${machine}, and a guardian on another machine is not picked yet`;

export const notTakingWords = (name: string): string =>
  `${name} changes these paths, but nothing takes reviews for it: its role carries no Reviewers, or its garden's Listeners are off`;

export const unseenWords = (why: string): string =>
  `who works on what could not be read: ${why}`;

export const unlistedWords = (why: string): string =>
  `the pull request's files could not be read: ${why}`;

export const wouldGuardWords = (name: string, reason: string): string =>
  `${name} would guard it: ${reason}.`;

export const askedWords = (name: string, reason: string): string =>
  `Handed to ${name}, which takes it within a minute: ${reason}.`;

export const guardsWords = (name: string, reason: string): string =>
  `${name} guards it: ${reason}.`;

export const hereWords = (why: string): string => `Read here: ${why}.`;

export const untakenWords = (name: string, minutes: number): string =>
  `${name} did not take it within ${minutes} minutes`;

export const endedFirstWords = (name: string): string =>
  `${name} ended before it took it`;

export const lostWords = (name: string): string =>
  `${name}'s Reviewer ended with no review posted`;

export type Uncarried = { readonly role: string; readonly name: string };

const ROLES_CARRY = "Each role's toolkits here";

const uncarriedList = (missing: readonly Uncarried[]): string =>
  missing
    .map((one) => `${one.role} role carries no ${one.name}`)
    .join(" and its ");

const addWords = (missing: readonly Uncarried[], whose: string): string =>
  `add ${missing.length === 1 ? "it" : "them"} in ${whose} garden's settings, under ${ROLES_CARRY}`;

export const uncarriedWords = (
  name: string,
  missing: readonly Uncarried[],
): string =>
  `${name} takes no reviews: its ${uncarriedList(missing)}; ${addWords(missing, "its")}`;

export const uncarriedHereWords = (missing: readonly Uncarried[]): string =>
  `no Reviewer can start here: this garden's ${uncarriedList(missing)}; ${addWords(missing, "this")}`;

export const staleWords = (name: string): string =>
  `${name} no longer takes reviews: its role carries no Reviewers here, or its garden's Listeners are off`;

export const refusedStartWords = (name: string, why: string): string =>
  `${name} could not start a Reviewer: ${why}`;

export const refusedRowWords = (name: string, why: string): string =>
  `${refusedStartWords(name, why)}. It is read here at the next look.`;

export const LOOKOUT_ENDS = "the Lookout that watched its pull request ended";

export const reviewedAbout = (link: string, verdict: string): string =>
  `Reviewed ${link}: ${verdict}`;

export const HELD_FOR_THE_PERSON = "approve, held for a person";

const FINDING_SHOWN_AT_MOST = 80;

const quoted = (words: string): string =>
  JSON.stringify(
    words.length > FINDING_SHOWN_AT_MOST
      ? `${words.slice(0, FINDING_SHOWN_AT_MOST - 1)}…`
      : words,
  );

const LINES =
  "Each finding names a path the pull request changes and a line a hunk of its diff shows, on the new side";

export const unchangedPathWords = (finding: string, path: string): string =>
  `the finding ${quoted(finding)} cites ${path}, which this pull request does not change, so nothing was posted. ${LINES}: cite a changed file, or leave the finding out.`;

export const unchangedLineWords = (
  finding: string,
  path: string,
  line: number,
): string =>
  `the finding ${quoted(finding)} cites line ${line} of ${path}, which no hunk of this pull request's diff shows, so nothing was posted. ${LINES}: cite a line the diff shows, or leave the finding out.`;

export const CHECKED_FIRST =
  "Your review is kept, and each finding is checked against the lines it cites before it posts. Nothing more is needed from you now: you are told if it does not post.";

export const BEING_CHECKED =
  "your review of this head is being checked already, so nothing more was kept: it posts once each finding is checked";

export const NOTHING_TO_CHECK = "no review's findings are yours to check";

export const CHECKER_FIRST = "its checker ends first";

export const allDroppedLetter = (
  link: string,
  reasons: readonly { readonly finding: string; readonly why: string }[],
): string =>
  [
    `Your request for changes on ${link} was not posted: the lines each finding cites did not bear it out as work for the author.`,
    ...reasons.map((one) => `- ${one.finding}\n  ${one.why}`),
    'If nothing must change, leave "approve" with `review.post`. If something must, leave "changes" again, each finding at the line that shows it; findings left again at this head wait for the person.',
  ].join("\n");

export const notPostedLetter = (link: string, why: string): string =>
  `Your checked review of ${link} was not posted: ${why}.`;

const READER_UNSTARTED = "no Tendy could be started to check its findings";

export const unstartedWhy = (why: string): string =>
  `${READER_UNSTARTED}: ${why}`;

export const CHECKED_BEFORE =
  "its findings were checked once at this head already, and were posted again";

export const READER_ENDED =
  "the Tendy checking its findings ended before it judged them all";

export const notJudgedWithin = (minutes: number): string =>
  `its findings were not all judged within ${minutes} minutes`;

export const DRAFT_HELD_GROUP = "Review held for you";

export const POST_DRAFT_ASKS = {
  question: "Post this review?",
  says: "It is posted on GitHub under your name, at the commit that was read, with every finding its check did not drop.",
};

export const NOTHING_DRAFTED =
  "no review is held for you at that commit of this pull request any more, so nothing was posted";

export const ONLY_THE_PERSON_POSTS =
  "only the person posts a held review, with its press on the board of the Reviewer that wrote it";

export const NOT_FROM_A_TENDY =
  "a garden is set up and taken down by the Tendy of the garden it grows in: ask Home's Tendy";

export const setUpBrief = (repository: string): string =>
  `Review the pull requests other people open in ${repository}. Your board lists them; the person starts each review there.`;

export const setUpWords = (garden: string): string =>
  `${garden} is set up: nothing was started or proposed. Only the person can enable automatic reviews for this repository in Settings under Pull requests and reviews.`;

export const waitsOnCardWords = (garden: string): string =>
  `${garden} is started and works in its repository. Its settings wait as one card for the person's Save. Automatic reviews stay off. Only the person can turn them on for this repository in Settings under Pull requests and reviews.`;

export const alreadyWorksWords = (
  garden: string,
  works: string,
  asked: string,
): string =>
  `${garden} already works in ${works}, not ${asked}: nothing was proposed. Changing its repository is the person's, on its board.`;

export const nothingToTakeDownWords = (garden: string): string =>
  `No garden called ${garden} grows in yours: nothing was ended.`;

export const endedWhy = (repository: string): string =>
  `the person asked for the reviews of ${repository} to stop`;
