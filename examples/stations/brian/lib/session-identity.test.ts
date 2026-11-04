import { expect, test } from "bun:test";

import { conversationTestKit } from "tend/testing";
import { RENAME_ATTEMPTS } from "tend";
import { wearing } from "./same-ref";
import { renamedTo, renameSession, type Renaming } from "./session-identity";

test("a change that changes nothing renames nothing", async () => {
	const kit = conversationTestKit();
	const { id } = await kit.sessions.spawn({ displayName: "Builder", refs: [{ kind: "pr", id: "#1" }], conversation: { keepAlive: false, prompt: "go" } });
	await renameSession(kit.sessions, id, wearing({ kind: "pr", id: "#1" }));
	await renameSession(kit.sessions, id, renamedTo("Builder"));
	expect(kit.props()[0]!.identityRevision).toBe(0);
});

test("a writer that keeps losing the race gives up after a bounded number of attempts, naming the refusal", async () => {
	const kit = conversationTestKit();
	const { id } = await kit.sessions.spawn({ displayName: "Builder", conversation: { keepAlive: false, prompt: "go" } });
	let attempts = 0;
	const sessions: Renaming = {
		identity: kit.sessions.identity,
		rename: async (renamedId, rename) => {
			attempts += 1;
			const standing = await kit.sessions.identity(renamedId);
			await kit.sessions.rename(renamedId, { displayName: `Other ${attempts}`, expectedIdentityRevision: standing.identityRevision });
			await kit.sessions.rename(renamedId, rename);
		},
	};
	await expect(renameSession(sessions, id, renamedTo("Mine"))).rejects.toThrow(/identity revision changed/);
	expect(attempts).toBe(RENAME_ATTEMPTS);
	expect(kit.props()[0]!.displayName).toBe(`Other ${RENAME_ATTEMPTS}`);
});
