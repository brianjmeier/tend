import type { OgidocSnapshot, PlanLine } from "./snapshot";

export const DRAWN_BY = "ogidoc";
export const TURN_PAGE = "ogidoc-turn";
export const PLAN_PAGE = "ogidoc-plan";
export const THREADS_PAGE = "ogidoc-threads";
export const boxPage = (index: number): string => `ogidoc-box-${index}`;

export type Standing = { readonly kind: "running" } | { readonly kind: "stopped"; readonly reason: string };

export type Page = { readonly id: string; readonly title: string; readonly w: number; readonly html: string };

const escape = (text: string): string =>
	text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };

export const unescapeText = (text: string): string =>
	text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
		if (name.startsWith("#x") || name.startsWith("#X")) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
		if (name.startsWith("#")) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
		return ENTITIES[name.toLowerCase()] ?? whole;
	});

const STYLE = `<style>
body{margin:0;font:13px/1.5 ui-sans-serif,system-ui,sans-serif}
.p{padding:14px 16px}
h2{font-size:14px;margin:0 0 8px}
.l{display:flex;gap:8px;font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace}
.m{width:4.5em;flex:none;color:var(--tend-muted);font-size:11px}
.t{white-space:pre-wrap;flex:1;min-height:1.6em}
.prop{font-style:italic;color:var(--tend-accent)}
.c{margin:2px 0 6px 5.2em;font-size:12px;color:var(--tend-muted)}
.who{font-size:15px;font-weight:600}
.dim{color:var(--tend-muted)}
.note{margin-top:6px;color:var(--tend-warning-text)}
.err{margin-top:6px;color:var(--tend-red)}
.th{border-top:1px solid var(--tend-line);padding:6px 0}
</style>`;

const page = (body: string): string => `${STYLE}<div class="p">${body}</div>`;

const MARK: Readonly<Record<string, string>> = { built: "built", stale: "to build" };

const markOf = (line: PlanLine): string => {
	if (line.kind === "proposal") return "proposed";
	return MARK[line.status ?? ""] ?? "";
};

const lineRow = (id: string, line: PlanLine): string =>
	`<div class="l"><span class="m">${markOf(line)}</span><span class="t${line.kind === "proposal" ? " prop" : ""}" id="${id}">${escape(line.text)}</span></div>`;

export const lineId = (index: number): string => `line-${index}`;
export const boxLineId = (box: number, index: number): string => `box-${box}-${index}`;

const whoseTurn = (snapshot: OgidocSnapshot, standing: Standing): string => {
	if (standing.kind === "stopped") return "Ogidoc stopped";
	if (snapshot.finished) return "The plan is built and removed";
	if (snapshot.working) return `The Worker is taking turn ${snapshot.turn}`;
	if (snapshot.done) return `The plan is built · turn ${snapshot.turn}`;
	return `Your turn · turn ${snapshot.turn}`;
};

const turnPage = (snapshot: OgidocSnapshot, standing: Standing, notes: readonly string[]): string => {
	const rows = [`<div class="who">${escape(whoseTurn(snapshot, standing))}</div>`, `<div class="dim">${escape(snapshot.name)} · ${escape(snapshot.planPath)}</div>`];
	if (standing.kind === "stopped") rows.push(`<div class="err">${escape(standing.reason)} The Worker calls ogidocStart to bring it back.</div>`);
	if (snapshot.last !== null) {
		const commit = snapshot.last.commit === null ? "no commit" : `commit ${snapshot.last.commit.slice(0, 7)}`;
		rows.push(`<div>Last turn: ${escape(commit)}${snapshot.last.summary === "" ? "" : ` · ${escape(snapshot.last.summary)}`}</div>`);
		if (snapshot.last.error !== null) rows.push(`<div class="err">The last turn failed: ${escape(snapshot.last.error)}</div>`);
	}
	if (snapshot.working) for (const step of snapshot.activity.slice(-3)) rows.push(`<div class="dim">${escape(step)}</div>`);
	for (const note of notes) rows.push(`<div class="note">${escape(note)}</div>`);
	return page(rows.join(""));
};

const planPage = (snapshot: OgidocSnapshot): string => {
	const rows = [`<h2>${escape(snapshot.planPath)}</h2>`];
	snapshot.lines.forEach((line, index) => {
		rows.push(lineRow(lineId(index), line));
		for (const choice of snapshot.choices.filter((choice) => choice.line === index)) {
			const options = choice.options.map((option, at) => `${at === choice.current ? "▸ " : ""}${escape(option.join(" / ").trim())}`).join(" · ");
			rows.push(`<div class="c">Choice ${escape(choice.id)}: ${options}</div>`);
		}
	});
	return page(rows.join(""));
};

const boxHtml = (snapshot: OgidocSnapshot, index: number): string => {
	const box = snapshot.boxes[index]!;
	return page([`<h2>${escape(box.name)} <span class="dim">${escape(MARK[box.status] ?? box.status)}</span></h2>`, ...box.lines.map((line, at) => lineRow(boxLineId(index, at), line))].join(""));
};

const threadsPage = (snapshot: OgidocSnapshot): string => {
	const rows = ["<h2>Comments</h2>"];
	for (const thread of snapshot.threads) {
		const said = thread.messages.map((message) => `<div><b>${message.by === "a" ? "Worker" : "You"}:</b> ${escape(message.text)}</div>`).join("");
		rows.push(`<div class="th"><div class="dim">Line ${thread.line + 1}${thread.resolved ? " · resolved" : ""}</div>${said}</div>`);
	}
	return page(rows.join(""));
};

export const pagesOf = (snapshot: OgidocSnapshot, standing: Standing, notes: readonly string[]): readonly Page[] => [
	{ id: TURN_PAGE, title: "Turn", w: 360, html: turnPage(snapshot, standing, notes) },
	{ id: PLAN_PAGE, title: "the plan page", w: 640, html: planPage(snapshot) },
	...snapshot.boxes.map((box, index) => ({ id: boxPage(index), title: `the ${box.name} page`, w: 520, html: boxHtml(snapshot, index) })),
	...(snapshot.threads.length === 0 ? [] : [{ id: THREADS_PAGE, title: "the comments page", w: 400, html: threadsPage(snapshot) }]),
];

const LEAF = /<span class="t(?: prop)?" id="([a-z0-9-]+)">([^<]*)<\/span>/g;

export const leafTexts = (html: string): ReadonlyMap<string, string> =>
	new Map([...html.matchAll(LEAF)].map((match) => [match[1]!, unescapeText(match[2]!)]));
