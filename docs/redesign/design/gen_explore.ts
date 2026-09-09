import { writeFileSync } from "node:fs";
import { sheet as board_sheet,sheet_chrome,view_switch } from "./gen_board";
import { composer,H,pane,para,sidebar,trace,user } from "./gen_s2";
import { dot,FOOT,HAND,head,ibtn,icon,MONO,press,S2_DARK,S2_LIGHT,type Palette } from "./lib";
/** Explorations — files, an editor, a browser inside Tend. The idea that
resolves the overlap with the board: a session's sheet area holds SHEETS of
several kinds (board · file · diff · page), all tethered to the session the
same way the board is, all 'shown' by the agent through one verb, all with a
selection that rides with the next message. */
export function sheet_tabs(t: Palette, tabs: readonly (readonly [
    string,
    string,
    boolean?,
    string?
])[], active: string) {
    /** The island that lists what the session is showing: kind icon · name. */
    let ic: Record<string, string> = {
        "board": "shapes", "file": "file", "diff": "git", "page": "external"
    };
    let items = tabs.map(([n, k]) => `<span style="display:inline-flex; align-items:center; gap:6px; height:24px; padding:0 9px; border-radius:6px; background:${n === active ? t["selected"] : "transparent"}; font-size:12px; font-weight:${n === active ? 500 : 400}; color:${n === active ? t["ink"] : t["muted"]};"><span style="color:${t["muted"]};">${icon(ic[k], 12)}</span>${n}</span>`).join("");
    return `<div style="position:absolute; top:10px; left:10px; display:flex; align-items:center; gap:2px; padding:3px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:5;">${items}${ibtn(t, "plus", 13, "Show…", undefined, "width:24px; height:24px;")}</div>`;
}
export function head_row(t: Palette, which: string, name = "Extract Sprint Grooming Action Items", meta = "Workers · dev-brian · monorepo/main · Kimi K3 · 2h", state_word = "settled", col: string | null = null) {
    col = col || t["green"];
    return `<div style="display:flex; align-items:center; gap:10px; height:50px; padding:0 12px 0 20px; border-bottom:1px solid ${t["line"]};"><div style="min-width:0;"><div style="font-size:14.5px; font-weight:600; color:${t["ink"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${name}</div><div style="font-size:11.5px; color:${t["muted"]};">${meta}</div></div><span style="flex:1;"></span>${view_switch(t, which)}<span style="display:inline-flex; align-items:center; gap:6px; margin-left:6px; font-size:12px; color:${t["muted"]};">${dot(col, 7)} ${state_word}</span>${ibtn(t, "dots", 15)}</div>`;
}
export const CODE = [
    [118, "export function isThreadScopedNotificationFocusReady("] as const,
    [119, "  surface: NotificationFocusSurface,"] as const,
    [120, "  intent: NotificationIntent,"] as const,
    [121, "): boolean {"] as const,
    [122, "  const scope = resolveWorkspaceRouteId(intent.href)"] as const,
    [123, "  if (scope === null) return false"] as const,
    [124, "  const index = surface.threadIndex(scope)"] as const,
    [125, "  if (index === undefined) return false"] as const,
    [126, ""] as const,
    [127, "  // A cached index that is fresh-but-stale still defeats the"] as const,
    [128, "  // deep link: the card the notification points at may not be"] as const,
    [129, "  // in it yet. Wait for status freshness before selecting."] as const,
    [130, "  if (surface.isFetching(scope)) return false"] as const,
    [131, ""] as const,
    [132, "  const thread = index.byId.get(intent.threadId)"] as const,
    [133, "  if (thread === undefined) return false"] as const,
    [134, "  if (thread.status === 'paused') {"] as const,
    [135, "    // paused fetches look settled to the caller — treat them"] as const,
    [136, "    // as unsettled or the focus fires on an empty card"] as const,
    [137, "    return false"] as const,
    [138, "  }"] as const,
    [139, "  return surface.isMounted(thread.cardId)"] as const,
    [140, "}"] as const,
    [141, ""] as const,
    [142, "export function selectDeepLinkedCard("] as const,
    [143, "  surface: NotificationFocusSurface,"] as const,
    [144, "  intent: NotificationIntent,"] as const,
    [145, "): void {"] as const,
    [146, "  if (!isThreadScopedNotificationFocusReady(surface, intent)) return"] as const,
    [147, "  surface.select(intent.threadId, { reveal: 'before-content' })"] as const,
    [148, "}"] as const
];
export function code_lines(t: Palette, lines: readonly (readonly [
    number,
    string
])[], selected: readonly number[] = [] as const, hot: readonly number[] = [] as const, diff: Record<number, string> | null = null) {
    let out = [];
    for (const [n, text] of lines) {
        let sel = selected.includes(n);
        let hot_ = hot.includes(n);
        let bg = sel ? t["accent_wash"] : hot_ ? "rgb(224 187 102 / 14%)" : "transparent";
        let kind = diff ? diff[n] ?? null : null;
        if (kind === "-") {
            bg = t["red_wash"];
        }
        else {
            if (kind === "+") {
                bg = "rgb(61 139 82 / 12%)";
            }
        }
        let gutter = `<span style="width:34px; text-align:right; padding-right:10px; color:${t["faint"]}; user-select:none;">${n}</span>`;
        let mark = diff ? `<span style="width:12px; color:${kind === "-" ? t["red"] : t["green"]};">${kind || " "}</span>` : "";
        let esc = text.replaceAll("<", () => "&lt;").replaceAll(">", () => "&gt;");
        out.push(`<div style="display:flex; height:20px; align-items:center; background:${bg}; font-family:${MONO}; font-size:12px; color:${t["ink"]}; white-space:pre;">${gutter}${mark}${esc}</div>`);
    }
    return out.join("");
}
export function file_tree(t: Palette) {
    let row = (name: string, depth: number, kind: string, on = false) => `<div style="display:flex; align-items:center; gap:6px; height:24px; padding-left:${8 + depth * 12}px; border-radius:5px; background:${on ? t["selected"] : "transparent"}; font-size:12px; color:${on ? t["ink"] : t["muted"]}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;"><span style="color:${t["faint"]};">${icon(kind === "open" ? "chevron_d" : kind === "dir" ? "chevron_r" : "file", 11)}</span>${name}</div>`;
    return `<div style="width:196px; flex:none; padding:90px 6px 8px; border-right:1px solid ${t["line"]}; background:${t["paper"]}; overflow:hidden;"><div style="display:flex; align-items:center; gap:6px; height:24px; padding:0 8px; font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${t["muted"]};">monorepo <span style="font-family:${MONO}; font-weight:400; letter-spacing:0; text-transform:none; color:${t["faint"]};">main</span></div>` + row("apps", 0, "open") + row("dashboard", 1, "open") + row("lib", 2, "open") + row("comments", 3, "dir") + row("notification-center", 3, "open") + row("focus.ts", 4, "file", true) + row("gc-case-focus-surface.ts", 4, "file") + row("notification-deep-link-prefetch.ts", 4, "file") + row("test", 1, "dir") + row("pred-eng", 0, "dir") + row("src", 0, "dir") + `<div style="margin-top:10px; padding:0 8px; font-family:${MONO}; font-size:10.5px; color:${t["faint"]};">3 changed · 1 untracked</div></div>`;
}
export function file_sheet(t: Palette, tabs: readonly (readonly [
    string,
    string,
    boolean?,
    string?
])[], active: string, selected: readonly number[] = [] as const, hot: readonly number[] = [] as const, diff: Record<number, string> | null = null, island: string | null = null, presence: string | null = null, tree = true, path = "apps/dashboard/lib/notification-center/focus.ts") {
    let crumb = `<div style="position:absolute; top:46px; left:10px; right:10px; display:flex; align-items:center; gap:8px; height:30px; padding:0 4px 0 12px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:5; font-family:${MONO}; font-size:11.5px; color:${t["muted"]}; white-space:nowrap;">${icon("file", 12)}<span style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; direction:rtl; text-align:left;"><bdi>${path}</bdi></span><span style="color:${t["faint"]};">${diff ? "editing" : "read"}</span><span style="width:1px; height:16px; background:${t["line_strong"]};"></span>${ibtn(t, "search", 13, "Find", undefined, "width:26px; height:24px;")}${ibtn(t, "shapes", 13, "Pin to board", undefined, "width:26px; height:24px;")}${ibtn(t, "external", 13, "Open in editor", undefined, "width:26px; height:24px;")}</div>`;
    let right = "";
    let body = `<div style="display:flex; height:100%;">${tree ? file_tree(t) : ""}<div style="flex:1; min-width:0; padding:90px 0 0; overflow:hidden;">${code_lines(t, CODE, selected, hot, diff)}</div></div>`;
    return `<div style="position:relative; flex:1; min-height:0; overflow:hidden; background:${t["surface"]};">${body}${sheet_tabs(t, tabs, active)}${crumb}${right}${island || ""}${presence || ""}</div>`;
}
export function explore_files(t: Palette) {
    let tabs = [
        ["diagram-proof", "board"] as const,
        ["focus.ts", "file"] as const,
        ["prefetch.ts", "file"] as const
    ];
    let island = `<div style="position:absolute; top:344px; left:330px; display:flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:6; white-space:nowrap;"><span style="font-size:12px; color:${t["muted"]};">9 lines · 132–140</span><span style="width:1px; height:16px; background:${t["line_strong"]};"></span><span style="display:flex; gap:10px; font-size:12.5px; color:${t["ink"]};"><span>Ask</span><span>Edit</span><span>Pin to board</span><span>Copy link</span></span></div>`;
    let presence = `<span style="position:absolute; top:268px; right:34px; display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:6px; background:${t["surface"]}; box-shadow:${t["shadow"]}; font-family:${HAND}; font-size:15px; color:${t["amber"]}; z-index:6;">${dot(t["amber"], 6)} pi · this is the race</span>`;
    let sheet = file_sheet(t, tabs, "focus.ts", Array.from({ length: Math.max(0, Math.ceil((141 - 132) / 1)) }, (_, i) => 132 + i * 1), Array.from({ length: Math.max(0, Math.ceil((131 - 127) / 1)) }, (_, i) => 127 + i * 1), undefined, island, presence);
    let lines = [user(t, "Where exactly does the stale index defeat the deep link? Show me, don't explain."), trace(t, "think", "Thinking", ""), trace(t, "bash", "bash", "rg -n 'isFetching' apps/dashboard/lib | head"), trace(t, "mcp", "tend", "show · focus.ts:118-148 · highlight 127-130"), para(t, "It's the freshness gate: a cached index that is <em>fresh-but-stale</em> passes the first two checks and only the <code style=\"font-family:ui-monospace; font-size:12px;\">isFetching</code> guard (highlighted) stops the focus from firing on a card that isn't there yet."), `<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid ${t["line"]}; background:${t["paper"]}; font-size:12.5px; color:${t["muted"]};">${icon("file", 14)}<span style="color:${t["ink"]}; font-weight:500;">focus.ts</span><span>· lines 132–140 selected ride with the next message</span></div>`, para(t, "The paused branch you selected is the second half: paused fetches look settled to the caller, so I treat them as unsettled. Want me to pin both ranges on the diagram next to “who handles the signal?”")];
    let chat_col = `<div style="display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid ${t["line"]}; background:${t["surface"]};"><div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">${lines.join("")}</div>` + composer(t, "Ask about the selection…") + "</div>";
    let both = head_row(t, "both") + `<div style="display:grid; grid-template-columns:1.55fr 1fr; flex:1; min-height:0;">${sheet}${chat_col}</div>`;
    let one = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], both, true);
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:${t["paper"]};">${one}</main></div>` + FOOT;
}
export function explore_diff(t: Palette) {
    let tabs = [
        ["diagram-proof", "board"] as const,
        ["focus.ts", "diff"] as const
    ];
    let diff = {
        127: "-", 128: "-", 129: "-", 130: "-", 134: "+", 135: "+", 136: "+", 137: "+", 138: "+"
    };
    let island = `<div style="position:absolute; top:386px; left:330px; display:flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:6; white-space:nowrap;"><span style="font-size:12px; color:${t["muted"]};">hunk 2 of 3</span><span style="width:1px; height:16px; background:${t["line_strong"]};"></span>${press(t, "Accept", "primary", "check", "sm")}${press(t, "Reject", "quiet", null, "sm")}<span style="font-size:12.5px; color:${t["ink"]};">Ask</span></div>`;
    let sheet = file_sheet(t, tabs, "focus.ts", undefined, undefined, diff, island, undefined, false);
    let lines = [user(t, "Fix the paused-fetch case, and show me the diff before you commit."), trace(t, "think", "Thinking", ""), trace(t, "read", "read", "apps/dashboard/lib/notification-center/focus.ts"), trace(t, "mcp", "tend", "show · diff focus.ts · 3 hunks · unstaged"), para(t, "Two hunks: I dropped the comment that described the bug and added the paused branch. The third hunk is the test."), `<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid ${t["line"]}; background:${t["paper"]}; font-size:12.5px; color:${t["muted"]};">${icon("git", 14)}<span style="color:${t["ink"]}; font-weight:500;">focus.ts</span><span>· 3 hunks · 1 accepted · 2 waiting</span></div>`, para(t, "Accept or reject each hunk on the sheet; whatever you reject I'll rework. I won't commit until every hunk is settled.")];
    let chat_col = `<div style="display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid ${t["line"]}; background:${t["surface"]};"><div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">${lines.join("")}</div>` + composer(t, "Say what to change…", undefined, undefined, undefined, false) + "</div>";
    let both = head_row(t, "both", undefined, undefined, "needs you", t["amber"]) + `<div style="display:grid; grid-template-columns:1.55fr 1fr; flex:1; min-height:0;">${sheet}${chat_col}</div>`;
    let one = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "needs"] as const,
        ["Workers", "context", false] as const
    ], both, true);
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:${t["paper"]};">${one}</main></div>` + FOOT;
}
export function page_mock(t: Palette) {
    /** A mock of the dashboard's case page (a thing the agent is looking at). */
    let card = (title: string, body: string, hot: boolean = false) => `<div style="padding:10px 12px; border-radius:8px; border:1px solid ${hot ? t["accent"] : t["line"]}; background:${t["surface"]}; ${hot ? "box-shadow:0 0 0 3px " + t["accent_wash"] + ";" : ""}"><div style="font-size:12.5px; font-weight:600; color:${t["ink"]};">${title}</div><div style="margin-top:3px; font-size:11.5px; color:${t["muted"]}; line-height:1.4;">${body}</div></div>`;
    return `<div style="display:grid; grid-template-columns:180px 1fr 260px; height:100%; background:${t["paper_deep"]};"><div style="padding:16px 12px; border-right:1px solid ${t["line"]};">` + ["Cases", "Deadlines", "Notifications", "Documents", "Reports"].map((value, index) => [index, value] as const).map(([i, n]) => `<div style="height:24px; margin-bottom:4px; border-radius:5px; background:${i === 2 ? t["hover"] : "transparent"}; font-size:12px; line-height:24px; padding:0 8px; color:${t["muted"]};">${n}</div>`).join("") + `</div><div style="padding:16px 18px;"><div style="font-size:16px; font-weight:600; color:${t["ink"]};">Case 4189 · Meridian v. Halcyon</div><div style="font-size:12px; color:${t["muted"]}; margin-top:2px;">GC · deadline in 6 days</div><div style="display:flex; flex-direction:column; gap:8px; margin-top:16px;">` + card("Thread · filing deadline moved?", "@alanpog: the clerk's note says the 14th — did we capture it?") + card("Thread · exhibit list", "3 replies · last by @luchiniatwork", true) + card("Thread · retention policy", "resolved") + `</div></div><div style="padding:16px 14px; border-left:1px solid ${t["line"]};"><div style="font-size:11px; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:${t["muted"]};">Notifications</div>` + ["You were mentioned in exhibit list", "Deadline moved to the 14th", "New reply · retention policy"].map((n) => `<div style="margin-top:8px; padding:8px 10px; border-radius:7px; background:${t["surface"]}; border:1px solid ${t["line"]}; font-size:11.5px; color:${t["ink"]};">${n}</div>`).join("") + "</div></div>";
}
export function explore_browser(t: Palette) {
    let tabs = [
        ["diagram-proof", "board"] as const,
        ["focus.ts", "file"] as const,
        ["case 4189", "page"] as const
    ];
    let address = `<div style="position:absolute; top:46px; left:10px; right:10px; display:flex; align-items:center; gap:6px; height:30px; padding:0 6px 0 4px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:5; white-space:nowrap;">${ibtn(t, "chevron_l", 13, "Back", undefined, "width:24px; height:24px;")}${ibtn(t, "chevron_r", 13, "Forward", undefined, "width:24px; height:24px; opacity:.4;")}${ibtn(t, "refresh", 12, "Reload", undefined, "width:24px; height:24px;")}<span style="display:inline-flex; flex:1; min-width:0; align-items:center; gap:6px; height:22px; padding:0 10px; border-radius:6px; background:${t["paper_deep"]}; font-family:${MONO}; font-size:11.5px; color:${t["muted"]};">${dot(t["green"], 6)} dev-brian:3000<span style="color:${t["ink"]};">/gc/cases/4189?thread=t-88</span></span><span style="width:1px; height:16px; background:${t["line_strong"]};"></span>${ibtn(t, false ? "select_el" : "command", 13, "Pick an element", undefined, "width:24px; height:24px;")}${ibtn(t, "shapes", 13, "Pin to board", undefined, "width:24px; height:24px;")}${ibtn(t, "external", 13, "Open outside", undefined, "width:24px; height:24px;")}</div>`;
    let island = `<div style="position:absolute; top:344px; left:230px; display:flex; align-items:center; gap:10px; height:32px; padding:0 10px; border-radius:8px; background:${t["surface"]}; box-shadow:${t["pop"]}; z-index:6; white-space:nowrap;"><span style="font-family:${MONO}; font-size:11.5px; color:${t["muted"]};">article.thread-card[data-thread=t-88]</span><span style="width:1px; height:16px; background:${t["line_strong"]};"></span><span style="display:flex; gap:10px; font-size:12.5px; color:${t["ink"]};"><span>Ask</span><span>Snapshot</span><span>Pin to board</span></span></div>`;
    let presence = `<span style="position:absolute; top:430px; left:236px; display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:6px; background:${t["surface"]}; box-shadow:${t["shadow"]}; font-family:${HAND}; font-size:15px; color:${t["amber"]}; z-index:6;">${dot(t["amber"], 6)} pi · clicking the deep link now</span>`;
    let sheet = `<div style="position:relative; flex:1; min-height:0; overflow:hidden; background:${t["paper_deep"]};"><div style="position:absolute; inset:88px 0 0 0;">${page_mock(t)}</div>${sheet_tabs(t, tabs, "case 4189")}${address}${island}${presence}</div>`;
    let lines = [user(t, "Open the case page on your devbox and show me what the deep link does after the fix."), trace(t, "think", "Thinking", ""), trace(t, "bash", "bash", "bun run dev --port 3000 (dashboard, worktree the-4725)"), trace(t, "mcp", "tend", "show · page dev-brian:3000/gc/cases/4189?thread=t-88"), para(t, "Page is up through the daemon's tunnel. I'm clicking the notification deep link now — watch the exhibit-list card: it should select <em>before</em> the content reveals."), `<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid ${t["line"]}; background:${t["paper"]}; font-size:12.5px; color:${t["muted"]};">${icon("external", 14)}<span style="color:${t["ink"]}; font-weight:500;">case 4189</span><span>· the picked element rides with the next message</span></div>`, para(t, "Selected in 140ms, no flash. Want a snapshot of this state pinned to the diagram as the “after”?")];
    let chat_col = `<div style="display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid ${t["line"]}; background:${t["surface"]};"><div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">${lines.join("")}</div>` + composer(t, "Ask about the page…") + "</div>";
    let both = head_row(t, "both", undefined, undefined, "working", t["green"]) + `<div style="display:grid; grid-template-columns:1.55fr 1fr; flex:1; min-height:0;">${sheet}${chat_col}</div>`;
    let one = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], both, true);
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:${t["paper"]};">${one}</main></div>` + FOOT;
}
export function explore_board_cards(t: Palette) {
    /** The board with a file card and a page card pinned beside the diagram. */
    let base = board_sheet(t);
    let file_card = `<div style="position:absolute; left:40px; top:560px; width:250px; border:1.5px solid ${t["ink"]}; border-radius:8px; background:${t["surface"]}; overflow:hidden;"><div style="display:flex; align-items:center; gap:6px; padding:6px 10px; border-bottom:1px solid ${t["line"]}; font-family:${MONO}; font-size:11px; color:${t["muted"]};">${icon("file", 12)}focus.ts <span style="color:${t["faint"]};">127–130</span></div><div style="padding:6px 0;">${code_lines(t, CODE.slice(9, 13), undefined, Array.from({ length: Math.max(0, Math.ceil((131 - 127) / 1)) }, (_, i) => 127 + i * 1))}</div></div>`;
    let page_card = `<div style="position:absolute; left:500px; top:520px; width:200px; border:1.5px solid ${t["ink"]}; border-radius:8px; background:${t["surface"]}; overflow:hidden;"><div style="display:flex; align-items:center; gap:6px; padding:6px 10px; border-bottom:1px solid ${t["line"]}; font-family:${MONO}; font-size:11px; color:${t["muted"]};">${icon("external", 12)}case 4189 <span style="color:${t["faint"]};">after</span></div><div style="height:78px; overflow:hidden;"><div style="transform:scale(.34); transform-origin:0 0; width:585px; height:230px; pointer-events:none;">${page_mock(t)}</div></div></div>`;
    let arrows = `<svg style="position:absolute; left:0; top:0;" width="880" height="780" viewBox="0 0 880 780" fill="none" stroke="${t["muted"]}" stroke-width="1.5" stroke-dasharray="4 4"><path d="M150 296 V556"/></svg>`;
    let labels = `<span style="position:absolute; left:158px; top:420px; padding:0 4px; background:${t["surface"]}; font-size:11px; color:${t["muted"]};">the gate</span><span style="position:absolute; left:536px; top:690px; padding:0 4px; background:${t["surface"]}; font-size:11px; color:${t["muted"]};">seen live</span>`;
    base = base.replaceAll("1 selected", () => "0 selected").replaceAll("left:70px; top:520px; font-family", () => "left:70px; top:470px; font-family");
    let rc = base.indexOf("<div style=\"position:absolute; left:500px; top:520px; width:200px; padding:8px 10px;");
    let rc_end = base.indexOf("</div></div>", rc) + "</div></div>".length;
    base = base.slice(undefined, rc) + page_card + base.slice(rc_end, undefined);
    let inner = base.replaceAll("</div>" + sheet_chrome(t) + "</div>", () => arrows + file_card + labels + "</div>" + sheet_chrome(t) + "</div>");
    let lines = [user(t, "Pin the gate and the after-state on the diagram so I can show Alan."), trace(t, "mcp", "tend", "board.patch · pin focus.ts:127-130 · pin page snapshot"), para(t, "Pinned both as cards beside the supervisor box, with dashed links back to the shapes they explain. The file card follows the line range if the file changes; the page card is a frozen snapshot with the URL."), `<div style="display:flex; align-items:center; gap:8px; margin:8px 0; padding:8px 10px; border-radius:8px; border:1px solid ${t["line"]}; background:${t["paper"]}; font-size:12.5px; color:${t["muted"]};">${icon("shapes", 14)}<span style="color:${t["ink"]}; font-weight:500;">diagram-proof</span><span>· 2 cards added</span></div>`];
    let chat_col = `<div style="display:flex; flex-direction:column; min-width:0; min-height:0; border-left:1px solid ${t["line"]}; background:${t["surface"]};"><div style="flex:1; min-height:0; overflow:hidden; padding:14px 18px 0;">${lines.join("")}</div>` + composer(t, "Message the agent — selection rides along") + "</div>";
    let both = head_row(t, "both") + `<div style="display:grid; grid-template-columns:1.55fr 1fr; flex:1; min-height:0;">${inner}${chat_col}</div>`;
    let one = pane(t, [
        ["Extract Sprint Grooming Action Items", "session", true, "live"] as const,
        ["Workers", "context", false] as const
    ], both, true);
    return head(t) + `<div style="display:flex; height:${H}px;">${sidebar(t)}<main style="display:grid; flex:1; min-width:0; background:${t["paper"]};">${one}</main></div>` + FOOT;
}
export function write(p: string, s: string) {
    writeFileSync(p, s);
}
export function generate() {
    write("X1Files.dc.html", explore_files(S2_LIGHT));
    write("X2Diff.dc.html", explore_diff(S2_LIGHT));
    write("X3Browser.dc.html", explore_browser(S2_LIGHT));
    write("X4BoardCards.dc.html", explore_board_cards(S2_LIGHT));
    write("X1FilesDark.dc.html", explore_files(S2_DARK));
    write("X3BrowserDark.dc.html", explore_browser(S2_DARK));
}
if (import.meta.main)
    generate();
