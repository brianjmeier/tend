import { afterEach, describe, expect, test } from "bun:test";

import { TendViewProvider, type RegionStage, type TendViewRuntime } from "tend/kit";
import { act, cleanup, fireEvent, render } from "../../../../../packages/renderer/test-support/render";
import { standKit } from "../../../../../packages/kit/test-support/render-on-clock";

import SafetyView from "./tend.view";
import type { SafetyDraw } from "./view";

afterEach(() => { cleanup(); });

const check = (over: Partial<SafetyDraw["checks"][number]>): SafetyDraw["checks"][number] => ({
	id: "chk-1", at: "2026-10-09T12:00:00.000Z", sessionId: "worker-1", caller: { stationId: "workers", displayName: "amber-otter" },
	door: "claude-code", kind: "shell", tool: "Bash", subject: "git push origin main", verdict: "refused", reason: "Brian asked for a branch.", by: "checker", via: null, ...over,
});

const DRAW: SafetyDraw = {
	checks: [
		check({}),
		check({ id: "chk-2", subject: "curl https://x", verdict: "unavailable", reason: "Claude Code sign-in expired", via: { kind: "on-behalf", stationId: "workers" } }),
		check({ id: "chk-3", subject: "bun test", verdict: "allowed", reason: "Matched bun*" }),
	],
	rules: [
		{ kind: "shell", tier: "allow", patterns: ["git *", "bun*"] },
		{ kind: "edit", tier: "denyAbsolute", patterns: ["~/.config/tend/*"] },
		{ kind: "read", tier: "allow", patterns: [] },
	],
	rulesPath: "/Users/brian/.pi/agent/permissions.json",
	alert: null,
	back: null,
	decisions: { machine: "local", proposed: [], saved: [], unreadable: null },
	reviewers: {
		name: "safety",
		live: true,
		rungs: [
			{ label: "DeepSeek Flash on tend-prs", state: "spent", why: "Budget has been exceeded", until: "2026-11-14T00:00:00.000Z" },
			{ label: "DeepSeek Flash on tend-backup", state: "in use", why: null, until: null },
			{ label: "GPT-5.6 Luna on tend-prs", state: "standing by", why: null, until: null },
		],
	},
	health: { lastVerdictAt: "2026-10-09T12:04:00.000Z", answered: 12, unavailable: 3, route: "DeepSeek Flash on tend-prs" },
};

const runtime: TendViewRuntime = { station: { id: "safety", title: "Safety", updatedRevision: 0, draw: DRAW, view: null, sessions: [], frame: null } as unknown as TendViewRuntime["station"], titleId: "safety-title", now: Date.parse("2026-10-09T12:05:00.000Z") };
const stage: RegionStage = { key: null, open: () => {}, close: () => {}, openSession: () => {} };

const mount = (draw: SafetyDraw) => {
	const dispatched: { action: string; input: object }[] = [];
	const view = render(standKit(
		<TendViewProvider runtime={runtime}>
			<SafetyView draw={draw} sessions={[]} frame={null} dispatch={async (action, input) => { dispatched.push({ action, input }); return {}; }} stage={stage} />
		</TendViewProvider>,
		{ tipDelay: 0 },
	));
	return { view, dispatched };
};

const pressIn = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll("button")].find((button) => button.textContent?.trim() === label) as HTMLButtonElement;

describe("the Safety page", () => {
	test("a key the model provider refuses is named at the top of the page until Safety reviews again", () => {
		const alert = "Safety, the namer and PRs comment triage are blocked: the model provider answered 429 (budget exceeded) for key brian-prs-automation-key. Raise or reset the budget.";
		expect(mount({ ...DRAW, alert }).view.container.querySelector("[data-safety-page]")!.textContent).toStartWith(alert);
		cleanup();
		expect(mount(DRAW).view.container.textContent).not.toContain("are blocked");
	});

	test("the page says the key answers again after the outage, and only then", () => {
		const back = "Model key brian-prs-automation-key answers again (down 21:48Z–00:00Z, 132 min). Safety is reviewing again; PRs reviewers and fixers are resuming.";
		const alert = "Safety, the namer and PRs comment triage are blocked: the model provider answered 429 (budget exceeded) for key brian-prs-automation-key. Raise or reset the budget.";
		const down = mount({ ...DRAW, alert }).view.container;
		expect(down.querySelector("[data-safety-page]")!.textContent).toStartWith(alert);
		expect(down.querySelector("[data-safety-back]")).toBeNull();
		cleanup();
		const after = mount({ ...DRAW, back }).view.container;
		expect(after.querySelector("[data-safety-back]")!.textContent).toBe(back);
		expect(after.textContent).not.toContain("are blocked");
	});

	test("lists what was refused with who, the call and the reason; a checker that could not answer says so", () => {
		const { view } = mount(DRAW);
		const refused = view.container.querySelector('[data-plate="refused"]')!;
		const lines = [...refused.querySelectorAll<HTMLElement>("[data-check]")];
		expect(lines.map((line) => line.getAttribute("data-check"))).toEqual(["chk-1", "chk-2"]);
		expect(lines[0]!.textContent).toContain("amber-otter");
		expect(lines[0]!.querySelector("[data-call]")!.textContent).toBe("git push origin main");
		expect(lines[0]!.querySelector("[data-reason]")!.textContent).toBe("Brian asked for a branch.");
		expect(lines[0]!.textContent).not.toContain("run by");
		expect(lines[1]!.textContent).toContain("amber-otter · run by workers");
		expect(lines[1]!.textContent).toContain("Checker down");
		expect(view.container.textContent).toContain("The checker could not answer some calls");
	});

	test("a refused call offers Allow once and Always allow; a call the checker could not judge offers neither", async () => {
		const { view, dispatched } = mount(DRAW);
		const [refusedLine, downLine] = [...view.container.querySelector('[data-plate="refused"]')!.querySelectorAll<HTMLElement>("[data-check]")];
		expect(pressIn(downLine!, "Allow once")).toBeUndefined();
		await act(async () => { fireEvent.click(pressIn(refusedLine!, "Allow once")); });
		await act(async () => { fireEvent.click(pressIn(refusedLine!, "Always allow")); });
		expect(dispatched).toEqual([{ action: "allowOnce", input: { check: "chk-1" } }, { action: "alwaysAllow", input: { check: "chk-1" } }]);
	});

	test("a proposal shows its full text and expiry for Brian to edit, and his Save sends what the page shows", async () => {
		const proposal = { id: "dec-1", text: "Workers may push their own branches overnight.", expiresAt: "2026-11-04T12:00:00.000Z", scope: "everyone" as const, proposedBy: "sandy-bear", replaces: [] };
		const { view, dispatched } = mount({ ...DRAW, decisions: { machine: "local", proposed: [proposal], saved: [], unreadable: null } });
		const line = view.container.querySelector('[data-proposal="dec-1"]')!;
		const words = line.querySelector("textarea")!;
		const expiry = line.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
		expect(words.value).toBe(proposal.text);
		expect(new Date(expiry.value).toISOString()).toBe(proposal.expiresAt);
		await act(async () => { fireEvent.input(words, { target: { value: "Workers may push brian/ branches overnight." } }); });
		await act(async () => { fireEvent.click(pressIn(line, "Save")); });
		await act(async () => { fireEvent.click(pressIn(line, "Discard")); });
		expect(dispatched).toEqual([{ action: "saveDecision", input: { id: "dec-1", text: "Workers may push brian/ branches overnight.", expiresAt: proposal.expiresAt } }, { action: "discardDecision", input: { id: "dec-1" } }]);
	});

	test("a proposal names each decision Saving would end, by id and first line", () => {
		const proposal = { id: "dec-3", text: "Agents may open PRs for the projects Brian is building.", expiresAt: "2026-12-01T12:00:00.000Z", scope: "everyone" as const, proposedBy: "sandy-bear", replaces: [{ id: "dec-fc926151", firstLine: "May push brian/the-7564 and open a draft." }, { id: "dec-ba02e667", firstLine: "Agents may push their own branches." }] };
		const { view } = mount({ ...DRAW, decisions: { machine: "local", proposed: [proposal], saved: [], unreadable: null } });
		const line = view.container.querySelector('[data-proposal="dec-3"]')!;
		const replaced = [...line.querySelectorAll<HTMLElement>("[data-replaced]")].map((row) => row.textContent);
		expect(line.querySelector("[data-replaces]")!.textContent).toContain("Saving ends");
		expect(replaced).toEqual(["dec-fc926151 May push brian/the-7564 and open a draft.", "dec-ba02e667 Agents may push their own branches."]);
	});

	test("a saved decision shows its time left and a Revoke press, and the page says this machine holds it", async () => {
		const decision = { id: "dec-2", text: "One commit per PR.", expiresAt: "2026-11-04T12:00:00.000Z", scope: ["fixers"], timeLeft: "24 hours left" };
		const { view, dispatched } = mount({ ...DRAW, decisions: { machine: "dev-brian", proposed: [], saved: [decision], unreadable: null } });
		const plate = view.container.querySelector('[data-plate="decisions"]')!;
		expect(plate.textContent).toContain("Held on dev-brian only");
		const line = plate.querySelector('[data-decision="dec-2"]')!;
		expect(line.textContent).toContain("One commit per PR.");
		expect(line.querySelector("[data-time-left]")!.textContent).toBe("24 hours left");
		await act(async () => { fireEvent.click(pressIn(line, "Revoke")); });
		expect(dispatched).toEqual([{ action: "revokeDecision", input: { id: "dec-2" } }]);
	});

	test("a draw from the build before decisions still renders, and an unreadable store says so", () => {
		const { decisions: _, ...older } = DRAW;
		expect(mount(older as SafetyDraw).view.container.querySelector('[data-plate="rules"]')).not.toBeNull();
		cleanup();
		const unreadable = "The decisions in /x could not be read, so none is in force: bad JSON";
		expect(mount({ ...DRAW, decisions: { machine: "local", proposed: [], saved: [], unreadable } }).view.container.querySelector('[data-plate="decisions"]')!.textContent).toContain(unreadable);
	});

	test("a health line says when the last verdict came, how many checks were answered and came back unavailable, and the route", () => {
		const line = mount(DRAW).view.container.querySelector("[data-safety-health]")!;
		const at = new Date("2026-10-09T12:04:00.000Z").toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
		expect(line.textContent).toBe(`Last verdict at ${at}. In the last 10 minutes, 12 checks answered and 3 came back unavailable. Reviewers run on DeepSeek Flash on tend-prs.`);
		cleanup();
		const quiet = mount({ ...DRAW, health: { lastVerdictAt: null, answered: 0, unavailable: 0, route: null } }).view.container.querySelector("[data-safety-health]")!;
		expect(quiet.textContent).toBe("No verdict since the daemon started. In the last 10 minutes, 0 checks answered and 0 came back unavailable. No reviewer route answers now.");
		cleanup();
		const { health: _, ...older } = DRAW;
		expect(mount(older as SafetyDraw).view.container.querySelector("[data-safety-health]")).toBeNull();
	});

	test("shows the rules that hold patterns, from the shared file, and a pattern's × takes it out", async () => {
		const { view, dispatched } = mount(DRAW);
		const rules = view.container.querySelector('[data-plate="rules"]')!;
		expect([...rules.querySelectorAll("[data-rules]")].map((line) => line.getAttribute("data-rules"))).toEqual(["shell:allow", "edit:denyAbsolute"]);
		expect(rules.textContent).toContain("/Users/brian/.pi/agent/permissions.json");
		await act(async () => { fireEvent.click(view.getByRole("button", { name: "Remove bun*" })); });
		expect(dispatched).toEqual([{ action: "rule", input: { kind: "shell", tier: "allow", pattern: "bun*", change: "remove" } }]);
	});
});

describe("the Safety page's Reviewers plate", () => {
	const plateOf = (view: ReturnType<typeof mount>["view"]) => view.container.querySelector('[data-plate="reviewers"]')!;
	const rowsOf = (view: ReturnType<typeof mount>["view"]) => [...plateOf(view).querySelectorAll("[data-reviewer-rung]")];
	const stateOf = (row: Element) => row.querySelector("[data-rung-state]")?.textContent ?? null;

	test("lists one row per rung of the safety ladder, in order, each saying whether it is in use, spent with why and when it is tried again, or standing by", () => {
		const { view } = mount(DRAW);
		const rows = rowsOf(view);
		expect(rows.map((row) => row.textContent?.includes("DeepSeek Flash on tend-prs"))).toEqual([true, false, false]);
		const until = new Date("2026-11-14T00:00:00.000Z").toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
		expect(rows.map(stateOf)).toEqual([`Spent: Budget has been exceeded. Tried again ${until}.`, "In use now.", "Standing by."]);
	});

	test("a spent rung with no known time says only why", () => {
		const [spent, ...rest] = DRAW.reviewers!.rungs;
		const { view } = mount({ ...DRAW, reviewers: { ...DRAW.reviewers!, rungs: [{ ...spent!, why: "signed_out", until: null }, ...rest] } });
		expect(stateOf(rowsOf(view)[0]!)).toBe("Spent: signed_out.");
	});

	test("the plate is read-only and says where the ladder changes", () => {
		const { view } = mount(DRAW);
		expect(rowsOf(view).flatMap((row) => [...row.querySelectorAll("button, input, select")])).toEqual([]);
		expect([...plateOf(view).querySelectorAll("button")].map((button) => button.textContent?.trim())).not.toContain("Save");
		expect(plateOf(view).textContent).toContain("Change it in Settings › Agents.");
	});

	test("without the daemon's ladder read the rungs are listed with no state claimed", () => {
		const { view } = mount({ ...DRAW, reviewers: { name: null, live: false, rungs: DRAW.reviewers!.rungs.map((rung) => ({ ...rung, state: "standing by", why: null, until: null })) } });
		expect(rowsOf(view)).toHaveLength(3);
		expect(rowsOf(view).map(stateOf)).toEqual([null, null, null]);
	});

	test("no plate while no ladder serves Safety", () => {
		expect(mount({ ...DRAW, reviewers: null }).view.container.querySelector('[data-plate="reviewers"]')).toBeNull();
	});
});
