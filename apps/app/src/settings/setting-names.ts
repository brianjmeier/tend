import type { ListedSetting } from "../../../../packages/protocol/src/index";

const NAMES: Readonly<Record<string, string>> = {
  "pr.landNeedsApproval": "Require approval of the latest commit",
  "pr.approvalChecks": "Checks that wait for approvals",
  "pr.readFirst": "Read comments before sending them to a Fixer",
  "pr.followUpsOnceApproved": "Follow up after approval",
  "pr.stackedStayDrafts": "Keep stacked changes in draft",
  "pr.reviewBotOutvotes": "Count bot approval when resolving objections",
  "pr.protectedReviewers": "Reviewers whose objections must stay open",
  "pr.reviewerClearsAddOnly": "Reviewer exception for additive migrations",
  "pr.adrLabel": "Label for decisions that need my approval",
  "pr.hazardPaths": "Paths that need my approval",
  "pr.nothingWithoutYou": "When landing needs my approval",
  "pr.mostFiles": "File limit per pull request",
  "pr.peopleAfterBot": "Ask people after the bot reviews",
  "pr.dismissalListsFindings": "Include findings in dismissal messages",
  "pr.holdMarker": "Review hold marker",
  "pr.holdHours": "Review hold duration",
  "reviewers.guardians": "Ask guardians to review",
  "commands.held": "Let heavy commands wait in line",
  repository: "Working repository",
  "rebuildable.folders": "Folders Tend can delete and rebuild",
  "rebuildable.freeUnder": "Free space threshold for cleanup",
  "snooze.role": "Backyard role",
  "snooze.atOnce": "Snoozed turns at once",
};

/** What still reads as a name, on two lines at most in a narrow window. */
export const NAME_MOST = 80;

const FIRST_SENTENCE = /^.*?[.!?](?=\s+\p{Lu})/su;

/** A toolkit may write a whole paragraph as its label. Its first sentence is the name, or as many of its words as fit. */
export const shortened = (label: string): string => {
  if (label.length <= NAME_MOST) return label;
  const sentence = (FIRST_SENTENCE.exec(label)?.[0] ?? label).replace(
    /\.$/,
    "",
  );
  if (sentence.length <= NAME_MOST) return sentence;
  const fits = sentence.slice(0, NAME_MOST);
  const space = fits.lastIndexOf(" ");
  const words = space > 0 ? fits.slice(0, space) : fits.slice(0, -1);
  return `${words.replace(/[\s,;:]+$/, "")}…`;
};

export const nameOf = ({
  id,
  label,
}: {
  readonly id: string;
  readonly label: string;
}): string => NAMES[id] ?? shortened(label);

export const titleOf = (one: ListedSetting): string => nameOf(one.setting);

export const shortNamed = (one: ListedSetting): ListedSetting => ({
  ...one,
  setting: { ...one.setting, label: titleOf(one) },
});
