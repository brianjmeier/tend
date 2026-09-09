type Board = {
    file: string;
    title: string;
    x: number;
    y: number;
    w: number;
    h: number;
    page: string;
};
type Note = {
    id: string;
    x: number;
    y: number;
    w: number;
    text: string;
    page: string;
};
type Art = readonly [
    string,
    string,
    number,
    number,
    number,
    number
];
type ArtNote = readonly [
    string,
    number,
    number,
    number,
    string
];
type AuditItem = readonly [
    string,
    string,
    string,
    string,
    number?,
    number?
];
import { existsSync,readFileSync,writeFileSync } from "node:fs";
import { GAP_QUESTIONS } from "./gap_questions";
import { HANDOFF } from "./handoff_notes";
/** Assemble the Tend redesign audit canvas: screenshot artboards for the
current app, Stage 1, the explorations and the link alternatives (canvas-explore.json → the audit canvas)
and the build pages (canvas.json → the handoff canvas). */
export const [IMG_W, IMG_H] = [960, 600] as const;
export function img_board(name: string, file: string, w: number = IMG_W, h: number = IMG_H) {
    let html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
  <style>
    body { margin: 0; background: #e9e7e2; }
    a { color: #2f4aa0; } a:hover { color: #1f3a90; }
  </style>
</helmet>
<div style="width: ${w}px; height: ${h}px; background: #e9e7e2;"><img src="${file}" alt="${name}" style="display:block; width:${w}px; height:${h}px;"></div>
</x-dc>
</body>
</html>
`;
    writeFileSync(`${name}.dc.html`, html);
}
export const [GAP_X, ROW] = [1040, 820] as const;
export const AUDIT_ROWS: readonly (readonly AuditItem[])[] = [
    [
        ["Home · light", "AHome", "fx-populated.jpg", "H1 EVERYTHING IS OUTLINED — tile 1px #5d5a56 line, tab chip line, card line, control line: three nested frames before any content. Linear/Cursor separate by surface value and 6–9% hairlines; the only hard line is the focused thing.\nH2 MONO EVERYWHERE — session titles, tabs, counts, search, the app bar. It reads as a terminal, not a desk. One sans; mono only for ids (#3119, sha, branch).\nH3 FOUR ICONS ON EVERY CARD — rename · archive · kill always visible, Kill 8px from Archive, no confirm. 6 cards = 24 icons. Actions belong on hover + a ⋯ menu; Kill behind a confirm.\nH4 NO LIFE ON THE CARD — the fixture shows the design intent (state word, hand line, unread) but live cards print 'frontline worker · LSP Inactive'. The one thing a card must say — what the agent is doing, since when — is missing."] as const,
        ["Home · dark", "AHomeDark", "fx-populated-dark.jpg", "H5 DARK is the better appearance: the tile line disappears and surfaces separate by value — proof that the light mode could drop its lines too. But cards keep the same hard 1px, the dot-grid still runs under the whole app, and the brass accent lands on every icon.\nH6 The dot grid belongs to the drawing sheet only; under tiles and chat it is texture noise (and it smeared in WKWebView once already)."] as const,
        ["Machines", "AMachines", "fx-machines.jpg", "H7 MACHINE PIN — 'DEV-BRIAN' uppercase mono chip on the right of the tile, sometimes outlined, sometimes plain; nothing says it is a machine or that it opens a menu. A muted mono label 'dev-brian' beside the tab row, menu on click.\nH8 TAB DOTS — an amber dot before an unreachable context's tab name; the same dot shape means 'live' on a card and 'unread' elsewhere. One dot language: green live · amber needs you · red broken · hollow resting."] as const,
        ["Frames & errors", "AFrames", "fx-frames.jpg", "H9 ERROR VOICE — a red bold sentence heading the tile ('poll: gh timeout after 20s') and then 'No active sessions.' in mono. An error is a banner row with an icon and a retry, not a headline.\nH10 'The context could not be built: No matching export…' is a build log line shown to the user in the tile."] as const,
        ["Empty Home", "AEmpty", "fx-empty.jpg", "H11 'A context is a directory in your contexts folder holding a tend.context.ts. Write one and it appears here.' — copy explaining the system (your own law). Empty Home should offer the thing to do: 'Add a context' + the picker, and a link to docs."] as const,
        ["Daemon lost", "AError", "fx-error.jpg", "H12 The whole board vanishes behind 'The board could not be loaded.' while the app bar prints the real reason in red mono. Keep the last board dimmed (the 'stale' fixture already does) and put one banner with Retry at the top."] as const
    ],
    [
        ["Settings", "ASettings", "ix-settings.jpg", "D1 A modal for two settings; an inverted black segmented control for Light/Dark; a path field; 'Phone' switch with '● off' printed beside it (the switch already says off); Cancel/Done for choices that apply instantly. Settings should be a page (or a popover) with sections, and appearance a three-way System/Light/Dark."] as const,
        ["Archive drawer", "AArchive", "ix-archive-drawer.jpg", "D2 A floating card top-right with a double title 'History / Archive' and 'Nothing archived.' in mono. Restore is a large outlined danger-toned button on every row (see the live one: uuid titles 'worker:14405972-…'). Archive wants to be a list page with search, grouped by context, restore on hover."] as const,
        ["Rename", "ARename", "ix-rename.jpg", "D3 Rename swaps the whole card for a labelled form ('Session display name' + Save/Cancel). Rename should be inline: the title becomes editable in place, Enter saves, Esc cancels — on the card AND on the stage header."] as const,
        ["Kill refusal", "AKill", "ix-kill.jpg", "D4 Pressing × prints the refusal as a red sentence inside the card and leaves the × highlighted in accent. Kill needs a confirm (it is destructive); refusals are toasts, not card content."] as const,
        ["Add a context", "AAddPicker", "live-add-picker.jpg", "D5 The picker is a plain menu with counts — fine. But the same verb lives in three places: the empty-Home button, the ghost + tab with a '3' badge (a badge on a plus reads as notifications), and the search. One + on the tab row, one palette entry."] as const,
        ["Archive · live", "AArchivedLive", "p2-archive.jpg", "D6 Live archive: 'worker:14405972-45ae-4609-…' titles (the crash-safe slot printed as a name), sess-ids underneath, six identical Restore presses. Titles must be the goal; ids on hover/copy."] as const
    ],
    [
        ["Worker on stage · board + chat", "AWorkerChat", "c-worker-chat.jpg", "S1 THE APP BAR HAS NO VERBS FOR THE STAGED SESSION. Title is static text; the only presses are Home, hide rail, close board. Rename / Archive / Kill / Revive exist only on the Home card — your complaint, confirmed in the a11y tree (button list = Back to Home, Hide the rail, Close board).\nS2 THE RAIL IS HOME SQUEEZED TO 370px — prs switches (Reviewing, Post review radios, Fixing) render inside it; headers truncate to 'PULL REQUEST… 9… DEV-BRI…'. A rail is a navigator: rows only.\nS3 A session with a board opens WITH the board every time, taking 60% of the stage; the chat is crushed to ~700px with no way to size except the separator."] as const,
        ["Chat only", "AChatOnly", "c2-chat-only.jpg", "S4 The chat bones are good (800px column, prose at 17px, folded traces). But there is NO SESSION HEADER: name, machine, branch, model, age, cost live nowhere on the stage. The name sits in the app bar in mono beside a lonely board icon.\nS5 Print line: 'settled  LSP Inactive  🔌 MCP: 4 servers enabled' — pi's footer with an emoji leaking through. Keep state + age; fold extension facts into the ⋯."] as const,
        ["Chat · top of transcript", "AChatTop", "c2-chat-top.jpg", "S6 User turn = grey pill right-aligned (chat-app pattern). Trace rows use three icon families (brain, terminal, file) + mono args at 15px — heavier than the prose they annotate. Traces should be 12px, one muted colour, args truncated to one line; the fork pencil only on hover."] as const,
        ["Tool call open", "AToolOpen", "c2-toolcall-open.jpg", "S7 Opened thinking/tool rows get a left rule and a grey wash — good — but the open row keeps the accent-tinted chevron and the wash is the same as hover, so 'open' and 'hovered' look alike."] as const,
        ["Chat · dark", "AChatDark", "c2-chat-only-dark.jpg", "S8 Dark chat holds up; brass links inside prose (timestamps) compete with bold. Links in prose should be ink + underline; accent reserved for the one primary press."] as const,
        ["Slash menu", "ASlash", "c-composer-slash.jpg", "S9 Every row wears a 'CMD' chip — all of them are commands. Mono names + sans descriptions at two sizes. Drop the chip, one voice, ↑↓ hint at the foot."] as const
    ],
    [
        ["Model menu", "AModelMenu", "c-model-menu.jpg", "S10 The composer chip prints 'Kimi K3 US Modal (litellm)'. The menu is a long mono list under uppercase provider headers with no recents, no default star visible until hover. Chip = short model name; menu = recents first, provider as muted suffix."] as const,
        ["Thinking slider", "AThinking", "c-thinking-popover.jpg", "S11 The slider popover is nice; 'xhigh' as a chip label is pi's word. Show the level as dots (●●●○) on the chip so it reads at a glance."] as const,
        ["Board · fixture", "ABoard", "ix-board.jpg", "B1 The sheet is the same paper as the app; tabs, zoom pill, island and tool strip all float on the same dot grid, so there is no sense of a sheet on a desk. Excalidraw: the canvas IS the page, chrome is small and pinned.\nB2 Esc leaves the stage instead of clearing the selection (fixture) — dangerous while drawing.\nB3 The tab strip ('rollout' archive-icon 'scratch' +) sits inside the sheet at top-left; the archive icon beside the active tab is easy to hit by accident."] as const,
        ["Board · dark", "ABoardDark", "ix-board-dark.jpg", "B4 Dark sheet: strokes in cream, selection in brass — fine. The island's colour dots read well. The tool strip's key letters (V H S R D O A L P T E C) are 8px and unreadable at this density."] as const,
        ["Queued steering", "AQueued", "ix-chat-queued.jpg", "S12 Queued rows (solid = steer, dashed = follow-up) with mono captions 'next tool call' / 'when done' — the captions explain the border style. Put the word IN the row ('steer · next tool call') as a small chip and drop the border grammar."] as const,
        ["Compacted context", "ACompacted", "ix-chat-compacted.jpg", "S13 'show 2 earlier · 2 above' pill + 'compacted context' mono label: two different affordances for one idea. One divider row: '— context compacted · 2 earlier turns —' that opens on click."] as const
    ],
    [
        ["Workers · live", "AWorkers", "live-tab-workers.jpg", "W1 The card prints role ('frontline worker'), two GREEN outlined uppercase chips MONOREPO / MAIN (look like statuses, are facts), and 'LSP Inactive'. It does not print what the worker is doing, its last word, or how long ago. The hand line the fixture designed for is empty live.\nW2 Card heights differ (the 3rd card's action row wrapped) so the grid staggers.\nW3 'New worker' spawns instantly with goal='interactive' — then the card is named 'worker:<uuid>' until the namer runs. Ask for the goal first (a popover), name it from the goal."] as const,
        ["Pull requests · live", "APrs", "live-tab-pull-requests.jpg", "P1 The tile header is a settings bar: DEV-BRIAN · Refresh · [Reviewing ◯ Post review Agent decides Auto post Ask me] · Fixing ◉ — it overflows at half width. Switches belong in a ⋯ popover; the foot line already says 'fixing on'.\nP2 Every tile wears 'NO PROJECT' (same value everywhere = noise) and a status line of 6–9 facts mixing GitHub (ADR gate, changes requested) with Tend's own worker states (watched, failed, returned without reporting after one relaunch, dropped from the queue, DIRTY). ≤3 facts on the line; the rest on the desk.\nP3 Twenty blue bold verbs (Watch/Review/Open) in tile corners. Verbs on hover; blue for the one primary."] as const,
        ["Pull requests · dark", "APrsDark", "p2-ledger-dark.jpg", "P4 Dark ledger: red ✕ + red facts on every Yours tile — the page reads as 'everything is broken'. Red is for what needs YOU; a failing gate you can't fix is amber or muted."] as const,
        ["Desk · working PR", "ADesk3268", "p2-desk-3268.jpg", "P5 The desk is the strongest screen: RUNNING stamp, GitHub ↗, Stop fixing, step ledger CI/Review/Rebase/Land, the lane's conversation, composer. Keep it.\nP6 The first message of the lane is the whole brief (a system-prompt paragraph); fold it as 'brief' the way thinking folds."] as const,
        ["Desk · yours (overflow)", "ADesk3075", "p2-desk-3075.jpg", "P7 BUG — the header fact line runs off the right edge and the GitHub / Watch presses are clipped ('Wat'). Facts must wrap or truncate; presses pin to the header row.\nP8 'Say what you want done on #3075' + a send icon: sending starts a hand (a new session) — nothing says so. Placeholder should say it, and the primary press should be the verb ('Fix')."] as const,
        ["Desk · market PR", "ADeskMarket", "p2-desk-market.jpg", "P9 A market PR's ledger is four empty hollow steps; only 'Review' applies. Show what is known (author, age, CI) and one verb; hide steps that cannot happen from here."] as const
    ],
    [
        ["Planner", "APlanner", "live-tab-planner.jpg", "PL1 'Executable not found in $PATH: \"linear\"' as a red heading above the cards; OUTDATED chip in the header (a pending context version — a dev fact).\nPL2 Every card carries two outlined presses (Plan · Linear ↗) = 2×N buttons; titles in mono wrap to three lines. Rows with the ticket id as a mono prefix, verbs on hover."] as const,
        ["Toolwrights", "AToolwrights", "live-tab-toolwrights.jpg", "T1 'each Toolwright gets its own worktree' / 'worked in place — this is what ~/.config/tend loads' — sentences explaining the system on the bench cards. Chips '47 UNCOMMITTED' '129 AHEAD' in uppercase read as alarms."] as const,
        ["Shells", "AShells", "live-tab-shells.jpg", "SH1 'No shell sessions.' — an empty tile with one primary press. Fine, but every empty context prints a different sentence; one empty-state pattern (icon, one line, the + verb)."] as const,
        ["Workers at 1000px", "AWorkers1000", "w2-workers-1000.jpg", "R1 At 1000px the grid goes to two columns and the ghost + tab wears its '3' badge over the strip. Cards still spend a row on chips + LSP. At this width rows would beat tiles.", 960, 730] as const,
        ["Pull requests at 1000px", "APrs1000", "p2-prs-1000.jpg", "R2 The prs header controls wrap under the tabs; the ledger keeps three columns of truncated titles ('docs(arch): ADR-053 — notification system user-o…'). Container query → rows below ~1100px.", 960, 730] as const,
        ["Workers · dark", "AWorkersDark", "w2-workers-dark.jpg", "W4 Dark workers: green outlined chips glow on every card; the resting card's wash is invisible against the tile. The states should carry the colour, not the facts."] as const
    ],
    [
        ["Multiplexer · drag preview", "ADragPreview", "m-drag-preview.jpg", "M1 Dragging a tab to a tile edge shows a blue wash on the half that will split — the gesture works and feels right. But the carried tab is clipped at the window edge, no drop zones show until you are over one, and there is no other way to split (no button, no ⌘\\, no menu)."] as const,
        ["Multiplexer · three tiles", "ASplit3", "m-split-3.jpg", "M2 After two drops: three tiles, each with its own tab strip, machine pin, + press and (for prs) the settings bar — which now overflows at half width. Tile chrome should shrink with the tile: tabs + one ⋯."] as const,
        ["Multiplexer · dark", "ASplit3Dark", "m-split-3-dark.jpg", "M3 SESSIONS CANNOT SPLIT AT ALL — the stage holds one focus; two workers side by side is impossible, and a worker beside its PR desk too. Stage 2 makes sessions and contexts the same kind of pane content."] as const,
        ["Terminal attachment", "AStagedTerminal", "ix-staged-chat.jpg", "S14 A staged shell (fixture): an empty framed box with 'Tend could not attach this session. Close the window and try again.' at the bottom. Attachment failures need a state in the middle of the pane with Retry."] as const,
        ["Cards with mail (fixture)", "AMail", "fx-mail.jpg", "W5 The fixture's intended card: title · 'review requested' · '4 MESSAGES' chip · hand line 'waiting on your call about the ring offset'. This is the card the live view should print — the pieces exist in the kit; the workers view never fills them."] as const,
        ["Board · drawing (fixture)", "ARect", "b-rect-typed.jpg", "B5 Drawing a rectangle then typing does nothing — a fresh shape has no label until you double-click it (Excalidraw labels on type immediately). The ellipse tool ended selected after 'o' while 'r' was pressed: key hints and tools disagree."] as const
    ]
];
export function audit_page(boards: Board[], notes: Note[]) {
    let y = 0;
    notes.push({
        "id": "brief", "x": 0, "y": -260, "w": 1200, "page": "page-1", "text": "TEND REDESIGN AUDIT — 2026-09-02\nEvery screen below is the real app: the fixture harness (visual.html, mock data) for shell states and the live harness against your running daemon (dev-brian contexts: workers, prs, planner, shells, toolwrights). Both appearances. Under each screen: findings, numbered H (home/shell) · D (dialogs) · S (session) · B (board) · W (workers) · P (prs) · PL/T/SH (other contexts) · R (responsive) · M (multiplexer).\nThis canvas holds what is NOT being built: the audit (this page), Stage 1 clean-up (page 2), the files/editor/browser exploration (page 3) and board-link alternatives B/C (page 4). The build — Stage 2 shell, design system, phone & tablet, board links A — is the HANDOFF canvas: HANDOFF_URL"
    });
    notes.push({
        "id": "verbs", "x": 1280, "y": -260, "w": 1200, "page": "page-1", "text": "WHERE THE VERBS LIVE TODAY (from the a11y tree)\n• Home card: Open · Rename · Archive · Kill (+ Revive when resting) — always visible.\n• Rail row: Open only.\n• App bar on stage: Back to Home · Hide the rail · Close/Open board. No Rename, Archive, Kill, Revive, no split, no 'copy id'.\n• Tab: Close. Tile: + (New worker / Open shell / Send a Toolwright / New plan — most spawn instantly).\n• prs tile: Refresh · Reviewing · Post review · Fixing; tile rows: Watch / Review / Open; desk: GitHub · Stop fixing / Watch / Review · Auto merge.\n• App bar: Search contexts (5 items) · Workspace overview · Reload all contexts · Archive (badge) · Settings.\n• Keyboard: Esc = leave the stage. No ⌘K, no ⌘\\, no ⌘1..9, no j/k.\nMISSING: any verb on the staged session; split for sessions; goal intake for New worker; confirm on Kill; a global jump (sessions + PRs + verbs)."
    });
    notes.push({
        "id": "verbs2", "x": 2560, "y": -260, "w": 1200, "page": "page-1", "text": "DAEMON VERBS vs THE UI (from ui/src/shared-verbs.ts + procedures.ts)\n• One hidden path only: sessions.rename = the card pencil (tend-ui.tsx:2556 → RenameForm); sessions.archive / .kill = card icons (:2564/:2572) or the rail row's quiet hover (:1694/:1702 — no rename, no revive there); sessions.revive = card play + the resting terminal's 'Wake' (Stage.tsx:219); sessions.move = drag a card between regions only (App.tsx:2630) — no menu, no keyboard; sessions.messages/.send (mail) = the card's drawer only, unreachable while staged; host.reload = a bar button that appears only once a version is pending (App.tsx:3600); host.release = a <select> shown only when the machine pin is adrift; contexts.configure = the ★ in the model menu.\n• No UI at all: sessions.spawn (a user cannot start a bare session — only a context's + can), host.activate, host.sync.\n• On the staged session the bar has four controls: ← Home (Esc), rail fold ⌘\\, the name as PLAIN TEXT (App.tsx:3455), board pen. The composer is the real verb surface: Enter · ⇧Enter · ⌘Enter follow-up · Tab queue/cycle thinking · ⌘S stash · Esc abort · / palette · attach · model ★ · thinking · send/stop.\n• Home: the tab's right-click menu has exactly ONE item, Close tab (App.tsx:3098). There is no add-a-context dialog — contexts are directories on disk; the picker only places existing ones. Search jumps to contexts by name, never to sessions or PRs.\nStage 1 puts rename/archive/kill/revive/move/split on the session header ⋯; Stage 2 adds ⌘K for every verb and a per-tab menu."
    });
    for (const row of AUDIT_ROWS) {
        let x = 0;
        let tallest: number = IMG_H;
        for (const item of row) {
            let [title, name, file, note] = item;
            let w = item[4] ?? IMG_W;
            let h = item[5] ?? IMG_H;
            tallest = Math.max(tallest, h);
            img_board(name, file, w, h);
            boards.push({
                "file": `${name}.dc.html`, "title": title, "x": x, "y": y, "w": w, "h": h, "page": "page-1"
            });
            notes.push({
                "id": `n-${name}`, "x": x, "y": y + h + 24, "w": w, "text": note, "page": "page-1"
            });
            x += GAP_X;
        }
        y += tallest + 24 + 240 + 120;
    }
}
export const S1 = [
    ["S1Home.dc.html", "S1 · Home", 0, 0, 1440, 900] as const,
    ["S1HomeDark.dc.html", "S1 · Home dark", 1520, 0, 1440, 900] as const,
    ["S1Session.dc.html", "S1 · Session on stage", 0, 1020, 1440, 900] as const,
    ["S1SessionDark.dc.html", "S1 · Session dark", 1520, 1020, 1440, 900] as const,
    ["S1Desk.dc.html", "S1 · PR desk", 0, 2040, 1440, 900] as const,
    ["S1Kit.dc.html", "S1 · Kit", 1520, 2040, 1100, 1400] as const,
    ["S1KitDark.dc.html", "S1 · Kit dark", 2700, 2040, 1100, 1400] as const
];
export const S1_NOTES = [
    ["s1-what", 3900, 0, 460, "STAGE 1 — CLEAN-UP, SAME LAYOUT\nWhat changed and why:\n• Lines → 9% hairlines; tiles/cards separate by surface value; the accent stops outlining things (H1, H5).\n• One sans (system) at 13–15px; mono only for #ids, machine, branch (H2).\n• Card = title · state dot + word + age · neutral chips · the agent's hand line. Actions on hover: rename · archive · ⋯ (Split right, Move to, Kill) (H3, W1).\n• Tabs = text + underline, counts muted, one + ; machine = muted mono label; context controls behind ⋯ and the foot line (H7, P1).\n• PR ledger = lines: #id · title · ≤3 facts · verb on hover · age. 'No project' gone (P2, P3).\n• App bar: wordmark · one search that jumps (⌘K) · inbox · archive · settings. 'Reload all contexts' moves into ⌘K (H5)."] as const,
    ["s1-session", 3900, 1020, 460, "STAGE 1 — THE STAGE\n• SESSION HEADER on the stage: name (click to rename) · Workers · machine · branch · model · age · state · board · split · ⋯ with Rename / Split / Open board / Move / Copy id / Archive / Kill. Your complaint (S1) closes here: every card verb is also a stage verb.\n• RAIL = navigator: context headers + rows (dot · name · age). No prs switches, no + presses (S2).\n• Traces 12px one colour; user turn a soft block; composer chips 'Kimi K3' + 'xhigh'; print line = state · MCP · LSP (S5, S6, S10).\n• Board opens on request (B in the ⋯), not on every staging (S3)."] as const,
    ["s1-desk", 3900, 2040, 460, "STAGE 1 — THE DESK\n• Header row never overflows: crumb 'Pull requests › #3075', state, GitHub, Watch, split, ⋯ (P7).\n• Facts as chips under the crumb (yours · changes requested · conflict · 1 stacked); the ledger carries the long ones.\n• Composer says what it does ('this starts a hand on the PR') and its primary press is the verb: Fix (P8)."] as const,
    ["s1-q1", 3900, 2400, 460, "q1 ACCENT — keep the royal blue #2653c5 (toned to #3f5fbf here) as Tend's one accent, or go neutral (ink presses, blue only for focus/links)?\nLean: ink primary presses (as drawn), accent only for focus rings, the inbox dot and links. It kills the 'poppy' feel without losing identity; dark keeps brass for the same roles."] as const,
    ["s1-q2", 3900, 2620, 460, "q2 MONO — where does mono survive? (a) ids/branches/machines only (drawn); (b) also session titles (today); (c) nowhere in chrome.\nLean (a)."] as const,
    ["s1-q3", 3900, 2800, 460, "q3 HAND LINE — keep the Caveat 'agent's last word' on cards (drawn) or drop the handwriting entirely for a calmer, Linear-flat look?\nLean keep, one per card, muted; it is the only line that says what the agent is doing."] as const,
    ["s1-q4", 3900, 2980, 460, "q4 KILL — confirm dialog, hold-to-kill, or undo toast? Lean: menu item + one confirm ('Kill Previews V2? The clone is kept.')."] as const,
    ["s1-q5", 3900, 3160, 460, "q5 PR TILES vs LINES — the ledger as lines (drawn) loses the packed-tile grid you ruled in round 4. Lines win at half width and in the rail; tiles win at 1800px+. Both from one row component? Lean lines below ~1100px (container query), tiles above."] as const
];
export const S2 = [
    ["Main.dc.html", "S2 · Shell — two sessions side by side", 0, 0, 1440, 900] as const,
    ["S2ShellDark.dc.html", "S2 · Shell dark", 1520, 0, 1440, 900] as const,
    ["S2Contexts.dc.html", "S2 · Contexts as panes", 0, 1020, 1440, 900] as const,
    ["S2ContextsDark.dc.html", "S2 · Contexts dark", 1520, 1020, 1440, 900] as const,
    ["S2Palette.dc.html", "S2 · ⌘K palette", 0, 2040, 1440, 900] as const,
    ["S2NewWorker.dc.html", "S2 · New worker intake", 1520, 2040, 1440, 900] as const,
    ["S2Drag.dc.html", "S2 · Drag a row → split", 0, 3060, 1440, 900] as const,
    ["S2ContextsMenu.dc.html", "S2 · A context page's ⋯ menu", 0, 7140, 1440, 900] as const,
    ["S2Inbox.dc.html", "S2 · Inbox", 1520, 7140, 1440, 900] as const,
    ["S2InboxDark.dc.html", "S2 · Inbox dark", 0, 8160, 1440, 900] as const,
    ["S2Subagents.dc.html", "S2 · Background workers as subagents in the frontline chat", 0, 6120, 1440, 900] as const,
    ["S2SubagentsDark.dc.html", "S2 · Subagents dark", 1520, 6120, 1440, 900] as const,
    ["S2Board.dc.html", "S2 · Sheet open beside the chat, one session pane", 0, 4080, 1440, 900] as const,
    ["S2BoardDark.dc.html", "S2 · Board dark", 1520, 4080, 1440, 900] as const,
    ["S2BoardWide.dc.html", "S2 · Divider dragged — sheet wide, chat narrow", 0, 5100, 1440, 900] as const,
    ["S2BoardDetached.dc.html", "S2 · Sheet out on another monitor — the dock keeps the tether", 1520, 5100, 1440, 900] as const,
    ["S2BoardWindow.dc.html", "S2 · The detached window", 1520, 8160, 1000, 680] as const
];
export const S2KIT = [
    ["S2Kit.dc.html", "S2 · Design system", 0, 0, 1240, 2560] as const,
    ["S2KitDark.dc.html", "S2 · Design system dark", 1320, 0, 1240, 2560] as const,
    ["OptionsAccent.dc.html", "Ruling · accent — RULED B: indigo light, champagne dark", 0, 2700, 1800, 700] as const,
    ["OptionsFont.dc.html", "Ruling · font — RULED B: Geist", 0, 3540, 2230, 560] as const,
    ["OptionsBrass.dc.html", "Ruling · brass — RULED champagne #d9b477", 0, 4220, 1800, 820] as const
];
export const XPLORE = [
    ["X1Files.dc.html", "X · Files — the agent shows a file", 0, 0, 1440, 900] as const,
    ["X1FilesDark.dc.html", "X · Files dark", 1520, 0, 1440, 900] as const,
    ["X2Diff.dc.html", "X · Editor — a diff to accept or reject", 0, 1020, 1440, 900] as const,
    ["X4BoardCards.dc.html", "X · Board with file + page cards", 1520, 1020, 1440, 900] as const,
    ["X3Browser.dc.html", "X · Browser — a page from the devbox", 0, 2040, 1440, 900] as const,
    ["X3BrowserDark.dc.html", "X · Browser dark", 1520, 2040, 1440, 900] as const
];
export const XPLORE_NOTES = [
    ["x-what", 3040, 0, 460, "EXPLORATION — FILES, AN EDITOR, A BROWSER (design only)\nThe overlap you named is real: 'show me the file' and 'draw me the diagram' are the same act — the agent putting something in front of you, next to the chat. So the board is not special: a session's sheet area holds SHEETS of four kinds — board · file · diff · page — all tethered to the session the way the board is (one sheet toggle in the header, the divider, the dock when detached), all opened by one agent verb (show), all with a selection that rides with the next message (shapes · lines · hunks · a picked element), all pin-able onto a board as a card.\nThe sheet-tabs island (top-left) lists what the session is showing; the + is 'Show…' for you (a file from the worktree, a URL)."] as const,
    ["x-files", 3040, 340, 460, "FILES (X1)\n• A file sheet: worktree tree on the left (collapsible), the file read-only with line numbers, the agent's highlight in the amber voice with a hand label ('pi · this is the race'), your selection in the accent wash with a word island: Ask · Edit · Pin to board · Copy link.\n• The agent's verb is a trace row: show · focus.ts:118-148 · highlight 127-130. The file comes through the daemon from the session's machine (dev-brian), like machines.upload in reverse.\n• The chat chip says what rides along: 'lines 132–140 selected'."] as const,
    ["x-editor", 3040, 640, 460, "EDITOR (X2) — the honest scope\nNot a code editor. Tend's editing surface is the agent's DIFF: hunks on the sheet with Accept · Reject · Ask, the session wearing 'needs you' until every hunk settles, nothing committed before. Typing edits yourself happens by 'Edit' on a selection (a small inline field that becomes an instruction to the agent) or 'Open in editor' (Cursor/VS Code via a deep link). This keeps Tend the desk, not the workbench."] as const,
    ["x-browser", 3040, 900, 460, "BROWSER (X3)\n• A page sheet: address island with back · forward · reload, the machine the page lives on (dev-brian:3000 through the daemon's tunnel — the same door the phone gateway uses), a pick-element tool, pin, open outside.\n• The agent drives it (presence label: 'pi · clicking the deep link now'); you pick an element and it rides with the message as a selector — the same primitive as board shapes and file lines.\n• Use cases: previews of the dashboard on the devbox, the PR on GitHub, docs the agent cites. Not a general browser; no tabs of its own — pages are sheets of the session."] as const,
    ["x-board", 3040, 1180, 460, "BOARD CARDS (X4)\nA file range or a page snapshot pinned on the board is a CARD (like the linked-session card): path + range with the code, or a thumbnail + URL, with dashed links to the shapes it explains. The file card follows the range as the file changes; the page card is a frozen snapshot. Click a card → that sheet opens in the sheet-tabs island. So a diagram can carry its evidence."] as const,
    ["x-q", 3040, 1460, 460, "QUESTIONS\nq-x1 One 'Sheet' primitive with four kinds (drawn) — or keep the board apart and make files/pages a separate 'Show' panel? Lean one primitive: one island, one tether, one selection.\nq-x2 Editor scope: diff-only + Edit-as-instruction (drawn), or real in-place editing (Monaco/CodeMirror) with the agent watching? Lean diff-only first; real editing is a product decision (Tend as an IDE?).\nq-x3 Browser tech: a Tauri webview inside the pane (real DOM, element picking works, localhost via tunnel) vs a screenshot stream from a headless browser on the devbox (works everywhere, no picking). Lean webview + daemon tunnel; screenshots as the fallback for remote-only pages.\nq-x4 Should the agent be able to open sheets without asking (as drawn), or does a 'show' need your press first? Lean: it opens, the sheet-tab flashes, and Esc puts it away.\nq-x5 Where do files live: only the session's worktree (drawn) or any path on the machine? Lean worktree + the paths the agent touched."] as const
];
export const MOBILE = [
    ["M1Pair.dc.html", "Phone · Pair", 0, 0, 390, 844] as const,
    ["M2Home.dc.html", "Phone · Home (the sidebar, as a screen)", 480, 0, 390, 844] as const,
    ["M3Prs.dc.html", "Phone · Pull requests", 960, 0, 390, 844] as const,
    ["M4Session.dc.html", "Phone · Session", 1440, 0, 390, 844] as const,
    ["M5Sheet.dc.html", "Phone · Sheet open, chat as a drawer", 1920, 0, 390, 844] as const,
    ["M6Palette.dc.html", "Phone · Jump to", 2400, 0, 390, 844] as const,
    ["M2HomeDark.dc.html", "Phone · Home dark", 0, 980, 390, 844] as const,
    ["M4SessionDark.dc.html", "Phone · Session dark", 480, 980, 390, 844] as const,
    ["M5SheetDark.dc.html", "Phone · Sheet dark", 960, 980, 390, 844] as const,
    ["T2LandscapeHome.dc.html", "Tablet landscape · two context panes", 0, 1960, 1180, 820] as const,
    ["T1Landscape.dc.html", "Tablet landscape · session, sidebar as a rail", 1280, 1960, 1180, 820] as const,
    ["T3Portrait.dc.html", "Tablet portrait · sheet above the chat", 0, 2920, 820, 1180] as const,
    ["T1LandscapeDark.dc.html", "Tablet landscape dark", 940, 2920, 1180, 820] as const
];
export const LINKS = [
    ["L1Anatomy.dc.html", "Links · anatomy (states, verbs, both directions)", 0, 0, 1080, 740] as const,
    ["L2OpenBeside.dc.html", "Links · A — click opens the worker beside the sheet", 0, 880, 1440, 900] as const,
    ["L2OpenBesideDark.dc.html", "Links · A dark", 1520, 880, 1440, 900] as const,
    ["L3Peek.dc.html", "Links · B — click peeks in place", 0, 1900, 1440, 900] as const,
    ["L4LiveTiles.dc.html", "Links · C — live tiles, the board as a desk", 1520, 1900, 1440, 900] as const
];
export const LINKS_NOTES = [
    ["l-facts", 1160, 0, 460, "BOARD LINKS — what the code says (tend/src, ui/src/boards)\n• A link is exactly one thing: BoardLink = { session } on every shape kind (board-geometry.ts:26). No card, worker-slot or URL targets.\n• Made three ways: the island's Link picker (ui/src/boards/LinkPicker.tsx; the island's Open button is BoardCanvas.tsx:2292), the agent's board.patch link/unlink op (session-boards.ts:557), or at spawn — sessions.spawn { link: {board, shape} } validated before launch and written in the same state-document commit as the session (session-host.ts:1505, :1600). No 'future worker' marker: a shape is linked only once a session exists.\n• The canvas draws a linked box as a CARD (title · session name · dot+word · hand line) from the live snapshot; text/arrows get a glance mark; a session gone from the snapshot greys to 'gone' until a hand unlinks.\n• A link grants authority: a linked session may read and draw on that board (session-boards.ts:200, :225).\n• CLICK ALREADY NAVIGATES: the card is role=link, click → openFocus(home context, session) (BoardCanvas.tsx:1694 → App.tsx:2101). Enter opens the single selected linked shape. BUT it replaces the stage — the board disappears behind the session, which is the 'another flow' you feel. And in a detached board window the click is DEAD: ui/src/DetachedBoardWindow.tsx:225 never passes onOpenSession (bug). Line numbers on this page are approximate pointers."] as const,
    ["l-a", 1160, 560, 460, "A · OPEN BESIDE (lean)\nClick a linked card → the worker's pane opens to the right of the sheet (split), the card wears an accent ring while that pane is open, the opened pane's header wears the link chip (shapes glyph · board › box) that jumps back to the shape. The board never leaves. Enter does the same; ⌘-click opens it as a tab instead. In a detached window the click opens the session in the MAIN window's focused pane (the window keeps belonging to one session)."] as const,
    ["l-b", 1160, 780, 460, "B · PEEK IN PLACE\nClick → a popover on the sheet: the worker's last turns + a one-line composer, 'Open beside' inside. You steer without leaving the drawing. Cheapest to build (ChatPanel in a popover), but a popover over a sheet fights the selection island and the tool strip, and two peeks at once is a mess."] as const,
    ["l-c", 1160, 960, 460, "C · LIVE TILES\nA linked box IS a window on its worker: the transcript runs inside the shape, a steer line at its foot, resize to taste. The board becomes a spatial multiplexer of workers (and the 'desk' metaphor Tend started from). Wildest; expensive (N ChatPanels on a canvas); shapes stop being drawings."] as const,
    ["l-both", 1160, 1140, 460, "BOTH DIRECTIONS + DELEGATE FROM A SHAPE (anatomy sheet)\n• The session header wears a chip 'diagram-proof › rank by project' when the session is linked on a board; clicking it opens the board sheet and selects the shape. The link reads both ways.\n• A NOT-linked shape's island offers Delegate… → the New-worker popover with the goal prefilled from the shape's text; the spawn links at spawn (SpawnLink already exists). Link… keeps today's picker for an existing session.\n• States drawn: working · needs you · resting · gone; hover; selected; ring while open beside; presence label when the agent is editing it."] as const,
    ["l-q", 1160, 1400, 460, "QUESTIONS\nq-l1 Which click? A open beside (lean), B peek, C live tiles — or A with B on long-press/hover?\nq-l2 Both directions: the header chip (drawn) — yes/no?\nq-l3 Delegate from a shape with the goal prefilled (drawn) — yes/no? It makes 'draw the plan, then staff it' one gesture.\nq-l4 Link targets beyond sessions — a PR desk, a file range, a page (page 3's cards)? Lean: keep BoardLink = session; files/pages are CARDS of their own kind, not links.\nq-l5 Fix now regardless: the dead click in the detached window (one prop)."] as const
];
export const MOBILE_NOTES = [
    ["m-what", 2900, 0, 460, "PHONE & TABLET — the same shell, folded by width\n≥1100px desktop: sidebar + N panes, sheet beside the chat (vertical divider).\n700–1100px tablet: landscape = sidebar folds to a 56px icon rail, 1–2 panes, sheet beside the chat; portrait = sidebar is a slide-over (handle top-left), one pane, the sheet stacks ABOVE the chat on a horizontal divider.\n<700px phone: one pane, stack navigation (Home → session), no splits, no detach. The sidebar IS the home screen; the sheet fills the screen and the chat becomes a bottom drawer; Jump to is a full-screen search.\nSame tokens, same pieces (rows, dots, chips, header, composer). Touch: rows 44px, islands 44px, composer 48px."] as const,
    ["m-phone", 2900, 400, 460, "PHONE\n• Pair: code field + Pair, or scan; nothing else on the screen.\n• Home = the sidebar as a list: Jump to · Inbox · sections (icon · name · machine · count · +) · rows (dot · name · sheet glyph if it has one · age · chevron). Today's context cards, uppercase chips and 'Reload all contexts' go.\n• Context page (Pull requests): plates + lines, filter, refresh and ⋯ in the bar.\n• Session: bar = back · name + crumb · state · sheet toggle · ⋯ (the same verbs as the desktop); composer is a pill with attach + send, model/thinking chips under it.\n• Sheet: the toggle fills the screen with the sheet (scaled, pinch to zoom); the chat is a drawer at the bottom — handle, 'N new' chip, selection line, a one-line composer; pull it up for the transcript. A touch tool strip (44px) sits above the drawer. Same tether: the bar is still the session's.\n• Jump to: full-screen search, sections Sessions / Actions, Cancel."] as const,
    ["m-tablet", 2900, 900, 460, "TABLET\n• Landscape: two context panes fit (Workers | Pull requests) with the sidebar open; with a session open the sidebar folds to an icon rail (inbox dot, contexts, ⌘K) and the pane holds sheet + a 340px chat column.\n• Portrait: the sidebar slides over (handle top-left of the pane); the sheet stacks above a 300px chat with a horizontal divider you can drag; the tool strip stays at the sheet's bottom edge.\n• Detach to a window does not exist on tablet or phone — the dock/glyph never appears there."] as const,
    ["m-q", 2900, 1260, 460, "QUESTIONS\nq-m1 Phone Home = the sidebar list (drawn) — or keep a context-cards home and make the list a second level? Lean list: one navigation model on every width.\nq-m2 Phone sheet = full screen + chat drawer (drawn) — or two swipeable pages (chat ⇄ sheet)? Lean drawer: the tether stays visible.\nq-m3 Bottom tab bar (Home · Inbox · Search) vs top-bar icons (drawn)? Lean top icons on phone since Home is one screen deep; revisit if the phone grows more roots.\nq-m4 Tablet portrait: horizontal divider (drawn) vs the phone drawer? Lean divider — the portrait tablet has the height.\nq-m5 Pairing: keep code entry first (drawn) or QR first? Lean code first; QR needs the camera permission dance."] as const
];
export const S2KIT_NOTES = [
    ["kit-what", 2640, 0, 460, "STAGE 2 — DESIGN SYSTEM\nOne sheet, both appearances, every piece the shell is built from. Values are the ones the drawings use (lib.ts S2_LIGHT / S2_DARK), meant to become the @theme tokens of design-system.css and the utilities of tend/ui.\n• Colour by ROLE: paper · paper-deep · surface · card · ink · muted · faint · line 8% · line-strong 14% · accent · green · amber · red (+ washes). Nothing else. Chrome never uses accent for outlines; accent = focus, links, the inbox count, the selection on the sheet.\n• Type: system sans 11–15px; mono 11px for ids/branches/machines/ages; Caveat 15px only for the agent's own words. Eyebrows 11/600 tracked.\n• Radius ladder 4→12 by role; 4px spacing step.\n• One state-dot language across sidebar, tabs, rows, headers and board cards."] as const,
    ["kit-kit", 2640, 420, 460, "WHAT THE KIT EXPORTS (tend/ui, utilities only) — the same list as h9 on page 0\nStateDot · Chip (neutral · amber · red · accent) · Press (primary · quiet · ghost · danger; md 28px · sm 24px) · IconButton · Kbd · Row · SidebarSection · SidebarRow · PaneTabs · SessionHeader · Trace · UserTurn · OptionCard · SubagentRow · Composer (with the print line) · Menu · Palette · Island · ToolStrip · ZoomPill · BoardTabs · Presence · LinkedCard · InboxRow · Banner · Toast · Confirm. Every piece is utilities inline on top of the @theme tokens; contexts import them from tend/ui."] as const,
    ["kit-q1", 2640, 700, 460, "q-k1 FONT — RULED 2026-09-03: Geist (B), embedded as a latin woff2 in every drawing; options below: A system sans · B Geist · C Inter · D IBM Plex Sans. Original question: system sans (SF on Mac) as drawn, or a chosen face (Geist/Söhne-like) for a more Linear feel? Lean system: it is what Cursor and Linear ship on macOS anyway and it costs nothing."] as const,
    ["kit-q2", 2640, 860, 460, "q-k2 ACCENT — RULED 2026-09-03: indigo #5b63c9 light · champagne #d9b477 dark (B, with the brass sheet's champagne); options below: A indigo both · B indigo light / brass dark · C Tend blue light / brass dark · D ink, no hue. Original question: the muted indigo #5b63c9 / #8087e6 drawn here, or carry Tend's blue #2653c5 (light) and brass (dark) into the neutral skin? Lean: keep brass in dark (it is Tend), swap light to the indigo."] as const,
    ["kit-q3", 2640, 1020, 460, "q-k3 DENSITY — rows are 38–42px and presses 28px (Linear-ish). Cursor is denser (32px rows). One density, or a compact switch? Lean one density, no switch."] as const
];
export const S2_NOTES = [
    ["s2-what", 3040, 0, 460, "STAGE 2 — REIMAGINE: ONE MULTIPLEXER\nThe model today: Home (tiles of contexts) → stage (one session) + rail. Two multiplexers that don't meet: contexts split, sessions cannot.\nThe model here: SIDEBAR (navigator: contexts as sections, sessions as rows, Inbox, Home) + STAGE OF PANES. A pane holds TABS; a tab is a session (chat/board/desk) OR a context page (Workers, Pull requests). So a worker beside its PR desk, two workers side by side, Workers list beside a chat — all the same gesture.\nSplit: drag a sidebar row or a tab to a pane edge · ⌘\\ · the ⋯ menu · the palette. Home is just the default pane layout (Workers | Pull requests), remembered per workspace."] as const,
    ["s2-header", 3040, 480, 460, "PANE + SESSION HEADER\n• Pane tab strip: icon · name · state dot · × ; + adds a tab; split and ⋯ at the strip's end.\n• Session header inside the pane: name (inline rename) · crumb line (Workers · dev-brian · monorepo/main · Kimi K3 · 2h) · state · board · ⋯ (Rename, Split right/down, Open board, Move to…, Copy id, Archive, Kill). Every verb, everywhere the session is.\n• The right pane shows a worker that NEEDS YOU: the agent's options are CARDS you press — the card is the answer (no repeated button row; ruled 2026-09-02). The agent's lean wears a small chip."] as const,
    ["s2-contexts", 3040, 1020, 460, "CONTEXTS AS PANES (page's second row)\n• Workers = a list: dot · name · state word · hand line · chips · age · hover verbs (rename, open beside, ⋯). Grouped Live / Resting. 'Group' switches to by-branch or by-machine.\n• Pull requests = the same line grammar with plates; a Filter box in the pane header; Reviewing/Fixing summarised in the subtitle, switched in ⋯. STACKED PRs stay: a parent row folds its stack (chevron · N stacked) and the children print as indented rows with a tree line — the roster grammar you ruled for nested cards.\n• The prs settings bar, NO PROJECT, and the 20 blue verbs are gone; the desk (#3075) is a tab in the same pane."] as const,
    ["s2-palette", 3040, 2040, 460, "⌘K PALETTE\nOne jump for sessions, PRs, plans and verbs. Typed 'split' → Split right / Split down / Move to pane / Open beside <session>. ⌘↵ = open beside. This is where 'Reload all contexts', 'Add a context', 'Restore from archive' live instead of the app bar."] as const,
    ["s2-intake", 3040, 2260, 460, "NEW WORKER INTAKE\n'+ New worker' opens a popover: Goal (becomes the name until the namer speaks) · Repository · Branch (fresh clone / reuse spare) · Model · Where (machine). ⌘↵ starts. No more 'worker:<uuid> · interactive' cards (W3)."] as const,
    ["s2-drag", 3040, 3060, 460, "DRAG TO SPLIT\nA sidebar row carried over a pane edge washes the half it will take and names the drop ('Split right'); over a tab strip it adds a tab. Same gesture for tabs between panes. Keyboard: ⌘\\ split right, ⌘⇧\\ split down, ⌘W close tab, ⌘1…9 focus pane."] as const,
    ["s2-q1", 3040, 3340, 460, "q1 SIDEBAR vs TILES — Stage 2 replaces the Home-of-tiles with a sidebar navigator + panes. Is Home-as-tiles something you want to keep as the default pane layout (drawn: Workers | Pull requests) — or does the sidebar make Home unnecessary?\nLean: keep 'Home' as a remembered pane layout, not a separate mode."] as const,
    ["s2-q2", 3040, 3560, 460, "q2 WARM or NEUTRAL — Stage 2 is drawn on a neutral paper (#f7f7f5 / #151517) with a muted indigo accent, closer to Linear/Cursor. Stage 1 keeps Tend's warm paper + brass dark. Which skin? Lean: neutral light, warm-dark brass is fine — decide by living in both for a day."] as const,
    ["s2-q3", 3040, 3760, 460, "q3 RESOLVED (h2/h10): tab kinds = session · desk · terminal · page (context / Inbox / Archive / Settings). Boards are NOT tabs: a board lives inside its session's pane behind one sheet toggle."] as const,
    ["s2-q4", 3040, 3960, 460, "q4 THE RAIL — gone in Stage 2 (the sidebar is the rail, always). Do you want the sidebar to collapse to icons (⌘B) for a full-width two-pane stage? Lean yes."] as const,
    ["s2-board", 3540, 4080, 460, "THE BOARD IN STAGE 2 — RULED 2026-09-02: board and chat stay together, and no wordy switch\n• The board is the session's SHEET, never a tab of its own. ONE toggle in the session header (the sheet icon, ⌘⇧B) opens it beside the chat inside the same pane; a draggable divider sets how much of each you see (all the way = the chat is a narrow column, drawn). One header, one tab, one name: close the tab and both go; move the tab and both move; nothing to drag into another pane, so the sheet can never drift from its session.\n• The sheet IS the pane: the dot grid lives only inside it; boards tabs, zoom, tool strip and the selection island float as islands and stay small (B1, B3).\n• Selection island in words: count · colour swatches · S M L B · Duplicate · Delete, plus Link… on an unlinked box (Open beside · Relink · Unlink when linked; Delegate… on an unlinked box with text) — the full rule is h4 on page 0. Esc clears the selection, never the pane (B2).\n• Agent presence: a dashed amber outline + a hand label 'pi · rewording the question' on the shape it is editing; the chat prints the same board.patch as a trace row.\n• A linked session is a CARD on the sheet (name · dot+word+age · hand line) — the board-1 primitive.\n• The selection rides with the next message (chip in the chat column); in Board view alone a small composer floats on the sheet."] as const,
    ["s2-detached", 3540, 5100, 460, "DETACHED — the sheet on another monitor (your standing use case)\nKept, with the tether drawn, not written:\n• Drag the sheet out of the app (or ⋯ → Open in a window). The window belongs to exactly ONE session: its title strip wears the session name, machine, state dot and the sheet name; it can never hold another session's sheets. It carries the same narrow chat column, so the second monitor is self-sufficient.\n• In the main window the sheet toggle wears a window glyph and a DOCK at the pane's edge holds the sheet icon; hover says where it is, click brings it back. The sidebar row wears the same glyph. No sentence strip.\n• Closing the window = bring back. Closing the session tab closes its window. Rename/archive/kill flow through — the window follows the session.\nq-b4 Should the window's chat column be there by default (drawn) or collapsed to the dock until you pull it? Lean drawn."] as const,
    ["s2-menus-inbox", 3040, 7140, 460, "CONTEXT ⋯ MENU + INBOX\n• The ⋯ on a context page (and the same menu on its sidebar section, with 'Open page' in place of 'Close tab') holds the context's settings and rare verbs, never row verbs: Workers = Default model (contexts.configure, shown with the current value) · Machine (pin: release / move when adrift) · Reload context (only when a version is pending; wears 'outdated') · Archive all resting · Reveal in Finder (Copy path on a remote machine) · Close tab. Pull requests adds Reviewing · Fixing · Post review (Agent decides / Auto post / Ask me) · Refresh. Values print beside the label in mono.\n• 'By state ▾' on Workers = the grouping menu: state (Live / Resting, default) · branch · machine · none.\n• INBOX (own artboards): everything that needs you or came back — a session's question, a PR needing you, a returned background worker's report, mail a session sent, a failed launch. Unread dot · kind icon · title · what · source crumb · age; hover: mark read · open beside; filters Needs you / All; Mark all read. The sidebar count is the unread count; it replaces the archive badge and the per-card mail drawer."] as const,
    ["s2-subagents", 3040, 6120, 460, "BACKGROUND WORKERS — subagents in the chat, children everywhere else\n• In the frontline chat a delegation prints as a SUBAGENT ROW where it happened: chevron · name · dot+word · age · the child's hand line · Open beside · ⋯. Open it and the child's last turns fold out with their own steer line; a NEEDS-YOU child folds out its option cards so you answer in place; a returned child prints 'returned · summary' and its report folds above. The header wears '3 inside'.\n• In the SIDEBAR and the CONTEXT LISTS a parent folds its children as indented rows with a tree line (chevron · 'N inside'), exactly the stacked-PR grammar: Extract Sprint › rank worker · deadline worker; #3268 › fix lane. Same rows, same dots, same verbs on hover.\n• A child is still a session of its own: its row opens it in a pane like any other; the subagent row is the parent's view of it.\nq-s1 Where does a child live in the sidebar — under its parent only (drawn) or also flat in the section with a '↳ parent' hint? Lean under the parent, flat only in Jump to.\nq-s2 Does the child's whole transcript stream into the parent chat when opened (drawn: last turns), or only its report? Lean last turns + report; the full transcript is one 'Open beside' away."] as const,
    ["s2-board-q", 3540, 4620, 460, "q-b1 RULED: one session pane, one sheet toggle + a divider — a board is never a free tab, and no Chat/Board/Both switch (you: three-option toggles are a patch).\nq-b2 Dropped: with the divider there is no 'board alone' mode, so no floating composer; the chat column just gets narrow.\nq-b3 RESOLVED (h4): key hints print only when a hardware keyboard is present, never on touch.\nq-b5 RESOLVED (h10): two session panes with their sheets open side by side are allowed; nothing auto-collapses — you drag dividers or close a sheet yourself."] as const,
    ["s2-q5", 3040, 4140, 460, "q5 ORDER OF WORK — (a) Stage 1 first, then Stage 2 on top; (b) straight to Stage 2 (the pane model is an app-shell change; the kit changes ride along); (c) Stage 1 kit + Stage 2 shell in one arc.\nLean (b): most Stage 1 fixes are the same components Stage 2 needs, and the pane model is the thing you actually asked for."] as const
];
export const GAPS = [
    ["G1PhoneInbox.dc.html", "Phone · Inbox", 0, 0, 390, 844] as const,
    ["G2PhoneArchive.dc.html", "Phone · Archive", 480, 0, 390, 844] as const,
    ["G3PhoneSettings.dc.html", "Phone · Settings", 960, 0, 390, 844] as const,
    ["G4PhoneDesk.dc.html", "Phone · PR desk", 1440, 0, 390, 844] as const,
    ["G5PhoneContextMenu.dc.html", "Phone · the context ⋯ as a sheet", 1920, 0, 390, 844] as const,
    ["G6PhoneIntake.dc.html", "Phone · the intake as a form", 2400, 0, 390, 844] as const,
    ["G1PhoneInboxDark.dc.html", "Phone · Inbox dark", 0, 980, 390, 844] as const,
    ["G4PhoneDeskDark.dc.html", "Phone · PR desk dark", 480, 980, 390, 844] as const,
    ["G11FrameWords.dc.html", "Frame words — sidebar row · banner · A/B/C per state (ledger 32)", 960, 980, 1240, 980] as const,
    ["G7Terminal.dc.html", "Terminal pane — a tab of kind terminal, the S2 header, the body on paper", 0, 2100, 1440, 900] as const,
    ["G8TerminalLost.dc.html", "Terminal pane — attach failed: the kit Banner + Retry, the scrollback dimmed", 1520, 2100, 1440, 900] as const,
    ["G7TerminalDark.dc.html", "Terminal pane dark", 0, 3120, 1440, 900] as const,
    ["G9Settings.dc.html", "Settings — Appearance · Contexts directory · Phone · Machines · Keyboard (folded)", 1520, 3120, 1440, 900] as const,
    ["G10Keyboard.dc.html", "Settings › Keyboard shortcuts — plates Shell · Session · Sheet · Composer", 0, 4140, 1440, 900] as const,
    ["G12Archive.dc.html", "Archive — rows grouped by context, Restore on hover (the reference)", 1520, 4140, 1440, 900] as const,
    ["G13Desk.dc.html", "PR desk on Stage 2 — S1Desk's structure on the tokens (the reference)", 0, 5160, 1440, 900] as const,
    ["G14Mark.dc.html", "The mark — A leaf + wordmark · B the T is the leaf · C leaf in the rail · D wordmark alone (ledger 173)", 0, 12200, 1100, 820] as const,
    ["G14MarkDark.dc.html", "The mark — dark", 1180, 12200, 1100, 820] as const,
    ["G17MarkHome.dc.html", "The mark as Home — A mark = Inbox entry · B mark = Home = Inbox · C opens Inbox, Home stays · D inert (176)", 0, 15100, 1100, 1180] as const,
    ["G17MarkHomeDark.dc.html", "The mark as Home — dark", 1180, 15100, 1100, 1180] as const,
    ["G18RailLights.dc.html", "Rail + traffic lights — A rail 84 · B lights strip · C as built · D wider top cell (g-q14 ruled, ledger 175)", 0, 16420, 1100, 1400] as const,
    ["G18RailLightsDark.dc.html", "Rail + traffic lights — dark", 1180, 16420, 1100, 1400] as const,
    ["G19HomeJump.dc.html", "Home = Jump to — A mark = the palette page · B mark = Home · C Home = the palette page · D as today", 0, 17940, 1380, 1200] as const,
    ["G19HomeJumpDark.dc.html", "Home = Jump to — dark", 1460, 17940, 1380, 1200] as const,
    ["G20MenuRows.dc.html", "Menu switch + choice rows · the prs ⋯ with verbs only (notes 3)", 0, 19260, 1100, 1260] as const,
    ["G20MenuRowsDark.dc.html", "Menu switch + choice rows — dark", 1180, 19260, 1100, 1260] as const,
    ["G21NavArrows.dc.html", "Back / forward — A in the tab strip · B in the header · C beside the mark · the phone chevron (backlog)", 0, 20640, 1100, 960] as const,
    ["G21NavArrowsDark.dc.html", "Back / forward — dark", 1180, 20640, 1100, 960] as const,
    ["G22SubagentCard.dc.html", "The subagent card G22b — rest · hover · needs you · returned · rows · rest → drag → split (ruling 3)", 0, 21720, 1100, 2180] as const,
    ["G22SubagentCardDark.dc.html", "The subagent card G22b — dark", 1180, 21720, 1100, 2180] as const,
    ["G22cStateEmphasis.dc.html", "State emphasis — a rail · b chip · c tinted ground · d word first (G22c)", 0, 24020, 1100, 1860] as const,
    ["G22cStateEmphasisDark.dc.html", "State emphasis — dark", 1180, 24020, 1100, 1860] as const,
    ["G15SettingsNavA.dc.html", "Settings A — section column + one panel (ledger 174)", 0, 13100, 1440, 900] as const,
    ["G15SettingsPagesB.dc.html", "Settings B — an index of rows, each section a page tab (Settings › Phone beside it)", 1520, 13100, 1440, 900] as const,
    ["G15SettingsRailC.dc.html", "Settings C — one long page, a sticky section rail", 3040, 13100, 1440, 900] as const,
    ["G16PhoneSettingsIndex.dc.html", "Phone Settings A/B — the section list", 0, 14120, 390, 844] as const,
    ["G16PhoneSettingsSection.dc.html", "Phone Settings A/B — one section deep", 480, 14120, 390, 844] as const,
    ["G16PhoneSettingsRail.dc.html", "Phone Settings C — one page, sticky section chips", 960, 14120, 390, 844] as const
];
export const GAPS_NOTES = [["g-what", 0, -300, 1400, "GAP ROUND — 2026-09-03 (h15 on page 0 holds the questions)\nBrian's rule (ledger 8): no screen ships without a drawing in the Stage 2 language. Rows 1–6: the screens the handoff never drew — the phone pages h7 left to the ledger (Inbox · Archive · Settings · PR desk · context ⋯ as a sheet · the intake as a form), the frame words as a decidable sheet, the terminal pane (h8) and its attach failure, Settings and its Keyboard section, and the desktop Archive + desk as the references. Rows 7–12: the screens already BUILT without a drawing (Archive, Settings, desk, the three intakes, empty states, Confirm, Toast, Banner) shot in the harness (visual.html, 1440×900, 2026-09-03) — each with a verdict under it: ✓ holds, or strays and where the corrected drawing is."] as const];
export const REVIEW = [
    ["RArchive", "Built · Archive (harness: state=shell, sidebar foot)", "archive.jpg", "r1 ✓ HOLDS (empty): 50px header · title + '0 archived' · 180px Search · 'Nothing archived' as one muted line. The fixture carries no archived rows, so the rows, plates and hover-Restore are unseen — G12 (row 5) is the reference: plates per context (chevron · 12/500 · mono count), 38px rows (leaf/shapes icon · goal · Restore quiet sm on hover), 'Boards · <session>' groups. Still open: ledger 148 (an unreachable machine empties the page)."] as const,
    ["RSettings", "Built · Settings (harness)", "settings.jpg", "r2 STRAYS → G9 + G10 (rows 4–5): (a) 'Contexts directory' is printed twice — the plate AND PathField's own label (legacy piece); (b) Phone prints '○ off' beside the switch — the switch already says off (the audit's D1, legacy PhoneSettings); the drawn Phone plate = Gateway switch + mono address · Pairing code + New code + QR · device rows with a connected chip and Revoke; (c) Keyboard shortcuts is one flat list with 'Board' twice — drawn grouped in plates Shell · Session · Sheet · Composer, two columns, 28px rows; (d) Appearance offers Light · Dark — drawn with System (ledger 115 a). Sizes that hold: 28px presses, 34px machine rows, mono values."] as const,
    ["RDesk", "Built · PR desk #3075 (harness: state=shell&layout=s2contexts)", "desk.jpg", "r3 MOSTLY HOLDS → G13 (row 6): header crumb · state · GitHub · Watch · split · ⋯ ✓; chips ✓ (conflict on the red wash per h1); 21px title with the mono id ✓; author line ✓; 34px steps ✓. Strays: (a) every step dot is hollow — Review should wear the half (amber) dot while changes are requested; (b) the facts print RED (ADR gate, changes requested) — h5: amber when it is the reason the PR needs you, red only for what is lost; (c) the composer placeholder 'Say what you want done on #3075' vs h3's one rule 'Message…' (S1Desk drew the sentence; h5 says 'the placeholder says what you write') — g-q11; (d) 'Auto merge' label at 40% beside the switch — drawn as the Land step's fact 'auto merge' + the switch; (e) no print line under the composer — drawn (dot · needs you · 28h)."] as const,
    ["RIntakeShells", "Built · Shells intake (Open shell)", "intake-shells.jpg", "r4a HOLDS in shape (420px card · 14px title · 11.5/500 labels · foot ⌘↵ start · Cancel · the verb; ledger 131 a applied). STRAYS in words: the Machine field prints 'the context's machine' — a sentence standing in for a fact; it should name the machine (dev-brian, mono chip) — ledger 96 stands (open-shell takes no input)."] as const,
    ["RIntakePlanner", "Built · Planner intake (New plan)", "intake-planner.jpg", "r4b HOLDS in shape. STRAYS in words: the Title placeholder 'THE-123, or a few words of the title' explains the field — a placeholder is an example, 'THE-123' alone; 'Any project' as the Linear choice ✓ (a value, not a sentence)."] as const,
    ["RIntakeToolwrights", "Built · Toolwrights intake (Send a Toolwright)", "intake-toolwrights.jpg", "r4c HOLDS in shape (Goal 72px · Bench with the wrench icon · Model). STRAYS: Model prints 'default' — the value is the context default's NAME (Kimi K3 · xhigh, as S2NewWorker draws it; ledger 97/105); behind the card the Benches plate prints a skeleton bar forever with count 0 (ledger 147 a)."] as const,
    ["REmptyPlanner", "Built · empty context page (Planner)", "empty-planner.jpg", "r5a ✓ HOLDS: icon 18px faint · one 13px muted line ('No tickets in the cycle') · centred, 40px padding; the + verb stays in the header (ledger 140 — g-q12 asks whether the empty state repeats it)."] as const,
    ["REmptyHome", "Built · empty Home (state=shell-empty)", "empty-home.jpg", "r5b ✓ HOLDS (ledger 38 ruled fine): one primary 'Add a context' press + the docs link, nothing else; the sidebar keeps Jump to · Inbox · Home and the foot."] as const,
    ["RConfirm", "Built · Confirm (Kill)", "confirm.jpg", "r6 ✓ HOLDS: 360px dialog · 14.5/600 title naming the session · 12.5 muted fact 'The clone is kept.' · Cancel quiet + Kill danger (red text, line-strong border, as the kit sheet draws danger) · 22% scrim (token, ledger 16 a) · focus on Cancel · Esc cancels."] as const,
    ["RToast", "Built · Toast (a refusal)", "toast.jpg", "r7 ✓ HOLDS: 32px pill, bottom-centre, red x · the reason, surface + pop shadow. It covers the print line / send circle of the pane under it for 4s — ledger 11 c (top-centre under the tab strip) stays a question, g-q13."] as const,
    ["RBanner", "Built · Banner (daemon lost, state=stale)", "banner-stale.jpg", "r8 STRAYS in words, holds in shape: paper-deep row · red x · sentence · Retry quiet sm ✓, the last board dimmed under it ✓ (h8). The sentence 'Tend lost its local service connection. Retry to reconnect.' — the second half explains the press beside it (h1: no UI text that explains the UI) → 'daemon lost · local' or the first sentence alone. G8 (row 3) draws the same banner for a terminal: 'attach failed · dev-brian' · Retry."] as const
];
export function review_boards(boards: Board[], notes: Note[]) {
    let [x0, y0, step] = [0, 6300, 944] as const;
    for (const [i, [name, title, file, note]] of REVIEW.map((value, index) => [index, value] as const)) {
        if (!existsSync(`img-gaps/${file}`)) {
            console.log(`gap round: no img-gaps/${file} — ${name} skipped (re-shoot with the review script)`);
            continue;
        }
        let x = x0 + i % 2 * 1040;
        let y = y0 + Math.floor(i / 2) * step;
        img_board(name, file, IMG_W, IMG_H);
        boards.push({
            "file": `${name}.dc.html`, "title": title, "x": x, "y": y, "w": IMG_W, "h": IMG_H, "page": "page-5"
        });
        notes.push({
            "id": `n-${name}`, "x": x, "y": y + IMG_H + 24, "w": IMG_W, "text": note, "page": "page-5"
        });
    }
}
export const HANDOFF_URL = "https://claude.ai/code/artifact/dd60949d-42b9-407d-9c32-e2e383a14fa4";
export const AUDIT_URL = existsSync("audit-url.txt") ? readFileSync("audit-url.txt", "utf8").trim() : "(the audit canvas)";
export const LINKS_BUILD = LINKS.filter((l) => (["L1", "L2"] as const).some(prefix => l[0].startsWith(prefix))).map((l) => l);
export const LINKS_ALT = LINKS;
export const LINKS_BUILD_NOTES = LINKS_NOTES.filter((n) => (["l-facts", "l-a", "l-both"] as const).some(item => item === n[0])).map((n) => n);
export const LINKS_ALT_NOTES = LINKS_NOTES;
export function place(boards: Board[], notes: Note[], page: string, arts: readonly Art[], arts_notes: readonly ArtNote[]) {
    for (const [f, title, x, y, w, h] of arts) {
        boards.push({
            "file": f, "title": title, "x": x, "y": y, "w": w, "h": h, "page": page
        });
    }
    for (const [nid, x, y, w, text] of arts_notes) {
        notes.push({
            "id": nid, "x": x, "y": y, "w": w, "text": text.replaceAll("HANDOFF_URL", () => HANDOFF_URL).replaceAll("AUDIT_URL", () => AUDIT_URL), "page": page
        });
    }
}
export function main() {
    let boards: Board[] = [];
    let notes: Note[] = [];
    for (const [nid, x, y, w, text] of HANDOFF) {
        notes.push({
            "id": nid, "x": x, "y": y, "w": w, "text": text.replaceAll("AUDIT_URL", () => AUDIT_URL), "page": "page-0"
        });
    }
    place(boards, notes, "page-1", S2, S2_NOTES);
    place(boards, notes, "page-2", S2KIT, S2KIT_NOTES);
    place(boards, notes, "page-3", MOBILE, MOBILE_NOTES);
    place(boards, notes, "page-4", LINKS_BUILD, LINKS_BUILD_NOTES);
    place(boards, notes, "page-5", GAPS, GAPS_NOTES);
    for (const [nid, x, y, w, text] of GAP_QUESTIONS) {
        notes.push({
            "id": nid, "x": x, "y": y, "w": w, "text": text, "page": "page-5"
        });
    }
    review_boards(boards, notes);
    let canvas = {
        "pages": [
            { "id": "page-0", "name": "0 · Handoff — read me first" },
            { "id": "page-1", "name": "1 · Stage 2 — shell" },
            { "id": "page-2", "name": "2 · Stage 2 — design system" },
            { "id": "page-3", "name": "3 · Phone & tablet" },
            { "id": "page-4", "name": "4 · Board links — A" },
            { "id": "page-5", "name": "5 · Gap round" }
        ], "artboards": boards, "annotations": notes, "launch": { "view": "canvas", "page": "page-0" }
    };
    writeFileSync("canvas.json", JSON.stringify(canvas, null, 1).replace(/[\u007f-\uffff]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`));
    console.log("handoff:", boards.length, "artboards", notes.length, "notes");
    boards = [];
    notes = [];
    audit_page(boards, notes);
    for (const n of notes) {
        n["text"] = n["text"].replaceAll("HANDOFF_URL", () => HANDOFF_URL);
    }
    place(boards, notes, "page-2", S1, S1_NOTES);
    place(boards, notes, "page-3", XPLORE, XPLORE_NOTES);
    place(boards, notes, "page-4", LINKS_ALT, LINKS_ALT_NOTES);
    canvas = {
        "pages": [
            { "id": "page-1", "name": "1 · Audit — the app today" },
            { "id": "page-2", "name": "2 · Stage 1 — clean-up (not built)" },
            { "id": "page-3", "name": "3 · Explore — files, editor, browser (design only)" },
            { "id": "page-4", "name": "4 · Board links — A, B, C (B/C not built)" }
        ], "artboards": boards, "annotations": notes, "launch": { "view": "canvas", "page": "page-1" }
    };
    writeFileSync("canvas-explore.json", JSON.stringify(canvas, null, 1).replace(/[\u007f-\uffff]/g, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`));
    console.log("audit:", boards.length, "artboards", notes.length, "notes");
}
export function generate() {
    main();
}
if (import.meta.main)
    generate();
