/**
 * Why a managed clone is kept, said twice (R7): the controller's sentence,
 * which the roster records and the dialog prints, and the fragment the
 * row's reason line prints — `changed or untracked files`, never `The
 * checkout contains changed, untracked, or ignored files.` The fragment
 * rides beside the sentence from the source; a record that carries the
 * sentence alone is read back through `retentionOf`. Node-free, so the
 * page reads it too.
 */

export type CloneRetention = { readonly fragment: string; readonly sentence: string };

const said = (fragment: string, sentence: string): CloneRetention => ({ fragment, sentence });

/** The controller's verdicts (managed-workspaces.ts `inspectCleanup`), one
 *  fragment each. */
export const CLONE_RETENTION = {
	removed: said("already removed", "Already removed."),
	extraFiles: said("files outside the checkout", "The clone directory contains additional files outside the checkout."),
	originChanged: said("origin changed", "The checkout origin no longer matches its recorded repository."),
	dirty: said("changed or untracked files", "The checkout contains changed or untracked files."),
	ignoredLocalFiles: said("ignored local files", "The checkout holds ignored files that are not dependencies or build output, such as a local .env."),
	localCommits: said("local commits outside origin", "Local commits or stashes are not covered by the recorded origin refs."),
	clean: said("clean", "No local file changes or commits outside the recorded origin refs."),
	/* The roster's, not git's: who holds the clone (worker-delegation.ts `clones`). */
	heldElsewhere: said("in use elsewhere", "A session in another station still works in this clone."),
	notOwned: said("workspace not owned", "This clone has no confirmed removed owner; it may still be in use."),
	/* A departed session never reached the archive hook; nothing was recorded. */
	leftWithoutArchiving: said("left without archiving", "The session left without archiving; the clone stayed."),
} as const;

/** A clone's size on disk as a row says it: whole KB and MB, GB to one place. */
export const diskSize = (bytes: number): string => {
	const kb = bytes / 1024;
	if (kb < 1024) return `${Math.round(kb)} KB`;
	const mb = kb / 1024;
	if (mb < 1024) return `${Math.round(mb)} MB`;
	return `${(mb / 1024).toFixed(1)} GB`;
};

/** The checkout could not be read; the error's own words follow the colon. */
export const couldNotVerify = (detail: string): CloneRetention => said("could not verify", `Could not verify the checkout: ${detail}`);

const BY_SENTENCE = new Map([
	...Object.values(CLONE_RETENTION).map((each) => [each.sentence, each] as const),
	["The checkout contains changed, untracked, or ignored files.", CLONE_RETENTION.dirty] as const,
]);

/** A recorded retention back to its pair: the fragment beside the
 *  sentence when the record carries it (written since R7); a sentence
 *  alone — a record from before, which may wear the `Clone retained: `
 *  prefix of the error it was copied from — looked up, and an unknown one
 *  read as a checkout that could not be verified, the sentence still
 *  standing as the title. */
export const retentionOf = ({ reason, fragment }: { readonly reason: string; readonly fragment?: string }): CloneRetention => {
	if (fragment !== undefined) return said(fragment, reason);
	const bare = reason.replace(/^Clone retained: /, "");
	return said(BY_SENTENCE.get(bare)?.fragment ?? "could not verify", bare);
};
