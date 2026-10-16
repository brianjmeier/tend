import { expect, test } from "bun:test";

import { R16_UNSAID } from "../../testing/r16-fence";
import { projectPeerGuidance, STATION_LEAD_ON_PROJECTS, withProjectPeers } from "./peer-guidance";

const ON_PROJECT = [{ kind: "ticket", id: "THE-1" }, { kind: "project", id: "p1" }];

test("a session on a project is shown how to find its peers, tell them, spare a resting one, and leave a note on a ticket nobody works, on the Backlog station given", () => {
	const guidance = projectPeerGuidance("backlog-2");
	expect(guidance).toContain("`sessions.peers` with `{ref: {kind: \"project\", id: \"<your project ref's id>\"}}`");
	expect(guidance).toContain("the project lead is one of them");
	expect(guidance).toContain("`sessions.transcript`");
	expect(guidance).toContain("`{id: \"brave-heron\", body, delivery: \"steer\", when: \"now\"}`");
	expect(guidance).toContain("`delivery: \"queue\"` only when your words cannot change its work in flight");
	expect(guidance).toContain("send `when: \"running\"`, so you never wake it");
	expect(guidance).toContain("leave a ticket note instead");
	expect(guidance).toContain("`actions.backlog-2.ticketNote` with `{ticket: \"THE-123\", body}`");
	expect(guidance).toContain("becomes a comment on it in Linear");
});

test("R16: the guidance fences the project: the session's ticket is its scope, no ticket is started, taken, ranked or suggested, and nothing frames the project as owed", () => {
	const guidance = projectPeerGuidance("backlog");
	expect(guidance).toContain("Your ticket is your scope. A project is not a mandate: never start, take, rank or suggest a ticket");
	expect(guidance).not.toMatch(R16_UNSAID);
	expect(STATION_LEAD_ON_PROJECTS).not.toMatch(R16_UNSAID);
});

test("a brief carries the guidance only for a session wearing a project ref", () => {
	expect(withProjectPeers("Fix PR #7.", ON_PROJECT, "backlog")).toBe(`Fix PR #7.\n\n${projectPeerGuidance("backlog")}`);
	expect(withProjectPeers("Fix PR #7.", [{ kind: "ticket", id: "THE-1" }], "backlog")).toBe("Fix PR #7.");
});
