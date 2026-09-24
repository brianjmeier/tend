export const meta = {
  name: 'agent-programs',
  description: 'SDK-03 pluggable agent transport, then Claude Code, Codex and OpenCode adapters — each stage a PR with its open questions',
  whenToUse: 'Brian asked for Claude Code, Codex and OpenCode support (2026-09-16). Run after the LD/REL PRs; it stacks PRs off main and never merges.',
  phases: [
    { title: 'Understand', detail: 'the pi coupling in daemon and renderer, and the three programs\' wire protocols' },
    { title: 'Design', detail: 'three transport designs; a t3code partisan, a Tend partisan and a blind judge; one synthesis' },
    { title: 'SDK-03', detail: 'transport contract, fake adapter, generic child owner, pi as the reference, host and renderer cut over' },
    { title: 'Adapters', detail: 'Claude Code first; Codex and OpenCode after, in parallel' },
    { title: 'Report', detail: 'PR links and every open question for the morning' },
  ],
}

/* Decisions already made by Brian, 2026-09-16, restated to every agent verbatim. */
const DECISIONS = `
Decisions from Brian (do not reopen):
- Claude Code is the first non-pi program; Codex second; OpenCode third.
- Agent permission prompts (Claude Code tool approval, Codex approval requests) become Tend
  \`request\` events: a dialog on the card, answered from desktop or phone —
  the same path as pi's ask. The provider owns its permission policy: Tend relays the program's
  own modes and flags, never answers a permission request on its own, and never turns approvals
  off by default. (Brian 2026-09-20, #231 c5753176207, superseding the first wording.)
- Tend's tools reach these agents through the credentialed \`tend\` CLI on PATH plus a shipped
  guidance file, not a new integration. MCP is a later refinement for discovery and schemas.
- t3code (github.com/pingdotgg/t3code, or wherever it lives now) is a worked example to save
  time and decisions, not a norm.
- The rule for time in tests: time is an injected dependency (\`now\`, \`wait\`, or Effect Clock),
  fast-forwarded by the test. No Bun or Jest timer mocks, no patched globals.
- Every PR body lists the open questions and decisions for Brian; nothing is merged by an agent.
- Never push to main. Branches are \`claude/<slug>\`; commit messages end with the attribution
  lines the session reminder gives.
`

const REPO_RULES = `
Read AGENTS.md and docs/rebuild-plan.md before planning. The ticket is
backlog/sdk-generality/issues/03-agent-program-transport.md (the interface it states is the
product requirement); backlog/cli-first-citizen/issues/01-first-non-pi-agent.md is the program
ticket. Gates before any push: bun run check-deps, bun run check-types (core, ui, examples as
touched), bun test on every suite you touched, and no test skipped, disabled or weakened.
`

const base = (args && args.base) || 'main'

// ---------------------------------------------------------------------------
// Understand
// ---------------------------------------------------------------------------
phase('Understand')

const MAP = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    facts: { type: 'array', items: { type: 'object', properties: {
      where: { type: 'string', description: 'file:line or URL' },
      fact: { type: 'string' },
    }, required: ['where', 'fact'] } },
    risks: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'facts', 'risks'],
}

const READERS = [
  { key: 'host', prompt: `Map every place apps/daemon/src/conversations/conversation-host.ts, conversation-state.ts and pi-rpc-client.ts depend on pi's vocabulary: each command sent (prompt, steer, follow_up, abort, get_state, get_entries, get_session_stats, get_commands, get_available_models, get_available_thinking_levels, set_model, set_thinking_level, compact, fork, extension_ui_response, ...), each event name read (agent_start, agent_settled, message_*, tool_execution_*, extension_ui_request, compaction_*, queue_update, set_editor_text ...), the transcript JSONL parse for resting sessions (D5), the probe, and the summary/glance projection. For each, say which Tend verb or UI fact it serves. Output facts with file:line.` },
  { key: 'renderer', prompt: `Map every place packages/renderer/src (chat-session.ts, conversation stream consumers, SessionSurface, option-cards), packages/protocol/src (HAND_STATUS_KEY, FREEFORM_SENTINEL, wire-vocabulary) and packages/kit depend on pi event names or pi-shaped items reaching the renderer over /v1/sessions/<id>/conversation/stream. Note the wire's progress{event} carries raw pi events today. Output facts with file:line.` },
  { key: 'sdk-and-cli', prompt: `Read packages/tend/src/index.ts (AgentProgram, ConversationSpawnDetails, sessions.spawn conversation branch), packages/tend/src/agents.ts (pi()), apps/daemon/src/agents/pi-extension.ts and source.ts (how pi gets the tend tool and skills), apps/cli/src/cli.ts and docs/cli.md (what a shell caller can do with TEND_SOCKET and TEND_SESSION_TOKEN), and the session-host credential sandwich. Say exactly how a non-pi program launched by the daemon would already reach Tend's catalogue through the CLI, and what guidance file it would need. Output facts with file:line.` },
  { key: 'claude-code', prompt: `Using WebFetch on https://code.claude.com/docs/en/headless, https://code.claude.com/docs/en/cli-reference, https://code.claude.com/docs/en/agent-sdk/streaming-output, https://code.claude.com/docs/en/agent-sdk/user-input and https://code.claude.com/docs/en/agent-sdk/typescript, record the exact wire protocol of \`claude -p --output-format stream-json --input-format stream-json --verbose --include-partial-messages\`: every input line shape (user message, control responses), every output line shape (system/init with session_id and capabilities, assistant, user with tool_result, stream_event, result, system/permission_denied, control_request for can_use_tool), how a permission request is answered over stdin, how --resume <session_id> continues, how interrupt works, and which flags conflict with -p. Quote field names verbatim. Also note --bare, --permission-prompt-tool and --append-system-prompt.` },
  { key: 'codex', prompt: `Using WebFetch on https://developers.openai.com/codex/ (CLI, app-server / SDK, exec pages) and https://github.com/openai/codex (docs/ and codex-rs/app-server docs), record the exact wire protocol of \`codex app-server\` (JSON-RPC over stdio: initialize, newConversation/thread start, sendUserMessage/turn, approval requests for commands and patches and how the client answers them, event notifications for agent messages, deltas, tool calls, turn completion, and session resume) and of \`codex exec --json\` as the fallback. Quote method and field names verbatim and say which one Tend should speak.` },
  { key: 'opencode', prompt: `Using WebFetch on https://opencode.ai/docs/ (CLI, server, SDK pages) and https://github.com/sst/opencode (packages/sdk, packages/opencode server routes), record how a program drives OpenCode: \`opencode serve\` HTTP routes and SSE event stream, session create/prompt/abort, permission requests and their replies, the message and part shapes, and whether any stdio/ndjson mode exists (\`opencode run --format json\`?). Say plainly that it needs a second framing beside ndjson-over-stdio if that is so.` },
  { key: 't3code', prompt: `Using WebFetch, find t3code (T3 tools' desktop runner for coding agents — try https://github.com/pingdotgg/t3code and https://t3.gg) and read how it drives Claude Code and Codex: which protocol it speaks to each, how it renders tool calls, approvals and diffs, how it resumes sessions, and how it lets the user pick the agent. Record only what saves Tend time or a decision; it is an example, not a norm.` },
]

const understanding = await parallel(READERS.map(r => () =>
  agent(`${REPO_RULES}\n${DECISIONS}\n\n${r.prompt}\n\nReturn structured facts. Do not edit files.`, { label: `read:${r.key}`, phase: 'Understand', schema: MAP, model: 'sonnet', effort: 'medium' })
    .then(m => ({ key: r.key, ...m }))))
const map = understanding.filter(Boolean)
log(`Understand: ${map.length}/${READERS.length} readers returned`)

const mapText = map.map(m => `## ${m.key}\n${m.summary}\n${m.facts.map(f => `- ${f.where}: ${f.fact}`).join('\n')}\nRisks: ${m.risks.join('; ')}`).join('\n\n')

// ---------------------------------------------------------------------------
// Design — three independent approaches, judged, one synthesis
// ---------------------------------------------------------------------------
phase('Design')

const DESIGN = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    interface: { type: 'string', description: 'TypeScript for AgentProgram, ConversationTransport, ConversationRequest, ConversationEvent as this design would ship them' },
    cutover: { type: 'array', items: { type: 'string' }, description: 'ordered commits, each behavior-preserving with tests green, from today to the daemon having no pi names' },
    renderer: { type: 'string', description: 'what crosses the conversation stream after the change and how the renderer paints it without pi names' },
    history: { type: 'string', description: 'resting-transcript read: child mode or adapter file read, and why' },
    risks: { type: 'array', items: { type: 'string' } },
    openQuestions: { type: 'array', items: { type: 'string' } },
  },
  required: ['title', 'interface', 'cutover', 'renderer', 'history', 'risks', 'openQuestions'],
}

const ANGLES = [
  { key: 'contract-first', angle: 'Start from the interface the ticket states and change the daemon to fit it, whatever that costs; the adapter is pure and the daemon is generic on day one.' },
  { key: 'seam-first', angle: 'Start from the smallest seam that lets a second program stand beside pi with pi unchanged, then widen the seam until the pi names are gone; every commit ships to the daily driver safely.' },
  { key: 'claude-first', angle: 'Design the transport from Claude Code stream-json and pi RPC side by side — the two real protocols — so nothing in the contract is pi-shaped by accident; OpenCode HTTP/SSE is the third data point for framing.' },
]

const designs = await parallel(ANGLES.map(a => () =>
  agent(`${REPO_RULES}\n${DECISIONS}\n\nWhat we know:\n${mapText}\n\nDesign SDK-03 from this angle: ${a.angle}\n\nRespect the ticket's interface as the product requirement; you may propose amendments with reasons. Name the one design choice the ticket leaves open (history: child mode or adapter file read) and choose. Do not edit files.`, { label: `design:${a.key}`, phase: 'Design', schema: DESIGN, model: 'opus', effort: 'high' })))

const JUDGE = {
  type: 'object',
  properties: {
    scores: { type: 'array', items: { type: 'object', properties: {
      title: { type: 'string' }, score: { type: 'number' }, why: { type: 'string' },
    }, required: ['title', 'score', 'why'] } },
    winner: { type: 'string' },
    graft: { type: 'array', items: { type: 'string' }, description: 'ideas from the runners-up the winner should take' },
  },
  required: ['scores', 'winner', 'graft'],
}

const t3 = map.find(m => m.key === 't3code')
const t3Text = t3 ? `${t3.summary}\n${t3.facts.map(f => `- ${f.where}: ${f.fact}`).join('\n')}` : 'no t3code reading available'
const designsText = JSON.stringify(designs.filter(Boolean), null, 2)
const RUBRIC = 'Score each design 0-10 on: no pi names left in daemon or renderer; a second adapter writable from the interface alone; every commit safe on Brian\'s daily driver; Claude Code\'s protocol fits without contortion; OpenCode\'s HTTP/SSE framing has a place; testable with injected time.'
/* Three judges, adversarial by construction (Brian, 2026-09-16): one prefers
   what t3code did, one prefers what our designs did, and one is told nothing
   about provenance and compares blindly. */
const PANEL = [
  { key: 'judge:t3code-partisan', prompt: `You are the advocate for t3code's choices. Here is how t3code drives Claude Code and Codex:\n${t3Text}\n\nHere are three designs for Tend's agent transport:\n${designsText}\n\nArgue for whatever t3code does differently and score the designs down wherever they diverge from t3code without a reason that survives scrutiny. ${RUBRIC} Then say which design wins and what it must take from t3code.` },
  { key: 'judge:tend-partisan', prompt: `You are the advocate for Tend's own designs and its laws (docs/rebuild-plan.md: Tend interprets nothing it is handed; the daemon owns custody; adapters are pure). Here is how t3code drives Claude Code and Codex:\n${t3Text}\n\nHere are three designs for Tend's agent transport:\n${designsText}\n\nArgue for the designs, refute the t3code choices that would break Tend's laws, and concede the ones that would not. ${RUBRIC} Then say which design wins and what it should still take from t3code.` },
  { key: 'judge:blind', prompt: `Two anonymous approaches to driving coding agents (Claude Code, Codex, OpenCode) from a host program are described below; you are not told where either comes from, and you must not guess or care.\n\nApproach ONE:\n${t3Text}\n\nApproach TWO (three variants):\n${designsText}\n\nCompare them on the merits alone. ${RUBRIC} Say what ONE does better than TWO and what TWO does better than ONE, then pick the best variant of TWO and list what it should take from ONE.` },
]
const verdicts = await parallel(PANEL.map(j => () =>
  agent(`${REPO_RULES}\n${DECISIONS}\n\n${j.prompt}`, { label: j.key, phase: 'Design', schema: JUDGE, model: 'opus', effort: 'high' })
    .then(v => ({ judge: j.key, ...v }))))
const judged = await agent(`${REPO_RULES}\n${DECISIONS}\n\nThree judges scored three designs; one was primed for t3code, one for Tend's own designs, one was blind:\n${JSON.stringify(verdicts.filter(Boolean), null, 2)}\n\nDesigns:\n${designsText}\n\nDecide the winner by weighing the blind judge most and treating each partisan's concessions as the strongest evidence. List what to graft from the runners-up and from t3code, with the reason each survives.`, { label: 'judge:decision', phase: 'Design', schema: JUDGE, model: 'opus', effort: 'high' })

const synthesis = await agent(`${REPO_RULES}\n${DECISIONS}\n\nWinning design "${judged.winner}" with grafts ${JSON.stringify(judged.graft)}. All designs:\n${JSON.stringify(designs.filter(Boolean), null, 2)}\n\nWrite the final design to .scratch/agent-programs/design.md on a new branch claude/agent-programs-design off ${base}: the interface as TypeScript, the ordered cut-over commits, what crosses the stream, the history choice, the Claude Code / Codex / OpenCode mapping tables (their frames → ConversationEvent, ConversationRequest → their commands), and the open questions for Brian. Commit and push the branch (no PR). Return the branch name and the design as text.`, { label: 'synthesis', phase: 'Design', model: 'opus', effort: 'high' })
log('Design written')

// ---------------------------------------------------------------------------
// SDK-03 — sequential stages on one branch, each reviewed adversarially
// ---------------------------------------------------------------------------
phase('SDK-03')

const STAGE = {
  type: 'object',
  properties: {
    branch: { type: 'string' }, commits: { type: 'array', items: { type: 'string' } },
    verification: { type: 'string' }, openQuestions: { type: 'array', items: { type: 'string' } },
    blocked: { type: 'string', description: 'empty when done; otherwise what stopped the stage and why' },
  },
  required: ['branch', 'commits', 'verification', 'openQuestions', 'blocked'],
}
const REVIEW = {
  type: 'object',
  properties: {
    findings: { type: 'array', items: { type: 'object', properties: {
      file: { type: 'string' }, line: { type: 'number' }, severity: { type: 'string', enum: ['blocking', 'should-fix', 'nit'] }, what: { type: 'string' },
    }, required: ['file', 'severity', 'what'] } },
  },
  required: ['findings'],
}

const SDK_BRANCH = 'claude/sdk-03-agent-transport'
const SDK_STAGES = [
  { key: 'contract', prompt: `Stage 1 of SDK-03 on branch ${SDK_BRANCH} (create it off ${base}). Add the transport contract to packages/tend (AgentProgram.transport, ConversationRequest, ConversationEvent, ConversationTransport) exactly as the design says; ship fakeAgent() in tend/testing as a pure second transport; add the generic ndjson child owner beside pi-rpc-client.ts (spawn custody, LF-only splitter with the 32 MiB bound, probe from transport.probe, encode/decode, process-group retirement) with its tests on injected time. pi-rpc-client.ts and conversation-host.ts are untouched in this stage. Gates green, commit, push.` },
  { key: 'pi-adapter', prompt: `Stage 2 of SDK-03 on ${SDK_BRANCH}. Make pi() implement ConversationTransport: encode every ConversationRequest the host issues today into pi commands, decode every pi event the host and renderer read today into ConversationEvents (status, item, delta, request, answered, statusLine, chips, described, history, exited), with fixture tests built from real pi RPC lines already in the repo's tests. The host still runs on pi-rpc-client.ts. Gates green, commit, push.` },
  { key: 'host-cutover', prompt: `Stage 3 of SDK-03 on ${SDK_BRANCH}. Cut conversation-host.ts over to the generic child owner and ConversationEvent, following the design's ordered commits: verbs go through transport.encode, events through transport.decode, dialog identity from request events (delete the /ask/i and FREEFORM_SENTINEL name-matching in daemon), the hand line as statusLine (HAND_STATUS_KEY leaves the protocol), history per the design's choice. Delete pi-rpc-client.ts when nothing imports it. The acceptance suite runs the whole conversation surface (spawn, prompt, request/respond, configure, await, transcript, revive, history) against pi() and fakeAgent(). Gates green, commit, push.` },
  { key: 'renderer', prompt: `Stage 4 of SDK-03 on ${SDK_BRANCH}. The conversation stream carries ConversationEvents; packages/renderer's chat-session.ts, SessionSurface and option-cards paint from them with no pi names; kit/design-system/contrast tests green; visual harness states updated. Update docs/rebuild-plan.md §10 with "writing an agent adapter" beside the terminal adapter, with the probe rule, and docs/architecture.md. Gates green, commit, push, then open the PR for ${SDK_BRANCH} against ${base} with every open question from all four stages in the body, ending with the attribution lines.` },
]

const sdkResults = []
for (const stage of SDK_STAGES) {
  const built = await agent(`${REPO_RULES}\n${DECISIONS}\n\nDesign:\n${synthesis}\n\nPrior stages: ${JSON.stringify(sdkResults)}\n\n${stage.prompt}`, { label: `sdk-03:${stage.key}`, phase: 'SDK-03', schema: STAGE })
  if (!built || built.blocked) { log(`SDK-03 ${stage.key} blocked: ${built ? built.blocked : 'agent lost'}`); sdkResults.push(built); break }
  const review = await agent(`${REPO_RULES}\n${DECISIONS}\n\nAdversarially review the newest commits on branch ${built.branch} (${built.commits.join(', ')}) against the design:\n${synthesis}\n\nLook for: pi names surviving where the stage said they go; a wait on a real clock; a test skipped or weakened; the child spawned without its retirement; a public type changed without the ticket's interface saying so; behavior the daily driver would notice. Report findings with file:line. Do not edit.`, { label: `review:${stage.key}`, phase: 'SDK-03', schema: REVIEW, model: 'opus', effort: 'high' })
  const blocking = (review ? review.findings : []).filter(f => f.severity !== 'nit')
  if (blocking.length) {
    const fixed = await agent(`${REPO_RULES}\n${DECISIONS}\n\nOn branch ${built.branch}, fix these review findings, keep gates green, commit and push:\n${JSON.stringify(blocking, null, 2)}\nIf a finding is wrong, say why instead of changing code.`, { label: `fix:${stage.key}`, phase: 'SDK-03', schema: STAGE })
    sdkResults.push({ stage: stage.key, built, review: blocking, fixed })
  } else sdkResults.push({ stage: stage.key, built, review: [] })
  /* One /simplify pass per review stage (Brian, 2026-09-16), after the fixes. */
  const simplified = await agent(`${REPO_RULES}\n${DECISIONS}\n\nOn branch ${built.branch}, run the /simplify skill over the commits this stage added (${built.commits.join(', ')}): reuse, simplification, efficiency and altitude cleanups only, no behavior change. Rerun the affected suites and gates, commit and push. Return what changed.`, { label: `simplify:${stage.key}`, phase: 'SDK-03', schema: STAGE, model: 'sonnet', effort: 'medium' })
  sdkResults[sdkResults.length - 1].simplified = simplified
  log(`SDK-03 ${stage.key}: ${blocking.length} findings, simplified`)
}
const sdkDone = sdkResults.length === SDK_STAGES.length && !sdkResults.some(r => !r || (r.built && r.built.blocked))

// ---------------------------------------------------------------------------
// Adapters — Claude Code first, then Codex and OpenCode in parallel
// ---------------------------------------------------------------------------
phase('Adapters')

const ADAPTERS = [
  { key: 'claude-code', branch: 'claude/agent-claude-code', prompt: `Add claudeCode() to tend/agents: \`claude -p --output-format stream-json --input-format stream-json --verbose --include-partial-messages\` (plus --bare and --append-system-prompt for the shipped guidance file, per the design), resume through its session_id kept under stateDir, permission requests (control_request / can_use_tool) surfaced as ConversationEvent request and answered from ConversationRequest respond, interrupt as abort, system/init as described, the result line as status. Tend's tools reach it through the tend CLI: ship a guidance file naming the commands. Fixture tests from real stream-json lines (record them with the claude binary if present on PATH, else from the docs' shapes, and say which). The acceptance suite runs against it. Document setup in docs/getting-started.md's prerequisites table and a docs/agents/claude-code.md page.` },
  { key: 'codex', branch: 'claude/agent-codex', prompt: `Add codex() to tend/agents speaking \`codex app-server\` JSON-RPC over stdio (or \`codex exec --json\` if the design chose it): thread start and resume, user message, approval requests as request events answered by respond, interrupt as abort, agent message deltas as delta, turn completion as status. If JSON-RPC's framing needs a transport option beyond plain ndjson (content-length headers), add it to ConversationTransport.framing with a test, and say so in the PR. Fixture tests from real lines if the codex binary is on PATH, else from the docs, and say which. Setup page docs/agents/codex.md.` },
  { key: 'opencode', branch: 'claude/agent-opencode', prompt: `Add opencode() to tend/agents. OpenCode is driven over HTTP and SSE (\`opencode serve\`), which is not ndjson over stdio: implement the second framing the design named (the child owner starts the server and the transport speaks HTTP+SSE), or, if the design deferred it, implement the adapter against \`opencode run --format json\` and state the loss (no mid-turn steer, no permission round trip) in the PR as a question. Fixture tests from real output if the opencode binary is on PATH, else from the docs. Setup page docs/agents/opencode.md.` },
]

const adapterResults = []
if (sdkDone) {
  const first = ADAPTERS[0]
  const claude = await agent(`${REPO_RULES}\n${DECISIONS}\n\nDesign:\n${synthesis}\n\nBranch ${first.branch} off ${SDK_BRANCH} (stacked; the PR targets ${SDK_BRANCH}). ${first.prompt} Gates green, commit, push, open the PR with the open questions in the body and the attribution lines.`, { label: `adapter:${first.key}`, phase: 'Adapters', schema: STAGE })
  const claudeReview = claude && !claude.blocked ? await agent(`${REPO_RULES}\n${DECISIONS}\n\nAdversarially review branch ${claude.branch}: the adapter must be pure (no I/O), every wait on injected time, every provider permission request surfaced as a Tend request, none answered by Tend, no Claude names leaking into the daemon, fixtures honest about their provenance, resume through session_id proven. Report file:line. Do not edit.`, { label: `review:${first.key}`, phase: 'Adapters', schema: REVIEW, model: 'opus', effort: 'high' }) : null
  const claudeBlocking = claudeReview ? claudeReview.findings.filter(f => f.severity !== 'nit') : []
  const claudeFixed = claude && !claude.blocked ? await agent(`${REPO_RULES}\n${DECISIONS}\n\nOn branch ${claude.branch}, ${claudeBlocking.length ? `fix these review findings (or say why a finding is wrong):\n${JSON.stringify(claudeBlocking, null, 2)}\nthen ` : ''}run the /simplify skill over the branch's commits, rerun suites and gates, commit and push.`, { label: `fix+simplify:${first.key}`, phase: 'Adapters', schema: STAGE }) : null
  adapterResults.push({ key: first.key, built: claude, review: claudeBlocking, fixed: claudeFixed })
  const rest = await pipeline(ADAPTERS.slice(1),
    a => agent(`${REPO_RULES}\n${DECISIONS}\n\nDesign:\n${synthesis}\n\nThe Claude Code adapter landed on ${first.branch}: ${JSON.stringify(claude)}. Branch ${a.branch} off ${first.branch} (stacked; the PR targets ${first.branch}). ${a.prompt} Gates green, commit, push, open the PR with the open questions in the body and the attribution lines.`, { label: `adapter:${a.key}`, phase: 'Adapters', schema: STAGE, isolation: 'worktree' }),
    (built, a) => built && !built.blocked
      ? agent(`${REPO_RULES}\n${DECISIONS}\n\nAdversarially review branch ${built.branch}: the adapter must be pure (no I/O), every wait on injected time, every provider permission request surfaced as a Tend request, none answered by Tend, no pi or Claude names leaking into the daemon, fixtures honest about their provenance. Report file:line. Do not edit.`, { label: `review:${a.key}`, phase: 'Adapters', schema: REVIEW, model: 'opus', effort: 'high' }).then(review => ({ key: a.key, built, review }))
      : { key: a.key, built, review: null },
    r => r && r.review && r.review.findings.some(f => f.severity !== 'nit')
      ? agent(`${REPO_RULES}\n${DECISIONS}\n\nOn branch ${r.built.branch}, fix these review findings (or say why a finding is wrong), then run the /simplify skill over the branch's commits, rerun suites and gates, commit and push:\n${JSON.stringify(r.review.findings.filter(f => f.severity !== 'nit'), null, 2)}`, { label: `fix+simplify:${r.key}`, phase: 'Adapters', schema: STAGE }).then(fixed => ({ ...r, fixed }))
      : r && r.built && !r.built.blocked
        ? agent(`${REPO_RULES}\n${DECISIONS}\n\nOn branch ${r.built.branch}, run the /simplify skill over the branch's commits, rerun suites and gates, commit and push. Return what changed.`, { label: `simplify:${r.key}`, phase: 'Adapters', schema: STAGE, model: 'sonnet', effort: 'medium' }).then(simplified => ({ ...r, simplified }))
        : r)
  adapterResults.push(...rest.filter(Boolean))
} else {
  log('SDK-03 did not finish; adapters skipped')
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
phase('Report')
const report = await agent(`Write the morning report for Brian as Markdown: one line per PR (branch, title, link, gates run), then every open question from every stage grouped by PR, then what was skipped and why. Inputs:\nDesign branch: claude/agent-programs-design\nSDK-03: ${JSON.stringify(sdkResults)}\nAdapters: ${JSON.stringify(adapterResults)}\nDo not edit files.`, { label: 'report', phase: 'Report', model: 'sonnet', effort: 'low' })
return { sdkDone, sdkResults, adapterResults, report }
