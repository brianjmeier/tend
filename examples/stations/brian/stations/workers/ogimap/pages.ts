import type { BoardOp } from "tend";

export const DRAWN_BY = "ogimap";
export const TASK_PAGE = "ogimap-task";

export type OgimapNode = {
	readonly id: string;
	readonly name: string;
	readonly parent?: string | null;
	readonly kind: string;
	readonly pseudo: readonly string[];
	readonly was?: readonly string[];
	readonly status?: "built" | "stale" | "proposal";
	readonly ways?: readonly { readonly pseudo: readonly string[] }[];
};

/** What Workers reads from Ogimap's `GET /api/state`. */
export type OgimapState = {
	readonly map: { readonly title: string; readonly nodes: readonly OgimapNode[] } | null;
	readonly busy: string | null;
	readonly last: { readonly summary: string; readonly error?: string } | null;
	readonly task: { readonly phase: string; readonly title?: string; readonly prompt: string; readonly brief?: string } | null;
};

export type Page = { readonly id: string; readonly w: number; readonly html: string };

const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Tend's page theme variables only, so a page reads in light and dark alike.
const STYLE = `<style>
body{margin:0;font:13px/1.5 ui-sans-serif,system-ui,sans-serif;color:var(--tend-ink)}
.p{padding:14px 16px}
h2{font-size:15px;margin:0 0 4px}
.k{font:10.5px ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase;color:var(--tend-muted)}
.s{color:var(--tend-muted);margin:4px 0 10px}
.n{border-top:1px solid var(--tend-line);padding:8px 0 4px}
.nn{font:600 12.5px ui-monospace,monospace;display:flex;gap:8px;align-items:baseline}
.l{font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap}
.add{color:var(--tend-green)}
.del{color:var(--tend-muted);text-decoration:line-through}
.built{color:var(--tend-green)}
.plan{color:var(--tend-accent)}
.err{color:var(--tend-red)}
pre{font:12px/1.55 ui-monospace,monospace;white-space:pre-wrap;margin:6px 0}
</style>`;

const page = (body: string): string => `${STYLE}<div class="p">${body}</div>`;

const MARK: Readonly<Record<string, string>> = { built: "built", stale: "to build", proposal: "proposed" };

/** A node's pseudocode with the task's plan on it: the lines it gains, the lines it loses. */
const linesOf = (node: OgimapNode): string => {
	const was = node.was ?? (node.status === "proposal" ? [] : node.pseudo);
	const added = new Set(node.pseudo.filter((line) => !was.includes(line)));
	const gone = was.filter((line) => !node.pseudo.includes(line));
	return [
		...node.pseudo.map((line) => `<div class="l${added.has(line) ? " add" : ""}">${added.has(line) ? "+ " : ""}${escape(line)}</div>`),
		...gone.map((line) => `<div class="l del">${escape(line)}</div>`),
	].join("");
};

const nodeBlock = (node: OgimapNode): string => {
	const status = node.status ?? "built";
	const ways = node.ways?.length ? ` · ${node.ways.length + 1} ways` : "";
	return `<div class="n"><div class="nn"><span>${escape(node.name)}</span><span class="k ${status === "built" ? "built" : "plan"}">${MARK[status] ?? status}${ways}</span></div>${linesOf(node)}</div>`;
};

const standingOf = (state: OgimapState, stopped: string | null): string => {
	if (stopped !== null) return `<span class="err">Ogimap stopped: ${escape(stopped)}</span>`;
	if (state.last?.error) return `<span class="err">${escape(state.last.error)}</span>`;
	if (state.busy === "framing") return "The Worker is drawing the map for this task…";
	if (state.busy === "turn") return "The Worker has the pen: building on the map…";
	if (state.task?.phase === "done") return "Done: everything on its map is built.";
	if (state.task?.phase === "map") return "The person's pen: edit the map in Ogimap, or pass it to build the plan.";
	return state.busy === null ? "Waiting." : `Ogimap is ${escape(state.busy)}…`;
};

/** The pages for one task: what it is and where it stands, then one page per top-level
 *  abstraction on its map, with the plan on it. Editing happens in Ogimap, at the URL. */
export const pagesOf = (state: OgimapState, url: string, stopped: string | null): Page[] => {
	const task = state.task;
	const head = page(
		`<div class="k">Ogimap task</div><h2>${escape(task?.title ?? "task")}</h2>` +
			`<div class="s">${standingOf(state, stopped)}</div>` +
			`<div class="k">Prompt</div><pre>${escape(task?.prompt ?? "")}</pre>` +
			(task?.brief ? `<div class="k">Brief</div><pre>${escape(task.brief)}</pre>` : "") +
			(state.last?.summary ? `<div class="k">Last turn</div><pre>${escape(state.last.summary)}</pre>` : "") +
			`<div class="k">Edit the map in Ogimap</div><pre>${escape(url)}</pre>`,
	);
	const pages: Page[] = [{ id: TASK_PAGE, w: 380, html: head }];
	const nodes = state.map?.nodes ?? [];
	for (const top of nodes.filter((node) => !node.parent)) {
		const kids = nodes.filter((node) => node.parent === top.id);
		pages.push({ id: `ogimap-node-${top.id}`, w: 320, html: page(`<div class="k">${escape(top.kind)}</div><h2>${escape(top.name)}</h2>${linesOf(top)}${kids.map(nodeBlock).join("")}`) });
	}
	return pages;
};

const GAP = 32;
const heightOf = (html: string): number => 90 + 21 * (html.match(/class="(?:l|nn|s|k)/g)?.length ?? 2);

/** The ops that make the board show these pages: new ones left to right, changed ones
 *  redrawn, ones the map no longer has removed. */
export const boardOpsOf = (pages: readonly Page[], drawn: Readonly<Record<string, string>>): { readonly ops: BoardOp[]; readonly drawn: Record<string, string> } => {
	const ops: BoardOp[] = [];
	let x = 0;
	for (const each of pages) {
		if (drawn[each.id] === undefined) ops.push({ op: "add", shape: { id: each.id, kind: "html", x, y: 0, w: each.w, h: heightOf(each.html), html: each.html, drawnBy: DRAWN_BY } });
		else if (drawn[each.id] !== each.html) ops.push({ op: "set", id: each.id, fields: { html: each.html, h: heightOf(each.html) } });
		x += each.w + GAP;
	}
	const wanted = new Set(pages.map((each) => each.id));
	for (const id of Object.keys(drawn)) if (!wanted.has(id)) ops.push({ op: "remove", id });
	return { ops, drawn: Object.fromEntries(pages.map((each) => [each.id, each.html])) };
};
