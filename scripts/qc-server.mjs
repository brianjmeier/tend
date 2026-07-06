// Local QC server for the no-build renderer (dev-only, not shipped).
//
// Serves app/ with `Cache-Control: no-store` so the browser never reuses stale
// JS (python http.server only sends Last-Modified, which silently served a
// pre-fix main.js during QC). For `/index.html?mock=1` (or `/?mock=1`) it
// injects a fake-Pi window.__TAURI__ bridge BEFORE the deferred main.js module
// boots, so the terminal-first UI can be exercised end-to-end in a plain browser
// — clicking a session, typing, echo, exit — without the Tauri backend or a real
// Pi PTY. The real index.html is served untouched when mock is absent, so this
// QCs the actual shipped file (no duplicated harness markup to drift).
//
// Run: node scripts/qc-server.mjs [port]   (default 4137)

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "app");
const PORT = Number(process.argv[2]) || 4137;

const TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".ico": "image/x-icon",
	".png": "image/png",
};

// A fake-Pi shell: echoes keystrokes, handles Enter/backspace, answers a few
// commands. Injected as a CLASSIC script so it runs before the deferred main.js.
const MOCK_BRIDGE = `<script>
(() => {
  const SID = "manual-main", TID = "term-1";
  const ESC = String.fromCharCode(27);
  const PROMPT = ESC + "[32m\\u276f " + ESC + "[0m";
  const SHELL_PROMPT = ESC + "[36m~/work/manual-main $ " + ESC + "[0m";
  // A live turn: a fresh lastActivityAt so the board shows the pulsing dot + "active"
  // meta. Regenerated on each read so the mock never ages out of the freshness window.
  const nowIso = () => new Date().toISOString();
  const session = { id: SID, contextId: "working", sessionKey: "manual:main", status: "running", title: "Manual main", branch: "main", workspacePath: "/work/manual-main", activity: "turn", lastActivityAt: nowIso() };
  let monitorStatus = "stopped";
  // Opt-in PR watching (ticket: babysit opt-in): the mock monitor is a
  // github-prs poller in opt-in mode so the Watch PRs picker is demonstrable.
  let watchedPrs = [128];
  const monitor = () => ({
    id: "reviewers-github-prs",
    name: "Reviewers GitHub PRs",
    contextId: "working",
    inboxId: "working-inbox",
    enabled: true,
    pollTool: "github-prs",
    watchedPrs: [...watchedPrs],
    events: { open: 1, pending: 1, deadLetters: 0 },
    scheduler: { monitorId: "reviewers-github-prs", status: monitorStatus, intervalMs: 300000, lastTickAt: "2026-06-30T12:00:00.000Z", nextTickAt: "2026-06-30T12:05:00.000Z", consecutiveFailures: 0, deadLetters: 0, circuit: { state: "closed", consecutiveFailures: 0 } }
  });
  // A deliberately UNHEALTHY monitor so ?mock=1 exercises the health rendering:
  // consecutive failures + a tripped circuit + dead-letters, with a lastError for
  // the hover title. Its scheduler status maps to the "blocked" pill state.
  const unhealthyMonitor = () => ({
    id: "deploy-nightly",
    name: "Nightly Deploy",
    contextId: "working",
    inboxId: "deploy-inbox",
    enabled: true,
    events: { open: 2, pending: 2, deadLetters: 2 },
    scheduler: { monitorId: "deploy-nightly", status: "circuit_open", intervalMs: 600000, lastTickAt: "2026-06-30T11:40:00.000Z", nextTickAt: "2026-06-30T11:50:00.000Z", consecutiveFailures: 3, deadLetters: 2, lastError: "deploy step failed: exit code 1 (ssh: connect to host deploy timed out)", circuit: { state: "open", consecutiveFailures: 3 } }
  });
  // A busy automation context (mirrors a real babysit board): a dozen sessions
  // with long branch names, one with an EMPTY title (must fall back to name/id,
  // not render a bare wrapped branch). Exercises the capped-card session scroll
  // and title/meta truncation.
  // Sessions removed by the board-level ✕ (tend_session_close): stop closes a
  // live one, dismiss archives an ended one — either way the row leaves the board.
  const closedSessionIds = new Set();
  // Board rows moved between contexts by tend_session_move (ticket 001 QC:
  // the spatial surface's drag-a-session gesture must be demonstrable on any
  // row, not just the tracked manual-main session): id -> contextId.
  const movedSessionIds = new Map();
  const busySessions = () => {
    const branches = [
      "brian/the-3603-gc-workspace-admin-rls", "codex/the-3513-spreadsheet-case-name-wrap",
      "codex/the-2425-dashboard-postgrest-removal", "brian/the-3439-document-library-preview-not-able-to-preview-docx",
      "brian/the-3492-stream-viewer-documents", "codex/THE-3446-portfolio-search-zoom",
      "codex/the-3466-case-status-column", "codex/the-3403-comment-reply-count",
      "codex/the-3437-postgrest-lockdown-e2e", "codex/ci-agent-vertex-wif",
      "brian/the-3129-agent-tool-metric-ledger", "brian/commenting-e2e-coverage",
    ];
    // Failure reasons mirror the real dev-brian incident: a cluster of one
    // cause (dead RPC processes), a couple of workspace failures, and one raw
    // OSC-escape leak — the triage rail must fold, sanitize, and expose these.
    const failureReasons = [
      "Recorded Pi RPC process is no longer running.",
      "Recorded Pi RPC process is no longer running.",
      "Recorded Pi RPC process is no longer running.",
      "Recorded Pi RPC process is no longer running.",
      "Recorded Pi RPC process is no longer running.",
      "Workspace refresh failed: hint: Diverging branches, rebase required",
      "\\x1b]777;notify;Pi;Ready for input",
    ];
    return branches.map((branch, i) => ({
      id: "busy-pr-" + (2500 + i),
      contextId: "busy",
      status: i < 2 ? "running" : i < 9 ? "failed" : "waiting",
      title: i === 3 ? "" : "Resolve PR #" + (2500 + i) + " conflicts",
      name: "busy-pr-" + (2500 + i),
      lastError: i >= 2 && i < 9 ? failureReasons[i - 2] : undefined,
      updatedAt: new Date(Date.now() - (i + 1) * 47 * 60000).toISOString(),
      branch: branch,
    })).filter((s) => !closedSessionIds.has(s.id))
      .map((s) => (movedSessionIds.has(s.id) ? { ...s, contextId: movedSessionIds.get(s.id) } : s));
  };
  const rowsIn = (contextId) => busySessions().filter((s) => s.contextId === contextId);
  const boardContexts = () => [
    { id: "busy", name: "Busy Automation", sessions: rowsIn("busy"), monitors: [unhealthyMonitor()], boardSections: [] },
    { id: "working", name: "Working Context", sessions: [...(session.contextId === "working" ? [session] : []), ...rowsIn("working")], monitors: [monitor(), unhealthyMonitor()], boardSections: [], newSession: { input: "branch", defaultBranch: "main", promptField: true, freshToggle: true } },
    { id: "reviewers", name: "Reviewers Context", sessions: [...(session.contextId === "reviewers" ? [session] : []), ...rowsIn("reviewers")], monitors: [],
      boardSections: [
        { config: { id: "needs-review", label: "Needs Review" }, events: [
          { id: "evt-1", inboxId: "review-inbox", status: "pending", payload: { title: "#128 Add retry backoff" }, updatedAt: nowIso() },
          { id: "evt-2", inboxId: "review-inbox", status: "failed", payload: { title: "#131 Flaky CI on windows" }, updatedAt: nowIso() },
          { id: "evt-3", inboxId: "review-inbox", status: "pending", payload: { title: "#140 Docs pass" }, updatedAt: nowIso() },
          { id: "evt-4", inboxId: "review-inbox", status: "pending", payload: { title: "#142 Rename module" }, updatedAt: nowIso() },
        ] },
      ] },
  ];
  const boardSummary = () => ({ contexts: 2, sessions: session.contextId === "working" ? 1 : 1, monitors: 2, runningSchedulers: monitorStatus === "running" ? 1 : 0, backgroundSessions: 1 });
  const history =
    ESC + "[1;36mpi" + ESC + "[0m session " + ESC + "[33mmanual-main" + ESC + "[0m attached  " +
    ESC + "[2m(browser QC mock \\u2014 not a real Pi)" + ESC + "[0m\\r\\n" +
    ESC + "[2mtype anything; this fake shell echoes input. try: help, hello, echo hi, clear" + ESC + "[0m\\r\\n\\r\\n" + PROMPT;
  const shellHistory =
    ESC + "[2mlogin shell in " + ESC + "[0m/work/manual-main " + ESC + "[2m(browser QC mock)" + ESC + "[0m\\r\\n\\r\\n" + SHELL_PROMPT;
  let outputCb = null;
  // Per-terminal echo state so the agent ("term-1") and shell ("shell") streams
  // stay independent — mirrors the (session_id, terminal_id) PTY registry.
  const buffers = {};
  const emit = (terminalId, data) => { if (outputCb) outputCb({ payload: { sessionId: SID, terminalId, event: { type: "output", data } } }); };
  const respond = (raw) => {
    const c = raw.trim();
    if (c === "") return "";
    if (c === "help") return ESC + "[36mcommands:" + ESC + "[0m help, hello, echo <text>, clear\\r\\n";
    if (c === "hello") return "hi \\uD83D\\uDC4B this is a mock Pi session running in a browser\\r\\n";
    if (c === "clear") return ESC + "[2J" + ESC + "[H";
    if (c.startsWith("echo ")) return c.slice(5) + "\\r\\n";
    return ESC + "[2myou typed:" + ESC + "[0m " + c + "\\r\\n";
  };
  const handleWrite = (terminalId, data) => {
    const prompt = terminalId === "shell" ? SHELL_PROMPT : PROMPT;
    let line = buffers[terminalId] || "";
    for (const ch of String(data)) {
      if (ch === "\\r" || ch === "\\n") { emit(terminalId, "\\r\\n"); const out = respond(line); if (out) emit(terminalId, out); emit(terminalId, prompt); line = ""; }
      else if (ch === "\\x7f" || ch === "\\b") { if (line.length) { line = line.slice(0, -1); emit(terminalId, "\\b \\b"); } }
      else { line += ch; emit(terminalId, ch); }
    }
    buffers[terminalId] = line;
  };
  // The attach request carries role (default "pi") + terminalId (default "term-1").
  // role:"shell" opens a distinct login-shell terminal keyed by its own terminalId.
  const attachTerminal = (req) => {
    const isShell = (req && req.role) === "shell";
    const terminalId = (req && req.terminalId) || TID;
    buffers[terminalId] = "";
    return { ok: true, data: { sessionId: SID, terminalId, status: "running", history: isShell ? shellHistory : history } };
  };
  const responses = {
    tend_board_get: () => ({ ok: true, data: { focus: {}, focusedSession: undefined, contexts: boardContexts(), summary: boardSummary(), stateDir: "~/.pi/tend" } }),
    tend_session_close: (req) => {
      const id = req && req.sessionId;
      if (!id) return { ok: false, code: "INVALID_REQUEST", message: "sessionId is required" };
      closedSessionIds.add(id);
      return { ok: true, data: { id, status: req.archive ? "archived" : "closed" } };
    },
    tend_session_enter: () => ({ ok: true, data: { focus: { sessionId: SID }, contexts: boardContexts(), session } }),
    tend_session_terminal_attach: (req) => attachTerminal(req),
    tend_session_terminal_write: (req) => { const tid = (req && req.terminalId) || TID; handleWrite(tid, req && req.data ? req.data : ""); return { ok: true, data: { sessionId: SID, terminalId: tid } }; },
    tend_session_terminal_resize: (req) => ({ ok: true, data: { sessionId: SID, terminalId: (req && req.terminalId) || TID } }),
    tend_session_terminal_close: (req) => { const tid = req && req.terminalId; if (tid) delete buffers[tid]; return { ok: true, data: {} }; },
    tend_session_detach: () => ({ ok: true, data: { focus: {}, contexts: boardContexts() } }),
    tend_session_move: (req) => {
      if (req.sessionId && req.sessionId !== SID) {
        movedSessionIds.set(req.sessionId, req.contextId);
        return { ok: true, data: { sessionId: req.sessionId, toContextId: req.contextId, contexts: boardContexts() } };
      }
      const from = session.contextId; session.contextId = req.contextId;
      return { ok: true, data: { session, fromContextId: from, toContextId: req.contextId, contexts: boardContexts() } };
    },
    tend_monitor_runtime: (req) => {
      if (req.action === "start") monitorStatus = "running";
      if (req.action === "stop") monitorStatus = "stopped";
      if (req.action === "watch") {
        watchedPrs = Array.isArray(req.watchedPrs) ? req.watchedPrs.filter((pr) => Number.isInteger(pr) && pr > 0) : watchedPrs;
        return { ok: true, data: { monitorId: req.monitorId, action: "watch", watchedPrs: [...watchedPrs], via: "recipe" } };
      }
      return { ok: true, data: { monitorId: "reviewers-github-prs", action: req.action, scheduler: monitor().scheduler } };
    },
    tend_list_prs: () => ({ ok: true, data: { prs: [
      { number: 128, title: "Add retry backoff", headRefName: "brian/retry-backoff" },
      { number: 131, title: "Flaky CI on windows", headRefName: "brian/flaky-ci" },
      { number: 140, title: "Docs pass", headRefName: "codex/docs-pass" },
      { number: 142, title: "Rename module", headRefName: "codex/rename-module" },
    ] } }),
    // Journal feed (reimagine slices 4-6): a tiny fixture tail so the feed
    // starts cleanly and the Wire has content. One narration heartbeat + one
    // event-class record; no push events (the poll/snapshot path suffices for QC).
    tend_journal_get: (req) => {
      const records = [
        { v: 1, id: "j_qc_1", ts: new Date(Date.now() - 60000).toISOString(), class: "event", kind: "event_created", actor: { type: "system" }, contextId: "reviewers", eventId: "de_qc_1", data: { type: "needs_review" } },
        { v: 1, id: "j_qc_2", ts: new Date().toISOString(), class: "heartbeat", kind: "narration", actor: { type: "agent", id: SID }, sessionId: SID, contextId: "working", data: { line: "editing tend_terminal.rs \\u00b7 turn 6" } },
      ];
      const end = { segment: 1, offset: 4096 };
      if (req && req.latest) return { ok: true, data: { records: [], cursor: end, hasMore: false } };
      const fromStart = !req || !req.cursor || (req.cursor.segment === 1 && req.cursor.offset < 4096);
      return { ok: true, data: { records: fromStart ? records : [], cursor: end, hasMore: false } };
    },
    tend_journal_subscribe: () => ({ ok: true, data: { eventName: "tend:journal-records", cursor: { segment: 1, offset: 4096 } } }),
  };
  window.__TAURI__ = {
    core: { invoke: async (_cmd, payload) => {
      const req = (payload && payload.request) || {};
      const fn = responses[req.command];
      return fn ? fn(req.request || {}) : { ok: false, code: "QC", message: "(not mocked \\u2014 browser QC)" };
    } },
    event: { listen: async (name, cb) => { if (name === "tend:session-terminal-output") outputCb = cb; return () => { outputCb = null; }; } },
  };
})();
</script>`;

const server = createServer(async (req, res) => {
	const url = new URL(req.url, `http://localhost:${PORT}`);
	let pathname = decodeURIComponent(url.pathname);
	if (pathname === "/") pathname = "/index.html";
	const filePath = path.join(APP_DIR, pathname);
	if (!filePath.startsWith(APP_DIR)) {
		res.writeHead(403).end("forbidden");
		return;
	}
	try {
		let body = await readFile(filePath);
		const ext = path.extname(filePath);
		if (ext === ".html" && url.searchParams.get("mock") === "1") {
			// Cache-bust the renderer assets too: no-store only governs fresh
			// fetches, but a browser tab that cached styles.css/main.js under an
			// earlier server keeps reusing it. A per-load token forces a refetch so
			// QC always reflects the working tree.
			const cb = Date.now();
			body = Buffer.from(
				body
					.toString("utf8")
					.replace('href="./styles.css"', `href="./styles.css?cb=${cb}"`)
					.replace('<script type="module" src="./main.js"></script>', `${MOCK_BRIDGE}\n\t\t<script type="module" src="./main.js?cb=${cb}"></script>`),
			);
		}
		res.writeHead(200, {
			"Content-Type": TYPES[ext] || "application/octet-stream",
			"Cache-Control": "no-store",
		});
		res.end(body);
	} catch {
		res.writeHead(404, { "Cache-Control": "no-store" }).end("not found");
	}
});

server.listen(PORT, () => console.log(`QC server: http://localhost:${PORT}/index.html?mock=1 (mock) | http://localhost:${PORT}/ (real)`));
