import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LEADS_KIND } from "./lead-ref";
import { createLeadTalkBack } from "./lead-talk-back";
import { projectLeadRefsOf } from "./projects";

const roots: string[] = [];
afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const world = async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-lead-talk-back-"));
	roots.push(root);
	const talkBack = createLeadTalkBack({ root, name: "project-lead-talk-back.json", now: () => "2026-10-20T12:00:00.000Z" });
	const mailbox: { id: string; revision: number; to: string; from: { kind: "agent"; sessionId: string }; body: string; createdAt: string }[] = [];
	const sent: { id: string; body: string; tags?: string[] }[] = [];
	const asked: unknown[] = [];
	const transcript = { revision: 0, rows: [] as { role: "user" | "agent"; text: string }[] };
	const tend = {
		sessions: {
			peers: async (ref: unknown) => { asked.push(ref); return { sessions: [{ id: "station-lead", archived: false }, { id: "project-lead", archived: false }, { id: "other-project-lead", archived: false }] }; },
			messages: async ({ id, afterRevision }: { id: string; afterRevision?: number }) => ({ messages: mailbox.filter((mail) => mail.to === id && mail.revision > (afterRevision ?? 0)), nextRevision: mailbox.length }),
			transcript: async () => ({ revision: transcript.revision, items: transcript.rows.map(({ role, text }) => ({ item: { role, parts: [{ kind: "text", text }] } })) }),
			send: async (input: { id: string; body: string; tags?: string[] }) => { sent.push(input); },
		},
	} as never;
	const lead = (id: string, project: string, status: "running" | "idle", revision: number) => ({ id, displayName: `Lead · ${project}`, alive: true, inputRevision: mailbox.filter((mail) => mail.to === id).length, refs: projectLeadRefsOf({ id: project }, "backlog"), conversation: { program: "pi", status, revision, epoch: 1, pendingRequests: 0 } }) as never;
	const mail = (to: string, from: string, body: string, createdAt = "2026-10-20T12:00:00.000Z") => mailbox.push({ id: `m-${mailbox.length + 1}`, revision: mailbox.length + 1, to, from: { kind: "agent", sessionId: from }, body, createdAt });
	const standing = (id: string, project: string) => ({ slot: `project-lead-${project}`, station: "backlog", name: `Lead · ${project}`, session: lead(id, project, "idle", 1) as never });
	return { talkBack, tend, mail, sent, asked, transcript, lead, standing };
};

const hearReply = async (from: string, answers: boolean) => {
	const w = await world();
	const sessions = (status: "running" | "idle", revision: number) => [w.lead("project-lead", "p1", status, revision)] as never[];
	const leads = [w.standing("project-lead", "p1")];
	await w.talkBack.pass(w.tend, leads, sessions("idle", 1));
	w.mail("project-lead", from, "What changed on the digest?");
	await w.talkBack.pass(w.tend, leads, sessions("running", 2));
	expect(w.sent).toEqual([]);
	if (answers) w.mail(from, "project-lead", "Two tickets moved.", "2026-10-20T12:00:05.000Z");
	w.transcript.revision = 5;
	w.transcript.rows = [
		{ role: "user", text: "[tend mail] Coordination messages delivered to this session — not ordinary human chat in this conversation.\n\nfrom session called-a · message 1\nWhat changed on the digest?" },
		{ role: "agent", text: "Two tickets moved." },
	];
	await w.talkBack.pass(w.tend, leads, sessions("idle", 5));
	await w.talkBack.pass(w.tend, leads, sessions("idle", 5));
	return w;
};

test("a project lead's reply is carried back, once, to the station lead that mailed it", async () => {
	const w = await hearReply("station-lead", false);
	expect(w.sent).toHaveLength(1);
	expect(w.sent[0]).toMatchObject({ id: "station-lead", tags: ["talk-back"] });
	expect(w.sent[0]!.body).toContain("Two tickets moved.");
	expect(w.asked).toContainEqual({ kind: LEADS_KIND, id: "lead" });
});

test("a project lead's reply is carried back to another project lead that mailed it", async () => {
	const w = await hearReply("other-project-lead", false);
	expect(w.sent).toHaveLength(1);
	expect(w.sent[0]).toMatchObject({ id: "other-project-lead", tags: ["talk-back"] });
});

test("mail from a session that is no lead, such as a Worker of another project, asks for no reply", async () => {
	const w = await hearReply("worker-of-p2", false);
	expect(w.sent).toEqual([]);
});

test("a project lead that mailed the station lead itself after the ask is not carried back as well", async () => {
	const w = await hearReply("station-lead", true);
	expect(w.sent).toEqual([]);
});
