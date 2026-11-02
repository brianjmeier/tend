
export type CloneRetention = { readonly fragment: string; readonly sentence: string };

const said = (fragment: string, sentence: string): CloneRetention => ({ fragment, sentence });

export const CLONE_RETENTION = {
	removed: said("already removed", "Already removed."),
	extraFiles: said("files outside the checkout", "The clone directory contains additional files outside the checkout."),
	originChanged: said("origin changed", "The checkout origin no longer matches its recorded repository."),
	dirty: said("changed or untracked files", "The checkout contains changed or untracked files."),
	ignoredLocalFiles: said("ignored local files", "The checkout holds ignored files that are not dependencies or build output, such as a local .env."),
	localCommits: said("local commits outside origin", "Local commits or stashes are not covered by the recorded origin refs."),
	clean: said("clean", "No local file changes or commits outside the recorded origin refs."),
	notOwned: said("workspace not owned", "This clone has no confirmed removed owner; it may still be in use."),
	leftWithoutArchiving: said("left without archiving", "The session left without archiving; the clone stayed."),
} as const;

const removeByHand = "Remove the clone by hand once its work is safe.";

export const UNVERIFIED = {
	metadataMissing: said("metadata missing", `metadata.json is missing beside the checkout, so Tend cannot confirm it made this clone. ${removeByHand}`),
	metadataMismatched: said("metadata mismatched", `metadata.json does not match this clone, so Tend cannot confirm it made it. ${removeByHand}`),
	metadataPermissions: (path: string) => said("metadata permissions changed", `metadata.json is not private to you: chmod 600 ${path}`),
	repositoryUnmanaged: (repository: string) => said("repository no longer managed", `The clone's repository ${repository} is no longer in the managed catalog. Add it back, or ${removeByHand.toLowerCase()}`),
	checkoutMissing: said("checkout missing", `The checkout directory is missing or is a symbolic link. ${removeByHand}`),
	checkoutPermissions: (path: string) => said("checkout permissions changed", `The checkout has group or other permissions: chmod 700 ${path}`),
	checkoutOwner: (path: string) => said("checkout owned by another user", `The checkout belongs to another user: chown "$(whoami)" ${path}`),
	gitNotDirectory: (path: string) => said(".git is not a directory", `The checkout's .git is not a real directory, such as a worktree file, so Tend cannot read its history. Restore ${path} or ${removeByHand.toLowerCase()}`),
} as const;

const IGNORED_FILE_FRAGMENT = " is not tool output";

/** Whether a clone is kept only for ignored files, such as a local .env: nothing a commit would lose. */
export const isIgnoredFilesOnly = ({ fragment }: { readonly fragment?: string }): boolean =>
	fragment === CLONE_RETENTION.ignoredLocalFiles.fragment || (fragment?.endsWith(IGNORED_FILE_FRAGMENT) ?? false);

export const ignoredLocalFile = (path: string): CloneRetention => said(`${path}${IGNORED_FILE_FRAGMENT}`, `The checkout holds ${path}, an ignored file that is not dependencies, build output or a tool's own state.`);

export const couldNotVerify = (detail: string): CloneRetention => said("could not verify", `Could not verify the checkout: ${detail}`);

const BY_SENTENCE = new Map([
	...Object.values(CLONE_RETENTION).map((each) => [each.sentence, each] as const),
	["The checkout contains changed, untracked, or ignored files.", CLONE_RETENTION.dirty] as const,
]);

export const retentionOf = ({ reason, fragment }: { readonly reason: string; readonly fragment?: string }): CloneRetention => {
	if (fragment !== undefined) return said(fragment, reason);
	const bare = reason.replace(/^Clone retained: /, "");
	return said(BY_SENTENCE.get(bare)?.fragment ?? "could not verify", bare);
};
