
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

export const diskSize = (bytes: number): string => {
	const kb = bytes / 1024;
	if (kb < 1024) return `${Math.round(kb)} KB`;
	const mb = kb / 1024;
	if (mb < 1024) return `${Math.round(mb)} MB`;
	return `${(mb / 1024).toFixed(1)} GB`;
};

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
