/**
 * Worker folders, drawn in Tend's own canvas language.
 *
 * Every piece here is imported from `docs/redesign/design` — the same
 * `sidebar`, `pane`, `worker_row`, `press` and palette the Stage 2 handoff
 * canvas is drawn with — so these artboards stand beside S2Contexts as the
 * same screen, with folders the only difference.
 */
import { writeFileSync } from "node:fs";
import { chip, dot, FOOT, head, icon, ibtn, kbd, press, type Palette, MONO, HAND, S2_DARK, S2_LIGHT } from "../../../docs/redesign/design/lib";
import { contexts, pane, sidebar, worker_row, H, SIDEBAR } from "../../../docs/redesign/design/gen_s2";
import { phone_bar, phone_frame } from "../../../docs/redesign/design/gen_mobile";

/* ——— the page's own pieces ——— */

/** A plate, as the Workers page already draws one (gen_s2 `contexts`), plus
 *  the two things a folder adds: the verbs under the pointer, and the states
 *  a drop puts it in. */
const plate = (
  t: Palette,
  label: string,
  n: string | number,
  { hover = false, dropping = false, verbs = false, hand = null as string | null, editing = false } = {},
) => {
  let bg = dropping ? "rgb(91 99 201 / 10%)" : hover ? t["hover"] : "transparent";
  let name = editing
    ? `<span style="display:inline-flex; align-items:center; height:20px; padding:0 4px; border-radius:4px; border:1px solid ${t["accent"]}; background:${t["surface"]}; font-size:12px; font-weight:500; color:${t["ink"]};">Deadline notifications<span style="display:inline-block; width:1px; height:13px; margin-left:1px; background:${t["ink"]};"></span></span>`
    : label;
  let by = hand === null ? "" : `<span style="font-family:${HAND}; font-size:15px; color:${t["faint"]};">${hand}</span>`;
  let tail = verbs
    ? `<span style="flex:1;"></span><span style="display:flex; gap:1px;">${ibtn(t, "plus", 13, "New folder", undefined, "width:24px; height:24px;")}${ibtn(t, "dots", 13, "Folder menu", undefined, "width:24px; height:24px;")}</span>`
    : "";
  return `<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; border-radius:6px; background:${bg}; font-size:12px; font-weight:500; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span>${name}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${n}</span>${by}${tail}</div>`;
};

/** The page header — the one `contexts` draws, with the grouping press
 *  reading its mode and a sort press beside it. */
const head_row = (t: Palette, group: string, sort: string, menu = false) =>
  `<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid ${t["line"]};"><div><div style="font-size:14.5px; font-weight:600; color:${t["ink"]};">Workers</div><div style="font-size:11.5px; color:${t["muted"]};">dev-brian · 6 sessions · 2 inside · 5 live</div></div><span style="flex:1;"></span>${press(t, group, "ghost", "chevron_d", "sm")}${press(t, sort, "ghost", "chevron_d", "sm")}${press(t, "New worker", "primary", "plus", "sm")}${ibtn(t, "dots", 15, "Context menu", menu)}</div>`;

/** A row with the grip in its leading gutter — the 12px the drag needs,
 *  empty until the pointer or the keyboard is on the row. */
const gripped = (row: string, t: Palette, shown: boolean) => {
  let d = `<span style="width:2px; height:2px; border-radius:50%; background:${t["faint"]};"></span>`;
  let col = `<span style="display:flex; flex-direction:column; gap:2px;">${d}${d}${d}</span>`;
  let grip = `<span style="position:absolute; left:2px; top:13px; display:flex; gap:2px; opacity:${shown ? 1 : 0}; cursor:grab;">${col}${col}</span>`;
  return row.replace(`padding:0 8px 0 12px`, `padding:0 8px 0 20px`).replace(">", ">" + grip);
};

/* ——— the rows of the fixture, filed ——— */

const ROWS = {
  extract: (t: Palette, hover = false) =>
    worker_row(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"],
      "3 of 5 action items were Fireflies' own", hover,
      [["rank worker", "live", "working", "14m", ["monorepo", "main"], "ranking by project now"] as const,
       ["deadline worker", "needs", "needs you", "41m", ["monorepo", "main"], "two scopes — which one?"] as const]),
  assess: (t: Palette, hover = false) =>
    worker_row(t, "Assess Deadline Notifications Ticket Scope", "needs", "needs you", "41m", ["monorepo", "main"],
      "two ways to scope THE-4335 — which one?", hover),
  demo: (t: Palette, hover = false) =>
    worker_row(t, "Demo Deep-Link Comment Selection Improvement", "live", "working", "5h", ["monorepo", "brian/the-4725"],
      "running the e2e suite again", hover),
  simplify: (t: Palette, hover = false) =>
    worker_row(t, "Simplify Deep-Linked Comment Selection", "live", "settled", "3h", ["monorepo", "main"],
      "pushed the simplification, 12 files", hover),
  previews: (t: Palette, hover = false) =>
    worker_row(t, "Previews V2 Prototyping Reuse Grooming", "live", "working", "14m", ["monorepo", "main"],
      "reading the previews router", hover),
  invest: (t: Palette) =>
    worker_row(t, "Investigate Missing Tend Workers", "rest", "resting", "3d", ["monorepo", "main"]),
};

/** The page's body under a grouping. */
const listing = (inner: string) => `<div style="padding:4px 8px;">${inner}</div>`;

/** The Workers page as `contexts()` draws it today — the same shell, the
 *  same second pane — with its header controls and its listing swapped for
 *  the folder ones. Nothing else about the screen moves. */
const STATE_ROWS = (t: Palette) =>
  statePlate(t, "Live", 5) + ROWS.extract(t) + ROWS.previews(t, true) + ROWS.assess(t) + ROWS.demo(t) + ROWS.simplify(t) +
  statePlate(t, "Resting", 1) + ROWS.invest(t);

/** The plate `contexts()` draws (no verbs), reproduced so the swap is exact. */
const statePlate = (t: Palette, label: string, n: string | number) =>
  `<div style="display:flex; align-items:center; gap:8px; height:28px; margin-top:8px; padding:0 10px; font-size:12px; font-weight:500; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 12)}</span>${label}<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${n}</span></div>`;

const screen = (t: Palette, rows: string, { group = "By folder", sort = "Newest", extra = "", after = "" } = {}) => {
  let base = contexts(t);
  let head_now = press(t, "By state", "ghost", "chevron_d", "sm");
  let head_next = press(t, group, "ghost", "chevron_d", "sm") + press(t, sort, "ghost", "chevron_d", "sm");
  let listing_now = `<div style="padding:4px 8px;">${STATE_ROWS(t)}</div>`;
  let listing_next = `<div style="padding:4px 8px;">${rows}</div>${after}`;
  if (!base.includes(head_now)) throw new Error("the header control moved — re-read gen_s2 contexts()");
  if (!base.includes(listing_now)) throw new Error("the listing moved — re-read gen_s2 contexts()");
  return base
    .replace(head_now, () => head_next)
    .replace(listing_now, () => listing_next)
    .replaceAll("</x-dc>", () => `${extra}</x-dc>`)
    .replaceAll(`<div style="display:flex; height:${H}px;">`, () => `<div style="position:relative; display:flex; height:${H}px;">`);
};

/* ——— the artboards ——— */

const FOLDER_ROWS = (t: Palette, { grip = true } = {}) =>
  plate(t, "Deadline notifications", 3, { hover: true, verbs: true }) +
  ROWS.extract(t) +
  ROWS.assess(t) +
  plate(t, "Deep links", 2) +
  ROWS.demo(t) +
  (grip ? gripped(ROWS.simplify(t, true), t, true) : ROWS.simplify(t)) +
  plate(t, "Previews", 1) +
  ROWS.previews(t) +
  plate(t, "Unfiled", 1) +
  ROWS.invest(t);

/** F1 — the page grouped by folder. */
export const folders = (t: Palette, { grip = true } = {}) => screen(t, FOLDER_ROWS(t, { grip }));

/** F2 — folders are a grouping, so they live in the control that already
 *  groups this page (`GroupBy` in the view-model: state · branch · machine
 *  · none, and now folder). */
export const grouping = (t: Palette) => {
  let rows: ReadonlyArray<readonly [string, string, boolean]> = [
    ["By state", "Live · Resting", false],
    ["By folder", "4 folders", true],
    ["By branch", "", false],
    ["By machine", "", false],
    ["No grouping", "", false],
  ];
  let items = rows.map(([l, v, on]) =>
    `<div style="display:flex; align-items:center; justify-content:space-between; gap:16px; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:${t["ink"]}; ${on ? "background:" + t["hover"] + ";" : ""}"><span>${l}</span>${on ? `<span style="color:${t["muted"]};">${icon("check", 13, 2.2)}</span>` : `<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${v}</span>`}</div>`).join("");
  let menu = `<div style="position:absolute; top:92px; left:${SIDEBAR + 330}px; width:200px; padding:4px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:20;">${items}</div>`;
  return screen(t, FOLDER_ROWS(t, { grip: false }), { extra: menu });
};

/** F3 — a worker carried into a folder, in the drag language the app
 *  already speaks (S2Drag): the pill under the hand, the ink label naming
 *  what the release does, the accent edge on the folder that will take it. */
export const carry = (t: Palette) => {
  let gap = `<div style="height:38px; margin:0 8px; border-radius:6px; border:1px dashed ${t["line_strong"]};"></div>`;
  let taking = (inner: string) =>
    `<div style="border-radius:8px; background:rgb(91 99 201 / 7%); box-shadow:inset 3px 0 0 ${t["accent"]};">${inner}</div>`;
  let rows =
    taking(
      plate(t, "Deadline notifications", 2, { dropping: true }) +
      ROWS.extract(t) +
      `<div style="height:2px; margin:2px 8px 4px; border-radius:1px; background:${t["accent"]};"></div>`) +
    plate(t, "Deep links", 2) +
    ROWS.demo(t) +
    ROWS.simplify(t) +
    plate(t, "Previews", 1) +
    ROWS.previews(t) +
    plate(t, "Unfiled", 2) +
    gap +
    ROWS.invest(t);
  let ghost = `<div style="position:absolute; top:206px; left:${SIDEBAR + 210}px; display:flex; align-items:center; gap:8px; height:30px; padding:0 12px; border-radius:7px; background:${t["surface"]}; box-shadow:${t["pop"]}; font-size:12.5px; color:${t["ink"]}; transform:rotate(-2deg); z-index:30;">${dot(t["amber"], 6)} Assess Deadline Notifications Ticket Scope</div>`;
  let label = `<div style="position:absolute; top:243px; left:${SIDEBAR + 218}px; padding:4px 8px; border-radius:6px; background:${t["ink"]}; color:${t["paper"]}; font-size:11.5px; z-index:31;">Move to Deadline notifications</div>`;
  return screen(t, rows, { extra: ghost + label });
};

/** F4 — the sort each folder keeps. */
export const sorting = (t: Palette) => {
  let rows =
    plate(t, "Deadline notifications", 3, { hover: true }) +
    ROWS.assess(t) +
    ROWS.extract(t) +
    plate(t, "Deep links", 2) +
    ROWS.simplify(t) +
    ROWS.demo(t) +
    plate(t, "Previews", 1) +
    ROWS.previews(t) +
    plate(t, "Unfiled", 1) +
    ROWS.invest(t);
  let items = ([["Manual", "dragged", true], ["Name", "", false], ["Newest", "", false], ["Last active", "", false], ["State", "", false]] as const).map(([l, v, on]) =>
    `<div style="display:flex; align-items:center; justify-content:space-between; gap:16px; height:28px; padding:0 10px; border-radius:5px; font-size:12.5px; color:${t["ink"]}; ${on ? "background:" + t["hover"] + ";" : ""}"><span>${l}</span>${on ? `<span style="color:${t["muted"]};">${icon("check", 13, 2.2)}</span>` : `<span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${v}</span>`}</div>`).join("");
  let menu = `<div style="position:absolute; top:92px; left:${SIDEBAR + 424}px; width:200px; padding:4px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:20;">${items}</div>`;
  let after = `<div style="padding:10px 20px 0; font-size:11.5px; color:${t["muted"]};">Each folder keeps its own order. A worker dropped at a place puts its folder on Manual and remembers the arrangement.</div>`;
  return screen(t, rows, { sort: "Manual", extra: menu, after });
};

/** F5 — the same move, from the keyboard. */
export const keyboard = (t: Palette) => {
  let carried = gripped(ROWS.assess(t), t, true)
    .replace("border-radius:6px; background:transparent;", `border-radius:6px; background:${t["surface"]}; box-shadow:${t["pop"]}; outline:2px solid ${t["accent"]}; outline-offset:-2px;`);
  let rows =
    plate(t, "Deadline notifications", 3, { dropping: true }) +
    ROWS.extract(t) +
    carried +
    plate(t, "Deep links", 2) +
    ROWS.demo(t) +
    ROWS.simplify(t) +
    plate(t, "Previews", 1) +
    ROWS.previews(t) +
    plate(t, "Unfiled", 1) +
    ROWS.invest(t);
  let keys = ([["Space", "pick up"], ["↑↓", "move"], ["⌥↑↓", "between folders"], ["↵", "drop"], ["Esc", "put back"]] as const)
    .map(([k, w]) => `<span style="display:inline-flex; align-items:center; gap:6px;">${kbd(t, k)}${w}</span>`).join("");
  let after = `<div style="display:flex; align-items:center; gap:8px; padding:12px 20px 0; font-size:11.5px; color:${t["muted"]};">${dot(t["accent"], 6)}Carrying <span style="color:${t["ink"]};">Assess Deadline Notifications Ticket Scope</span> — 2nd of 3 in Deadline notifications</div><div style="display:flex; gap:16px; padding:8px 20px 0; font-size:11.5px; color:${t["faint"]};">${keys}</div>`;
  return screen(t, rows, { sort: "Manual", after });
};

/** F6 — a worker keeps the workers it delegated in a folder it made. */
export const agent = (t: Palette) => {
  /* Extract keeps the worker it is still waiting on inside its own fold;
     the two it filed stand as rows of their own in the folder it made. */
  let extract = worker_row(t, "Extract Sprint Grooming Action Items", "live", "settled", "2h", ["monorepo", "main"],
    "3 of 5 action items were Fireflies' own", false,
    [["deadline worker", "needs", "needs you", "41m", ["monorepo", "main"], "two scopes — which one?"] as const]);
  let rows =
    plate(t, "Deadline notifications", 2) +
    ROWS.assess(t) +
    extract +
    plate(t, "Sprint grooming", 2, { hand: "filed by Extract Sprint Grooming" }) +
    worker_row(t, "rank worker", "live", "working", "14m", ["monorepo", "main"], "ranking by project now") +
    worker_row(t, "spike worker", "rest", "returned", "3h", ["monorepo", "main"], "the SIGTERM test went green") +
    plate(t, "Deep links", 2) +
    ROWS.demo(t) +
    ROWS.simplify(t) +
    plate(t, "Unfiled", 1) +
    ROWS.invest(t);
  let after = `<div style="padding:12px 20px 0; font-size:11.5px; color:${t["muted"]};">A worker files itself and the workers it delegated; a context can name one that files anyone. Whose hand did it stands on the plate, in the hand — and filing a delegated worker lifts it out of its parent's fold into a row of its own.</div>`;
  return screen(t, rows, { after }).replace("6 sessions · 2 inside · 5 live", "6 sessions · 1 inside · 5 live");
};

/** F7 — the phone: the same folders, carried by a long press. */
export const phone = (t: Palette) => {
  const prow = (name: string, state: string, word: string, age: string, lifted = false) => {
    let col = state === "live" ? t["green"] : state === "needs" ? t["amber"] : t["faint"];
    let lift = lifted ? `background:${t["surface"]}; box-shadow:${t["pop"]}; border-radius:8px; transform:rotate(-1.5deg);` : "";
    return `<div style="position:relative; display:grid; grid-template-columns:14px minmax(0,1fr) auto 14px; align-items:center; gap:8px; height:44px; padding:0 12px 0 16px; border-bottom:1px solid ${t["line"]}; ${lift}">${dot(col, 7, state === "rest")}<span style="font-size:13px; font-weight:500; color:${state === "rest" ? t["muted"] : t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${name}</span><span style="display:flex; align-items:center; gap:6px; font-size:11.5px; color:${t["muted"]};">${word}<span style="color:${t["faint"]};">·</span><span style="font-family:${MONO}; font-size:11px; color:${t["faint"]};">${age}</span></span><span style="color:${t["faint"]};">${icon("chevron_r", 14)}</span></div>`;
  };
  const psection = (label: string, n: number, dropping = false) =>
    `<div style="display:flex; align-items:center; gap:8px; height:36px; margin-top:6px; padding:0 16px; background:${dropping ? "rgb(91 99 201 / 10%)" : "transparent"}; ${dropping ? `box-shadow:inset 3px 0 0 ${t["accent"]};` : ""} font-size:12px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${dropping ? t["accent_text"] : t["muted"]};">${label}<span style="font-family:${MONO}; font-size:11px; font-weight:400; letter-spacing:0; text-transform:none; color:${t["faint"]};">${n}</span></div>`;
  let verbs = `<div style="display:flex; align-items:center; gap:8px; padding:10px 16px 0;">${press(t, "By folder", "ghost", "chevron_d", "sm")}${press(t, "New worker", "primary", "plus", "sm")}</div>`;
  let body = psection("Deadline notifications", 2, true) +
    prow("Extract Sprint Grooming Action…", "live", "settled", "2h") +
    `<div style="height:2px; margin:0 16px; border-radius:1px; background:${t["accent"]};"></div>` +
    prow("Assess Deadline Notifications…", "needs", "needs you", "41m") +
    psection("Deep links", 2) +
    prow("Demo Deep-Link Comment Sel…", "live", "working", "5h") +
    prow("Simplify Deep-Linked Comm…", "live", "settled", "3h") +
    psection("Unfiled", 2) +
    `<div style="height:44px; margin:0 16px; border-radius:8px; border:1px dashed ${t["line_strong"]};"></div>` +
    prow("Investigate Missing Tend Wor…", "rest", "resting", "3d");
  let held = `<div style="position:absolute; top:292px; left:12px; right:12px; z-index:30;">${prow("Previews V2 Prototyping Reuse", "live", "working", "14m", true)}</div>`;
  let label = `<div style="position:absolute; top:344px; left:24px; padding:4px 8px; border-radius:6px; background:${t["ink"]}; color:${t["paper"]}; font-size:11.5px; z-index:31;">Move to Deadline notifications</div>`;
  let inner = phone_bar(t, "Workers", true, ibtn(t, "dots", 20, "Context menu"), "dev-brian · 6 sessions") +
    verbs + `<div style="position:relative;">${body}${held}${label}</div>`;
  return head(t) + phone_frame(t, inner) + FOOT;
};


/* ——— the sidebar ——— */

/** The sidebar as `gen_s2.sidebar` draws it, with two changes to try: the
 *  rows of a context filed under the folders the context published, and a
 *  width the hand can set. Everything else — the wordmark, Jump to…, Inbox,
 *  Home, the other sections, the foot — is the same drawing. */
const folder_sidebar = (t: Palette, { width = SIDEBAR, grouped = true, resizing = false } = {}) => {
  const row = (name: string, state: string, age: string, { active = false, indent = 26, child = false } = {}) => {
    let col = state === "live" ? t["green"] : state === "needs" ? t["amber"] : t["faint"];
    let color = state !== "rest" ? t["ink"] : t["muted"];
    let tree = child ? `<span style="position:absolute; left:${indent + 4}px; top:-2px; width:8px; height:16px; border-left:1.5px solid ${t["line_strong"]}; border-bottom:1.5px solid ${t["line_strong"]}; border-radius:0 0 0 5px;"></span>` : "";
    return `<div style="position:relative; display:flex; align-items:center; gap:8px; height:28px; padding:0 8px 0 ${child ? indent + 14 : indent}px; border-radius:6px; background:${active ? t["selected"] : "transparent"}; font-size:${child ? 12 : 12.5}px; color:${color};">${tree}${dot(col, 6, state === "rest")}<span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${name}</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${age}</span></div>`;
  };
  const section = (label: string, count: string | number, icon_name: string, open_ = true, machine: string | null = null, add = true) =>
    `<div style="display:flex; align-items:center; gap:7px; height:28px; margin-top:6px; padding:0 8px; border-radius:6px; font-size:12.5px; font-weight:600; color:${t["ink"]};"><span style="color:${t["faint"]};">${icon(open_ ? "chevron_d" : "chevron_r", 12)}</span><span style="color:${t["muted"]};">${icon(icon_name, 14)}</span><span style="flex:1;">${label}</span>${machine ? `<span style="font-family:${MONO}; font-size:10px; color:${t["faint"]};">${machine}</span>` : ""}<span style="font-family:${MONO}; font-size:11px; font-weight:400; color:${t["faint"]};">${count}</span>${add ? `<span style="color:${t["faint"]};">${icon("plus", 12)}</span>` : ""}</div>`;
  /** A folder inside a section: quieter than the section, aligned with the
   *  rows it holds, and foldable like everything else in this column. */
  const group = (label: string, count: number) =>
    `<div style="display:flex; align-items:center; gap:6px; height:24px; margin-top:2px; padding:0 8px 0 22px; font-size:11.5px; color:${t["muted"]};"><span style="color:${t["faint"]};">${icon("chevron_d", 11)}</span><span style="flex:1; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${label}</span><span style="font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${count}</span></div>`;

  let nav = `<div style="display:flex; align-items:center; gap:8px; height:30px; margin:0 0 6px; padding:0 10px; border-radius:7px; border:1px solid ${t["line"]}; background:${t["surface"]}; color:${t["faint"]}; font-size:12.5px;">${icon("search", 14)}<span style="flex:1;">Jump to…</span>${kbd(t, "⌘K")}</div><div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon("inbox", 14)}</span><span style="flex:1;">Inbox</span>${chip(t, "5", "accent")}</div><div style="display:flex; align-items:center; gap:8px; height:28px; padding:0 10px; border-radius:6px; font-size:12.5px; color:${t["ink"]};"><span style="color:${t["muted"]};">${icon("map", 14)}</span><span style="flex:1;">Home</span></div>`;

  let workers = grouped
    ? section("Workers", 6, "users", true, "dev-brian") +
      group("Deadline notifications", 3) +
      row("Extract Sprint Grooming Action Items", "live", "2h", { indent: 34 }) +
      row("rank worker", "live", "14m", { indent: 34, child: true }) +
      row("deadline worker", "needs", "41m", { indent: 34, child: true }) +
      row("Assess Deadline Notifications Scope", "needs", "41m", { active: true, indent: 34 }) +
      group("Deep links", 2) +
      row("Demo Deep-Link Comment Selection", "live", "5h", { indent: 34 }) +
      row("Simplify Deep-Linked Comment Sel…", "live", "3h", { indent: 34 }) +
      group("Previews", 1) +
      row("Previews V2 Prototyping Reuse", "live", "14m", { indent: 34 }) +
      group("Unfiled", 1) +
      row("Investigate Missing Tend Workers", "rest", "3d", { indent: 34 })
    : section("Workers", 6, "users", true, "dev-brian") +
      row("Demo Deep-Link Comment Selection", "live", "5h") +
      row("Simplify Deep-Linked Comment Sel…", "live", "3h") +
      row("Extract Sprint Grooming Action Items", "live", "2h") +
      row("rank worker", "live", "14m", { child: true }) +
      row("deadline worker", "needs", "41m", { child: true }) +
      row("Previews V2 Prototyping Reuse", "live", "14m") +
      row("Assess Deadline Notifications Scope", "needs", "41m", { active: true }) +
      row("Investigate Missing Tend Workers", "rest", "3d");

  let prs = section("Pull requests", 12, "git", true, "dev-brian", false) +
    row("#3268 select deep-linked comment card", "live", "6h") +
    row("fix lane · round 3", "live", "22m", { child: true }) +
    row("#3075 workspace document registry", "needs", "28h") +
    row("#3119 ADR-053 notification system", "rest", "8d") +
    `<div style="padding:2px 0 0 26px; font-size:11.5px; color:${t["faint"]};">+ 9 more</div>`;

  let foot = `<div style="margin-top:auto; display:flex; align-items:center; gap:4px; padding:6px 4px 0; border-top:1px solid ${t["line"]};">${ibtn(t, "archive", 15, "Archive")}${ibtn(t, "settings", 15, "Settings")}<span style="flex:1;"></span><span style="display:inline-flex; align-items:center; gap:6px; padding:0 6px; font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">${dot(t["green"], 6)} 2 machines</span></div>`;
  let brand = `<div style="display:flex; align-items:center; gap:8px; height:44px; padding:0 4px 0 10px;"><span style="font-family:${HAND}; font-size:22px; font-weight:600; color:${t["ink"]};">Tend</span><span style="flex:1;"></span>${ibtn(t, "panel_left", 15, "Collapse")}</div>`;
  let edge = resizing
    ? `<div style="position:absolute; top:0; right:0; width:2px; height:100%; background:${t["accent"]};"></div>`
    : "";
  return `<aside style="position:relative; display:flex; flex-direction:column; width:${width}px; flex:none; padding:0 8px 8px; background:${t["paper_deep"]}; border-right:1px solid ${t["line"]}; overflow:hidden;">${brand}${nav}${workers}${prs}${foot}${edge}</aside>`;
};

/** F8 — the same folders in the sidebar, published by the context the same
 *  way it publishes its rows today (`presentation.navigation`). */
export const sidebarFolders = (t: Palette) => swapSidebar(screen(t, FOLDER_ROWS(t, { grip: false })), t, folder_sidebar(t));

/** The sidebar `contexts()` drew, taken out and replaced — with a shout if
 *  gen_s2 ever draws a different one. */
const swapSidebar = (page: string, t: Palette, next: string) => {
  let now = sidebar(t, "");   // `contexts()` draws it with no active row
  if (!page.includes(now)) throw new Error("the sidebar moved — re-read gen_s2 sidebar()");
  return page.replace(now, () => next);
};

/** F9 — the sidebar's width is the hand's, like every other column on the
 *  desk: the divider the sheet already has, at the sidebar's edge. */
export const sidebarResize = (t: Palette) => {
  let wide = 324;
  let tip = `<div style="position:absolute; top:646px; left:${wide + 14}px; padding:5px 9px; border-radius:6px; background:${t["ink"]}; color:${t["paper"]}; font-size:11.5px; z-index:40;">Drag to the edge for the rail · Double-click to reset</div>`;
  let cursor = `<div style="position:absolute; top:600px; left:${wide - 7}px; width:14px; height:44px; border-radius:4px; background:${t["accent_wash"]}; box-shadow:0 0 0 1px ${t["accent"]}; z-index:39;"></div>`;
  let readout = `<div style="position:absolute; top:610px; left:${wide + 14}px; padding:3px 7px; border-radius:5px; background:${t["surface"]}; box-shadow:${t["pop"]}; font-family:${MONO}; font-size:11px; color:${t["muted"]}; z-index:40;">324px</div>`;
  return swapSidebar(screen(t, FOLDER_ROWS(t, { grip: false })), t, folder_sidebar(t, { width: wide, resizing: true }))
    .replaceAll(`min-width:0; min-height:0; background:${t["surface"]};`, () => `min-width:0; min-height:0; overflow:hidden; background:${t["surface"]};`)
    .replaceAll("</x-dc>", () => `${cursor}${readout}${tip}</x-dc>`);
};

export function generate() {
  const out = (name: string, html: string) => writeFileSync(new URL(name, import.meta.url), html);
  out("Main.dc.html", folders(S2_LIGHT));
  out("Grouping.dc.html", grouping(S2_LIGHT));
  out("Carry.dc.html", carry(S2_LIGHT));
  out("Sorting.dc.html", sorting(S2_LIGHT));
  out("Keyboard.dc.html", keyboard(S2_LIGHT));
  out("AgentFiling.dc.html", agent(S2_LIGHT));
  out("Dark.dc.html", folders(S2_DARK, { grip: false }));
  out("Sidebar.dc.html", sidebarFolders(S2_LIGHT));
  out("SidebarResize.dc.html", sidebarResize(S2_LIGHT));
  out("Phone.dc.html", phone(S2_LIGHT));
  console.log("10 artboards");
}

/** The Workers pane's drawn width in this shell (1440 − sidebar − gutters). */
const W_PANE = 1440 - SIDEBAR - 16;

if (import.meta.main) generate();
