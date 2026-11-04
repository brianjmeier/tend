import { describe, expect, test } from "bun:test";

import { decodeItems, encodeItems, NO_ITEMS, type Items } from "../item-shapes";
import { builtTicketsOf, filedAsOfTickets, NO_PROJECTS, onTickets, projectCellsOf, projectDeskOf, projectDeskTarget, projectOfDesk, projectFiled, projectIndexOf, projectIndexOfTickets, projectLeadOf, projectLeadRefsOf, projectLedBy, projectIn, projectOfSession, projectsNamed, refsOnTicket, ticketKeysAmong, ticketProjectRef, ticketRefOf, wearingProject, type ProjectIndex } from "./index";
import { BY_TICKET_REF, stampFailuresTraced, stampTickets, type Worn } from "./stamp";
import { leadRefOf } from "../lead-ref";
import type { SessionRef } from "tend";
import { conversationTestKit } from "tend/testing";
import { wearing } from "../same-ref";
import { renameSession } from "../session-identity";

const indexed: Items = {
	source: "Linear · ENG",
	publishedAt: 0,
	items: [],
	index: {
		prefixes: ["THE"],
		projects: [{ id: "p-namer", name: "Worker namer" }, { id: "p-inbox", name: "Inbox" }],
		tickets: [{ key: "THE-1", project: "p-namer" }, { key: "THE-2", project: "p-namer" }, { key: "THE-3", project: "p-inbox" }, { key: "THE-4", project: "p-inbox" }, { key: "THE-5", project: null }],
	},
};

const NAMER = { id: "p-namer", name: "Worker namer" };
const INBOX = { id: "p-inbox", name: "Inbox" };
const refFor = (index: ProjectIndex, ticket: string, backlog: string) => ticketProjectRef(projectIn(index, ticket), backlog);

describe("ticketKeysAmong", () => {
	test("matches only the index's prefixes", () => {
		expect(ticketKeysAmong(["THE"])("Bump UTF-8 handling", "Use GPT-5 for SHA-256 checks")).toBeNull();
		expect(ticketKeysAmong(["THE"])("the UTF-8 branch", "gpt-5", "sha-256")).toBeNull();
	});

	test("finds a Linear branch's key, upper-cased", () => {
		expect(ticketKeysAmong(["THE"])("brian/the-4932-namer-finds-the-ticket")).toBe("THE-4932");
		expect(ticketKeysAmong(["the"])("the-4932")).toBe("THE-4932");
	});

	test("takes the first text that names a ticket", () => {
		expect(ticketKeysAmong(["THE"])(null, "main", undefined, "THE-12 Namer finds the ticket", "THE-13")).toBe("THE-12");
	});

	test("no prefixes, no match", () => {
		expect(ticketKeysAmong([])("brian/the-4932-namer", "THE-4932")).toBeNull();
		expect(ticketKeysAmong([" "])("THE-4932")).toBeNull();
	});
});

describe("projectIndexOf", () => {
	test("the published index resolves keys to projects in its order, says when Linear names no project, and knows nothing of a ticket it does not list", () => {
		const index = projectIndexOf(indexed);
		expect(index.prefixes).toEqual(["THE"]);
		expect(index.projects.map((project) => project.name)).toEqual(["Worker namer", "Inbox"]);
		expect(index.projectOf("the-3")).toEqual({ kind: "project", project: { id: "p-inbox", name: "Inbox" } });
		expect(index.projectOf("THE-5")).toEqual({ kind: "none" });
		expect(index.projectOf("THE-99")).toEqual({ kind: "unknown" });
	});

	test("survives publishing", () => {
		const read = projectIndexOf(decodeItems(JSON.parse(JSON.stringify(encodeItems(indexed)))));
		expect(read.projectOf("THE-1")).toEqual({ kind: "project", project: NAMER });
		expect(read.projectOf("THE-5")).toEqual({ kind: "none" });
	});

	test("without an index the project items resolve what the filter lists", () => {
		const index = projectIndexOf({
			source: "Linear · ENG",
			publishedAt: 0,
			items: [
				{ kind: "ticket", id: "OPS-7", key: "OPS-7", title: "Rotate keys", isDone: false, url: "", repository: "" },
				{ kind: "project", id: "p-day", key: "", title: "Day", isDone: false, url: "", repository: "", tickets: [{ id: "THE-1", key: "THE-1", title: "Agree the scope", isDone: true }] },
			],
		});
		expect(index.prefixes).toEqual(["OPS", "THE"]);
		expect(index.projectOf("THE-1")).toEqual({ kind: "project", project: { id: "p-day", name: "Day" } });
		expect(index.projectOf("OPS-7")).toEqual({ kind: "unknown" });
	});

	test("nothing published is no projects", () => {
		const index = projectIndexOf(NO_ITEMS);
		expect(index.prefixes).toEqual([]);
		expect(index.ticketKeyOf("brian/the-1-scope")).toBeNull();
	});
});

describe("builtTicketsOf", () => {
	const built: Items = {
		source: "Linear · ENG",
		publishedAt: 0,
		items: [
			{ kind: "ticket", id: "the-5", key: "the-5", title: "Namer", isDone: false, url: "", repository: "monorepo", prs: [212, 215] },
			{ kind: "ticket", id: "THE-6", key: "THE-6", title: "Elsewhere", isDone: false, url: "", repository: "tend", prs: [300] },
			{ kind: "ticket", id: "THE-7", key: "THE-7", title: "Nowhere", isDone: false, url: "", repository: "", prs: [400] },
		],
	};

	test("names the ticket whose builder opened the PR in that repository, upper-cased", () => {
		const ticketOf = builtTicketsOf(built, "monorepo");
		expect(ticketOf(212)).toBe("THE-5");
		expect(ticketOf(215)).toBe("THE-5");
		expect(ticketOf(300)).toBeNull();
		expect(ticketOf(400)).toBeNull();
	});

	test("survives publishing; nothing published names nothing", () => {
		expect(builtTicketsOf(decodeItems(JSON.parse(JSON.stringify(encodeItems(built)))), "tend")(300)).toBe("THE-6");
		expect(builtTicketsOf(NO_ITEMS, "monorepo")(212)).toBeNull();
		expect(builtTicketsOf(built, "")(400)).toBeNull();
	});
});

describe("filedAsOfTickets", () => {
	test("names how Backlog filed a ticket, by its key in any case, through publishing; a ticket filed otherwise, or unknown, names none", () => {
		const filedAs = { kind: "followup" as const, fromPr: 3800, generation: 1 };
		const items: Items = { source: "Linear · THE", publishedAt: 0, items: [
			{ kind: "ticket", id: "THE-5", key: "THE-5", title: "Follow-up", isDone: false, url: "", repository: "monorepo", filedAs },
			{ kind: "ticket", id: "THE-6", key: "THE-6", title: "Plain", isDone: false, url: "", repository: "monorepo" },
		] };
		const filedOf = filedAsOfTickets(decodeItems(JSON.parse(JSON.stringify(encodeItems(items)))));
		expect(filedOf("the-5")).toEqual(filedAs);
		expect(filedOf("THE-6")).toBeNull();
		expect(filedOf("THE-7")).toBeNull();
	});
});

describe("ticketProjectRef", () => {
	test("a ticket the index knows names its project and opens the project's desk on Backlog", () => {
		expect(refFor(projectIndexOf(indexed), "the-3", "backlog-brian")).toEqual({ kind: "project", id: "p-inbox", target: { station: "backlog-brian", desk: "project:p-inbox" } });
	});

	test("a ticket in no project, or one the index does not know, has no project ref", () => {
		expect(refFor(projectIndexOf(indexed), "THE-5", "backlog")).toBeNull();
		expect(refFor(projectIndexOf(indexed), "THE-99", "backlog")).toBeNull();
		expect(refFor(NO_PROJECTS, "THE-1", "backlog")).toBeNull();
	});

	test("a session wearing the ref reads it back as it wears it", () => {
		const ref = refFor(projectIndexOf(indexed), "THE-1", "backlog")!;
		expect(projectOfSession([{ kind: "ticket", id: "THE-1" }, ref])).toEqual(ref);
		expect(projectOfSession([{ kind: "ticket", id: "THE-1" }])).toBeNull();
	});
});

describe("refsOnTicket", () => {
	test("a session started on a ticket wears the ticket's link opening its desk on Backlog, then the ticket's project", () => {
		expect(refsOnTicket({ id: "THE-1", url: "https://linear.app/the/issue/THE-1", project: NAMER }, "backlog")).toEqual([
			{ kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { station: "backlog", desk: "THE-1" } },
			{ kind: "project", id: "p-namer", target: { station: "backlog", desk: "project:p-namer" } },
		]);
	});

	test("a ticket with no link and no project wears its ref alone", () => {
		expect(refsOnTicket({ id: "THE-2", url: null, project: null }, "backlog")).toEqual([{ kind: "ticket", id: "THE-2", target: { station: "backlog", desk: "THE-2" } }]);
	});
});

describe("wearingProject", () => {
	const index = projectIndexOf(indexed);
	const inbox: { kind: string; id: string } = refFor(index, "THE-3", "backlog")!;
	const ticket = { kind: "ticket", id: "THE-3" };

	test("adds the project once, after what the session wears", () => {
		expect(wearingProject([ticket], inbox)).toEqual([ticket, inbox]);
		expect(wearingProject([ticket, inbox], inbox)).toEqual([ticket, inbox]);
		expect(wearingProject([ticket, { kind: "project", id: "p-inbox" }], inbox)).toEqual([ticket, { kind: "project", id: "p-inbox" }]);
	});

	test("no project, nothing added; a second project joins the first", () => {
		expect(wearingProject([ticket], null)).toEqual([ticket]);
		const namer = refFor(index, "THE-1", "backlog")!;
		expect(wearingProject([ticket, namer], inbox)).toEqual([ticket, namer, inbox]);
	});

	test("a station lead never wears a project", () => {
		const lead = [leadRefOf("fixers-lead")];
		expect(wearingProject(lead, inbox)).toEqual(lead);
		expect(wearingProject([...lead, ticket], inbox)).toEqual([...lead, ticket]);
	});

	test("a project's lead wears its own project from its spawn, and is never given another", () => {
		const lead = projectLeadRefsOf({ id: "p-namer" }, "backlog");
		expect(wearingProject(lead, inbox)).toEqual(lead);
		expect(wearingProject([...lead, ticket], inbox)).toEqual([...lead, ticket]);
	});
});

const identityOf = ({ identityRevision, displayName, refs }: { identityRevision: number; displayName: string; refs?: SessionRef[] }) => ({ identityRevision, displayName, subtitle: null, refs: refs ?? [] });

describe("stampTickets", () => {
	const index = projectIndexOf(indexed);
	type OnBoard = { id: string; identityRevision: number; displayName: string; refs?: SessionRef[] };
	const stamp = async (sessions: OnBoard[], ticketOf: (session: OnBoard) => string | null = () => null, parentOf: (session: OnBoard) => string | null = () => null) => {
		const renamed: { id: string; identity: unknown }[] = [];
		const worn: Worn<OnBoard> = { ticketOf, parentOf };
		await stampTickets({ identity: async (id) => identityOf(sessions.find((session) => session.id === id)!), rename: async (id, identity) => { renamed.push({ id, identity }); } }, sessions, index, "backlog", worn);
		return renamed;
	};
	const NAMER = { kind: "project", id: "p-namer", target: { station: "backlog", desk: "project:p-namer" } };
	const AT_BACKLOG = (id: string) => ({ station: "backlog", desk: id });

	test("the ticket ref a session on a ticket wears points at Backlog's desk for it, the shape Backlog's builders wear", () => {
		expect(ticketRefOf("THE-1", "backlog")).toEqual({ kind: "ticket", id: "THE-1", target: AT_BACKLOG("THE-1") });
	});

	test("a session whose ticket a project holds wears the project, and its ticket ref points at Backlog, keeping every ref, its url and its name", async () => {
		const ticket = { kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1" };
		const pr = { kind: "pr", id: "#12" };
		expect(await stamp([{ id: "s1", identityRevision: 2, displayName: "Fix the namer", refs: [ticket, pr] }])).toEqual([{ id: "s1", identity: { displayName: "Fix the namer", subtitle: null, refs: [{ ...ticket, target: AT_BACKLOG("THE-1") }, pr, NAMER], expectedIdentityRevision: 2 } }]);
	});

	test("a ticket the station knows besides the refs is worn as a ref pointing at Backlog, with its project", async () => {
		expect(await stamp([{ id: "s1", identityRevision: 0, displayName: "On a branch" }], () => "THE-1")).toEqual([{ id: "s1", identity: { displayName: "On a branch", subtitle: null, refs: [ticketRefOf("THE-1", "backlog"), NAMER], expectedIdentityRevision: 0 } }]);
		expect(await stamp([{ id: "s2", identityRevision: 0, displayName: "Off the index" }], () => "THE-99")).toEqual([{ id: "s2", identity: { displayName: "Off the index", subtitle: null, refs: [ticketRefOf("THE-99", "backlog")], expectedIdentityRevision: 0 } }]);
	});

	test("a ticket ref already pointing somewhere keeps its target, and the ref worn wins over what the station knows", async () => {
		const elsewhere = { kind: "ticket", id: "THE-3", target: { station: "fixers", desk: "THE-3" } };
		const inbox = { kind: "project", id: "p-inbox", target: { station: "backlog", desk: "project:p-inbox" } };
		expect(await stamp([{ id: "s1", identityRevision: 0, displayName: "Elsewhere", refs: [elsewhere] }], () => "THE-1")).toEqual([{ id: "s1", identity: { displayName: "Elsewhere", subtitle: null, refs: [elsewhere, inbox], expectedIdentityRevision: 0 } }]);
	});

	test("no ticket, a ticket and project already worn as they should be, or a lead: nothing is renamed", async () => {
		expect(await stamp([
			{ id: "bare", identityRevision: 0, displayName: "Fix THE-1 by hand" },
			{ id: "pr", identityRevision: 0, displayName: "PR", refs: [{ kind: "pr", id: "#12" }] },
			{ id: "worn", identityRevision: 0, displayName: "Worn", refs: [ticketRefOf("THE-3", "backlog"), { kind: "project", id: "p-inbox" }] },
			{ id: "lead", identityRevision: 0, displayName: "Lead", refs: [leadRefOf("desk-lead"), { kind: "ticket", id: "THE-1" }] },
			{ id: "project-lead", identityRevision: 0, displayName: "Lead · Inbox", refs: [...projectLeadRefsOf({ id: "p-inbox" }, "backlog"), { kind: "ticket", id: "THE-1" }] },
			{ id: "bare-project-lead", identityRevision: 0, displayName: "Lead · Inbox", refs: [...projectLeadRefsOf({ id: "p-inbox" }, "backlog")] },
		])).toEqual([]);
	});

	test("a session whose ticket moved to another project in Linear follows it: it wears the ticket's project now, not the one it wore, every other ref kept", async () => {
		const inbox = { kind: "project", id: "p-inbox", target: { station: "backlog", desk: "project:p-inbox" } };
		const pr = { kind: "pr", id: "#12" };
		expect(await stamp([{ id: "moved", identityRevision: 3, displayName: "Moved", refs: [ticketRefOf("THE-1", "backlog"), inbox, pr] }])).toEqual([{ id: "moved", identity: { displayName: "Moved", subtitle: null, refs: [ticketRefOf("THE-1", "backlog"), pr, NAMER], expectedIdentityRevision: 3 } }]);
	});

	test("a ticket the index does not know leaves the project a session wears", async () => {
		const inbox = { kind: "project", id: "p-inbox", target: { station: "backlog", desk: "project:p-inbox" } };
		expect(await stamp([{ id: "unknown", identityRevision: 0, displayName: "Unknown", refs: [ticketRefOf("THE-99", "backlog"), inbox] }])).toEqual([]);
		const filtered = projectIndexOf({ source: "Linear · ENG", publishedAt: 0, items: [{ kind: "ticket", id: "THE-5", key: "THE-5", title: "Out of the filter", isDone: false, url: "", repository: "" }] });
		const renamed: string[] = [];
		const onBoard = [{ id: "filtered", identityRevision: 0, displayName: "Filtered", refs: [ticketRefOf("THE-5", "backlog"), inbox] }];
		await stampTickets({ identity: async () => identityOf(onBoard[0]!), rename: async (id) => { renamed.push(id); } }, onBoard, filtered, "backlog", BY_TICKET_REF);
		expect(renamed).toEqual([]);
	});

	test("a ticket Linear moved out of every project drops the project a session wears, every other ref kept", async () => {
		const inbox = { kind: "project", id: "p-inbox", target: { station: "backlog", desk: "project:p-inbox" } };
		const pr = { kind: "pr", id: "#12" };
		expect(await stamp([{ id: "left", identityRevision: 4, displayName: "Left", refs: [ticketRefOf("THE-5", "backlog"), inbox, pr] }])).toEqual([{ id: "left", identity: { displayName: "Left", subtitle: null, refs: [ticketRefOf("THE-5", "backlog"), pr], expectedIdentityRevision: 4 } }]);
	});

	describe("a sub-Worker on no ticket", () => {
		const inbox = { kind: "project", id: "p-inbox", target: { station: "backlog", desk: "project:p-inbox" } };
		const parentOf = (session: { id: string }) => ({ child: "parent", grandchild: "child", orphan: "gone", "lead-child": "lead" } as Record<string, string>)[session.id] ?? null;
		const parent = (refs: SessionRef[]) => ({ id: "parent", identityRevision: 1, displayName: "Parent", refs });
		const child = { id: "child", identityRevision: 2, displayName: "Child", refs: [{ kind: "pr", id: "#7" }, inbox] };

		test("follows its parent's project when the parent's ticket moves, and so does its own sub-Worker", async () => {
			const grandchild = { id: "grandchild", identityRevision: 0, displayName: "Grandchild", refs: [inbox] };
			const renamed = await stamp([parent([ticketRefOf("THE-1", "backlog"), inbox]), child, grandchild], () => null, parentOf);
			expect(renamed.map(({ id, identity }) => [id, (identity as { refs: SessionRef[] }).refs])).toEqual([
				["parent", [ticketRefOf("THE-1", "backlog"), NAMER]],
				["child", [{ kind: "pr", id: "#7" }, NAMER]],
				["grandchild", [NAMER]],
			]);
		});

		test("drops its project when its parent's ticket leaves every project", async () => {
			const renamed = await stamp([parent([ticketRefOf("THE-5", "backlog"), inbox]), child], () => null, parentOf);
			expect(renamed.map(({ id, identity }) => [id, (identity as { refs: SessionRef[] }).refs])).toEqual([
				["parent", [ticketRefOf("THE-5", "backlog")]],
				["child", [{ kind: "pr", id: "#7" }]],
			]);
		});

		test("keeps its project while its parent's stands, or when its parent is off the board or a lead", async () => {
			const lead = { id: "lead", identityRevision: 0, displayName: "Lead", refs: [leadRefOf("workers-lead")] };
			expect(await stamp([parent([ticketRefOf("THE-3", "backlog"), inbox]), child, { ...child, id: "orphan" }, lead, { ...child, id: "lead-child" }], () => null, parentOf)).toEqual([]);
		});

		test("on its own ticket, follows that ticket and not its parent", async () => {
			const own = { id: "child", identityRevision: 2, displayName: "Child", refs: [ticketRefOf("THE-3", "backlog"), inbox] };
			expect(await stamp([parent([ticketRefOf("THE-1", "backlog"), NAMER]), own], () => null, parentOf)).toEqual([]);
		});
	});

	test("a project's lead keeps its project when its ticket has none", async () => {
		expect(await stamp([{ id: "lead", identityRevision: 0, displayName: "Lead · Inbox", refs: [...projectLeadRefsOf({ id: "p-inbox" }, "backlog"), ticketRefOf("THE-5", "backlog")] }])).toEqual([]);
	});

	test("a project's lead on a ticket of another project is never moved", async () => {
		expect(await stamp([{ id: "lead", identityRevision: 0, displayName: "Lead · Inbox", refs: [...projectLeadRefsOf({ id: "p-inbox" }, "backlog"), ticketRefOf("THE-1", "backlog")] }])).toEqual([]);
	});

	test("the stamp is a function of the identity it lands on: a rename racing it keeps its refs, and the moved project is swapped all the same", async () => {
		const { kit, sessions, refused } = racing();
		const inbox = { kind: "project", id: "p-inbox", target: { station: "backlog", desk: "project:p-inbox" } };
		const pr = { kind: "pr", id: "#12", target: { station: "fixers", desk: "12" } };
		const { id } = await kit.sessions.spawn({ displayName: "Builder", refs: [ticketRefOf("THE-1", "backlog"), inbox], conversation: { keepAlive: false, prompt: "go" } });
		await Promise.all([renameSession(sessions, id, wearing(pr)), stampTickets(sessions, kit.props(), index, "backlog", BY_TICKET_REF)]);
		expect(refused).toEqual([id]);
		expect(new Set(kit.props()[0]!.refs)).toEqual(new Set([ticketRefOf("THE-1", "backlog"), pr, NAMER]));
	});

	test("a rename the daemon refuses leaves the others stamped", async () => {
		const renamed: string[] = [];
		const onBoard = [{ id: "gone", identityRevision: 0, displayName: "Gone", refs: [{ kind: "ticket", id: "THE-1" }] }, { id: "here", identityRevision: 0, displayName: "Here", refs: [{ kind: "ticket", id: "THE-3" }] }];
		const sessions = { identity: async (id: string) => identityOf(onBoard.find((session) => session.id === id)!), rename: async (id: string) => { if (id === "gone") throw new Error("left the board"); renamed.push(id); } };
		expect(await stampTickets(sessions, onBoard, index, "backlog", BY_TICKET_REF)).toEqual([{ session: "gone", why: "left the board" }]);
		expect(renamed).toEqual(["here"]);
	});

	test("a refused stamp leaves one line in the station's log while it fails the same way, and another when the reason changes or it fails again after landing", () => {
		const lines: string[] = [];
		const traced = stampFailuresTraced((line) => lines.push(line));
		traced([{ session: "s1", why: "left the board" }, { session: "s2", why: "revision moved" }]);
		traced([{ session: "s1", why: "left the board" }, { session: "s2", why: "revision moved" }]);
		expect(lines).toEqual([
			"s1 could not wear its ticket's project, and is tried again each pass: left the board",
			"s2 could not wear its ticket's project, and is tried again each pass: revision moved",
		]);
		traced([{ session: "s1", why: "the daemon is restarting" }]);
		traced([]);
		traced([{ session: "s2", why: "revision moved" }]);
		expect(lines.slice(2)).toEqual([
			"s1 could not wear its ticket's project, and is tried again each pass: the daemon is restarting",
			"s2 could not wear its ticket's project, and is tried again each pass: revision moved",
		]);
	});

	const racing = () => {
		const kit = conversationTestKit();
		const refused: string[] = [];
		const sessions = {
			identity: kit.sessions.identity,
			rename: (id: string, rename: Parameters<typeof kit.sessions.rename>[1]) =>
				kit.sessions.rename(id, rename).catch((error: unknown) => {
					refused.push(id);
					throw error;
				}),
		};
		return { kit, sessions, refused };
	};

	test("a stamp racing a PR being worn keeps both the PR ref and the project ref, whichever lands first", async () => {
		for (const order of ["stamp first", "PR first"] as const) {
			const { kit, sessions, refused } = racing();
			const ticket = { kind: "ticket", id: "THE-1" };
			const pr = { kind: "pr", id: "#12", target: { station: "fixers", desk: "12" } };
			const { id } = await kit.sessions.spawn({ displayName: "Builder", refs: [ticket], conversation: { keepAlive: false, prompt: "go" } });
			const stamp = () => stampTickets(sessions, kit.props(), index, "backlog", BY_TICKET_REF);
			const wearPr = () => renameSession(sessions, id, wearing(pr));
			await Promise.all(order === "stamp first" ? [stamp(), wearPr()] : [wearPr(), stamp()]);
			expect(refused).toEqual([id]);
			expect(kit.props()[0]).toMatchObject({ identityRevision: 2 });
			expect(new Set(kit.props()[0]!.refs)).toEqual(new Set([{ ...ticket, target: AT_BACKLOG("THE-1") }, pr, NAMER]));
		}
	});
});

describe("projectFiled", () => {
	const index = projectIndexOf(indexed);

	test("a row with only a ticket files by the index", () => {
		expect(projectFiled(index, { refs: [], ticket: "THE-1" })).toEqual(NAMER);
		expect(projectFiled(index, { refs: [{ kind: "ticket", id: "THE-3" }], ticket: "THE-3" })).toEqual(INBOX);
		expect(projectFiled(index, { refs: [], ticket: "THE-99" })).toBeNull();
		expect(projectFiled(index, { refs: [], ticket: "THE-5" })).toBeNull();
		expect(projectFiled(index, { refs: [], ticket: null })).toBeNull();
	});

	test("a session's project ref wins over its ticket, and files a row that has no ticket", () => {
		expect(projectFiled(index, { refs: [{ kind: "project", id: "p-inbox" }], ticket: "THE-1" })).toEqual(INBOX);
		expect(projectFiled(index, { refs: [{ kind: "project", id: "p-namer" }], ticket: null })).toEqual(NAMER);
	});

	test("a ref the index cannot name falls back to the ticket", () => {
		expect(projectFiled(index, { refs: [{ kind: "project", id: "p-gone" }], ticket: "THE-3" })).toEqual(INBOX);
		expect(projectFiled(NO_PROJECTS, { refs: [{ kind: "project", id: "p-inbox" }], ticket: "THE-3" })).toBeNull();
	});

	test("of two project refs, the first the index can name files the row", () => {
		expect(projectFiled(index, { refs: [{ kind: "project", id: "p-gone" }, { kind: "project", id: "p-inbox" }], ticket: "THE-1" })).toEqual(INBOX);
		expect(projectFiled(index, { refs: [{ kind: "project", id: "p-namer" }, { kind: "project", id: "p-inbox" }], ticket: null })).toEqual(NAMER);
	});

	test("a source that names each ticket's project files by it, and names a project it lists or a ticket carries", () => {
		const shipped = { id: "p-shipped", name: "Shipped" };
		const source = projectIndexOfTickets([INBOX], [["THE-7", shipped]]);
		expect(projectFiled(source, { refs: [], ticket: "the-7" })).toEqual(shipped);
		expect(projectFiled(source, { refs: [{ kind: "project", id: "p-inbox" }], ticket: "THE-7" })).toEqual(INBOX);
		expect(projectFiled(source, { refs: [{ kind: "project", id: "p-shipped" }], ticket: null })).toEqual(shipped);
	});
});

describe("projectsNamed", () => {
	test("the ordered projects some row files under, in their order", () => {
		expect(projectsNamed([NAMER, INBOX, { id: "p-quiet", name: "Quiet" }], [INBOX, null, NAMER, INBOX].map((project) => ({ project })))).toEqual([NAMER, INBOX]);
	});
});

describe("projectCellsOf", () => {
	test("one cell per project in order, an unlisted project after them, the project-less last; headed only at two rows", () => {
		const shipped = { id: "p-shipped", name: "Shipped" };
		const rows = [["a", null], ["b", INBOX], ["c", shipped], ["d", NAMER], ["e", INBOX]] as const;
		const cells = projectCellsOf(rows, ([, project]) => project, [NAMER, INBOX]);
		expect(cells.map((cell) => [cell.project?.name ?? null, cell.headed, cell.rows.map(([id]) => id)])).toEqual([
			["Worker namer", false, ["d"]],
			["Inbox", true, ["b", "e"]],
			["Shipped", false, ["c"]],
			[null, false, ["a"]],
		]);
	});
});

describe("projectOfDesk", () => {
	test("reads back the project a project desk names, and nothing from a ticket or filter desk", () => {
		expect(projectOfDesk(projectDeskOf(NAMER))).toBe("p-namer");
		expect(projectOfDesk("THE-1")).toBeNull();
		expect(projectOfDesk("filters?project=Inbox")).toBeNull();
		expect(projectOfDesk("project:")).toBeNull();
	});
});

describe("projectDeskTarget", () => {
	test("names Backlog's desk for the project on the Backlog station given, the desk a project ref opens", () => {
		expect(projectDeskTarget(NAMER, "backlog-2")).toEqual({ station: "backlog-2", desk: "project:p-namer" });
		expect(refFor(projectIndexOfTickets([NAMER], [["THE-1", NAMER]]), "THE-1", "backlog-2")?.target).toEqual(projectDeskTarget(NAMER, "backlog-2"));
	});
});

describe("the project lead's ref", () => {
	test("is the project ref every member wears plus the role that marks it the lead and the shared leads ref, the first two opening the project's desk on the Backlog station given", () => {
		const refs = projectLeadRefsOf({ id: "p-inbox" }, "backlog-2");
		expect(refs).toEqual([
			{ kind: "project", id: "p-inbox", target: { station: "backlog-2", desk: "project:p-inbox" } },
			{ kind: "project-lead", id: "p-inbox", target: { station: "backlog-2", desk: "project:p-inbox" } },
			{ kind: "leads", id: "lead" },
		]);
		expect(projectOfSession(refs)).toEqual(refs[0]!);
		expect(projectLedBy(refs)).toBe("p-inbox");
		expect(projectLedBy([refs[0]!])).toBeNull();
	});

	test("finds the one session leading a project among a station's sessions, and only that project's", () => {
		const sessions = [
			{ id: "member", refs: [{ kind: "project", id: "p-inbox" }] },
			{ id: "lead-namer", refs: projectLeadRefsOf({ id: "p-namer" }, "backlog") },
			{ id: "lead-inbox", refs: projectLeadRefsOf({ id: "p-inbox" }, "backlog") },
			{ id: "bare" },
		];
		expect(projectLeadOf(sessions, "p-inbox")?.id).toBe("lead-inbox");
		expect(projectLeadOf(sessions, "p-gone")).toBeNull();
		expect(sessions.map((session) => projectLedBy(session.refs ?? []))).toEqual([null, "p-namer", "p-inbox", null]);
	});
});

describe("onTickets", () => {
	test("files each session under the listed ticket its ticket ref names, in the tickets' order; one on no listed ticket stands elsewhere", () => {
		const on = (id: string, ticket: string | null) => ({ id, refs: ticket === null ? [{ kind: "project", id: "p-namer" }] : [{ kind: "ticket", id: ticket }, { kind: "project", id: "p-namer" }] });
		const filed = onTickets([on("w1", "THE-2"), on("p1", "the-1"), on("w2", "THE-2"), on("w3", "THE-9"), on("lead", null)], ["THE-1", "THE-2", "THE-3"]);
		expect([...filed.byTicket].map(([key, sessions]) => [key, sessions.map((session) => session.id)])).toEqual([["THE-1", ["p1"]], ["THE-2", ["w1", "w2"]], ["THE-3", []]]);
		expect(filed.elsewhere.map((session) => session.id)).toEqual(["w3", "lead"]);
	});
});
