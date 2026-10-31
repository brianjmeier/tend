export const meta = {
  name: 'rust-build',
  description: 'Build one step of the Rust rewrite: owners build their clusters test-first, neighbour owners review the edges, the integrator lands on main',
  whenToUse: 'Run once per step of backlog/rust-rewrite/modules.md: args.wave is "0", "tracer", "1", "2", "3" or "4". Run them in order; stop after "0" for Brian to review the SDK contract (C5).',
  phases: [
    { title: 'Plan', detail: 'owners, order and reviewers come from the generated step table; one agent checks which modules are blocked' },
    { title: 'Build', detail: 'each owner builds its cluster test-first in its own worktree' },
    { title: 'Review', detail: 'the closest neighbour owners write failing edge tests from the briefs first, then review the edges' },
    { title: 'Fix', detail: 'the owner takes the reviewers\' tests and findings, at most two rounds' },
    { title: 'Land', detail: 'the integrator rebases, runs every gate and the acceptance crate, pushes to main, one at a time' },
    { title: 'Tracer', detail: 'tracer step only: the integrator runs the slice end to end with real processes' },
  ],
}

const REPO = '/Users/brianmeier/dev/tend'
const PLAN = 'backlog/rust-rewrite/modules.md'
const MODEL = 'opus'
const EFFORT = { mid: 'medium', high: 'high', max: 'max' }
const GATES = ['fmt', 'clippy', 'test', 'boundaries', 'leaks', 'scarfDiff', 'mutants', 'traceability', 'edgeTests']

const RULES = `Standing rules (Brian's, not up for change):
- Work only inside the git worktree you are given; the repo is ${REPO}. Never touch ~/.config/tend, ~/Library/Application Support/dev.michiadas.tend, the installed app, ai-sharing or Brian's setup. No global installs; tools come from the repo's \`mise.toml\`: run every cargo, dx and bun command as \`mise exec -- <command>\` (run \`mise install\` first if a tool is missing).
- Any test that runs a real agent program or model (a real lane, the fixture recorder, a manual lane, the tracer) runs it only on this machine's Claude subscription (Claude Code as signed in; running it with \`--dangerously-skip-permissions\` is fine in a throwaway temp folder outside any repository, on the scenario's scripted prompts only). Never a litellm key, an API key or any other provider credential, and never read or export one. On the devbox, the only model a test may run is DeepSeek at low effort: Pi's fixture recordings are made there that way, from a folder of their own, never changing the devbox's setup. Codex and OpenCode recordings are Brian's to make: their replay tests are a named manual lane until he does.
- The Rust app lives in dioxus/. The TS/Tauri app must keep working: never edit it.
- Plain separate git commands (a guard refuses compound ones). Worktrees share one repo, so never check out a branch by name that another worktree may hold: use \`git switch --detach <sha>\` or create a new branch at a sha. Commit with Conventional Commits and end each message with "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". Never push; only the integrator and the contract lane push, to main.
- Load the rust-skills skill (.claude/skills/rust-skills) before writing Rust, and inject-io-interfaces and test-writing before writing tests. IO is injected; no real clock, network or randomness in tests.
- ${PLAN} is the source of truth: each module's brief (interface, adapters and fakes, Must keep, Test, Must not migrate, Done when), the forks decided and the owner clusters. backlog/rust-rewrite/known-issues.md holds the invariants. If a brief and the code disagree, the brief wins; if a brief is wrong, say so in your hand-back, never silently diverge.
- Your context may be compacted during a long run. After a compaction, before your next edit, re-read your owner ledger, \`git log\` of your branch and the card of the module you are on; trust those over the summary.
- A contract (C1-C9) you need changed is not yours to change: file a contract request in your hand-back.
- Gates, each reported true only if it ran and passed: fmt (cargo fmt --check), clippy (cargo clippy --all-targets -- -D warnings, unwrap_used and expect_used denied outside tests), test (cargo test), boundaries, leaks, scarfDiff (cargo xtask boundaries / leaks / scarf-diff), mutants (cargo mutants on size-L crates, surviving mutants listed; true when not size L), traceability (cargo xtask traceability: run as \`cargo xtask traceability <your modules>\`: every Must keep and Test bullet of your modules maps to a named #[test] and none of your traces is a stray; another owner's orphans are not yours and never fail this gate), edgeTests (cargo xtask edge-tests: every commit since origin/main whose subject starts \`test(edge):\` touches only \`<crate>/tests/edge_from_*.rs\`, and no edge test is ignored). boundaries also fails a third-party crate outside [workspace.dependencies]. No #[ignore] outside a named manual lane.`

const ledger = (k) => `dioxus/owners/${k}.md`

// build-plan:start (generated from backlog/rust-rewrite/build-plan.json; never edit by hand)
const STEPS = {"0":[{"id":"K1","name":"Contracts and acceptance","effort":"max","priority":0,"modules":["C1","C2","C3","C4","C5","C6","C7","C8","C9"],"crates":["crates/tend-link (port half)","crates/tend-programs","crates/tend-repo","crates/tend-sdk","crates/tend-terminal","crates/tend-view (types)","crates/tend-wire (src/gen/","crates/tend-wire (src/next/)","crates/tend-world","fixtures/)","fixtures/templates.json","tend-app/src/catalog/ stubs","tests/acceptance","xtask/"],"reviewers":["K2","K7","K10","K5","K8"],"edges":["K2: the wire and the view contract (C1, C2, C8), whole","K2: C2 -> A2","K2: C8 -> A2","K2: C2 -> A3","K2: C8 -> A3","K2: C2 -> A4","K2: C8 -> A4","K2: C8 -> A5","K2: C1 -> A6","K2: C2 -> A14","K2: C1 -> A18","K2: C1 -> A19","K7: the world, repo and link ports (C3, C7), whole","K7: C7 -> P6","K7: C3 -> D11","K7: C3 -> D15","K7: C7 -> D15","K10: the SDK (C5), whole","K10: C5 -> D3","K10: C5 -> D4","K10: C5 -> D19","K10: C5 -> D28","K5: the program and machine ports (C6), whole","K5: C6 -> P1","K5: C6 -> P2","K5: C6 -> P3","K5: C6 -> P4","K5: C6 -> P5","K5: C6 -> D6","K8: the checks and the acceptance crate (C4, C9), whole"]}],"tracer":[{"id":"K2","name":"App shell and board","effort":"high","priority":0,"modules":["A4"],"crates":["tend-app/src/board/"],"reviewers":[],"edges":[]},{"id":"K3","name":"App regions","effort":"mid","priority":1,"modules":["A10","A11"],"crates":["tend-app/src/catalog/conversation/composer.rs","tend-app/src/catalog/conversation/rows.rs"],"reviewers":[],"edges":[]},{"id":"K5","name":"Programs and models","effort":"high","priority":1,"modules":["P2"],"crates":["adapters/claude-code"],"reviewers":[],"edges":[]},{"id":"K6","name":"Conversations","effort":"high","priority":0,"modules":["D5"],"crates":["crates/tend-turns"],"reviewers":[],"edges":[]},{"id":"K7","name":"Sessions and worktrees","effort":"high","priority":0,"modules":["D11"],"crates":["crates/tend-sessions"],"reviewers":[],"edges":[]},{"id":"K9","name":"Link, serve and helper","effort":"high","priority":1,"modules":["D2","D8"],"crates":["crates/tend-helper (bin)","crates/tend-serve"],"reviewers":[],"edges":[]},{"id":"K10","name":"Runtime, admission and gate","effort":"high","priority":1,"modules":["D3"],"crates":["crates/tend-runtime"],"reviewers":[],"edges":[]}],"1":[{"id":"K2","name":"App shell and board","effort":"high","priority":0,"modules":["A1","A2","A3","A4","A5"],"crates":["assets/","crates/tend-view","src/tokens_test.rs","tend-app/src/board/","tend-app/src/catalog/","tend-app/src/face/","tend-app/tailwind.css"],"reviewers":["K3","K4"],"edges":["K3: A2 -> A8","K3: A3 -> A8","K3: A4 -> A8","K3: A5 -> A8","K3: A2 -> A9","K3: A3 -> A9","K3: A4 -> A9","K3: A3 -> A10","K3: A4 -> A10","K3: A4 -> A11","K3: A3 -> A12","K3: A4 -> A12","K3: A5 -> A12","K3: A4 -> A13","K3: A3 -> A25","K3: A4 -> A25","K3: A5 -> A25","K3: A3 -> A15","K3: A5 -> A15","K3: A3 -> A20","K3: A4 -> A20","K3: A3 -> A21","K3: A4 -> A21","K3: A1 -> A8","K4: A4 -> A22","K4: A4 -> A23"]},{"id":"K4","name":"Native crates, phone and ssh","effort":"mid","priority":1,"modules":["N1","N2","N3","N4","P7"],"crates":["adapters/ssh-iap","crates/tend-attach","crates/tend-line","crates/tend-supervise","crates/tend-update"],"reviewers":["K9","K2"],"edges":["K9: N2 -> D17","K9: P7 -> D10","K9: D2 -> N1","K9: N2 -> D17","K2: N1 -> A6"]},{"id":"K5","name":"Programs and models","effort":"high","priority":1,"modules":["P1","P2","P3","P4","P5","D6"],"crates":["adapters/claude-code","adapters/codex","adapters/opencode","adapters/pi","adapters/zellij","crates/tend-models"],"reviewers":["K6","K7"],"edges":["K6: P1 -> D5","K6: P2 -> D5","K6: P3 -> D5","K6: P4 -> D5","K7: D6 -> D11","K7: P5 -> D11"]},{"id":"K6","name":"Conversations","effort":"high","priority":0,"modules":["D5"],"crates":["crates/tend-turns"],"reviewers":["K5","K3"],"edges":["K5: P1 -> D5","K5: P2 -> D5","K5: P3 -> D5","K5: P4 -> D5","K3: D5 -> A10","K3: D5 -> A11"]},{"id":"K7","name":"Sessions and worktrees","effort":"high","priority":0,"modules":["D15","P6"],"crates":["adapters/git","crates/tend-worktrees"],"reviewers":["K10","K12"],"edges":["K10: P6 -> D3","K12: D15 -> T13"]},{"id":"K8","name":"State, boot and handover","effort":"high","priority":0,"modules":["D1","D7"],"crates":["crates/tend-diagnostics","crates/tend-state"],"reviewers":["K11","K3"],"edges":["K11: D1 -> D13","K11: D1 -> D14","K11: D1 -> D33","K3: D7 -> A8"]},{"id":"K9","name":"Link, serve and helper","effort":"high","priority":1,"modules":["D2","D8","D10"],"crates":["crates/tend-helper (bin)","crates/tend-link (actor)","crates/tend-serve"],"reviewers":["K4","K6"],"edges":["K4: P7 -> D10","K4: D2 -> N1","K6: D10 -> D26","K6: D10 -> D27"]},{"id":"K10","name":"Runtime, admission and gate","effort":"high","priority":1,"modules":["D3","D4","D19","D28"],"crates":["crates/tend-admission","crates/tend-gate","crates/tend-registry","crates/tend-runtime"],"reviewers":["K13","K12"],"edges":["K13: S17 -> D28","K13: T11 -> D3","K13: T12 -> D3","K13: T1 -> D3","K13: T8 -> D3","K13: T10 -> D3","K13: T14 -> D3","K12: T2 -> D3","K12: T3 -> D3","K12: T5 -> D3","K12: T6 -> D3","K12: T7 -> D3","K12: T13 -> D3"]},{"id":"K12","name":"PR work","effort":"mid","priority":1,"modules":["T2","T5","T6","T7","T13"],"crates":["tools/github","tools/plan","tools/push","tools/tickets","tools/unblock"],"reviewers":["K10","K3"],"edges":["K10: T2 -> D3","K10: T5 -> D3","K10: T6 -> D3","K10: T7 -> D3","K10: T13 -> D3","K3: T6 -> A15"]},{"id":"K13","name":"Pantry, Tunnels, Safety, Upkeep and Home","effort":"high","priority":1,"modules":["T1","T8","T10","T11","T12","T14","S19"],"crates":["scarves/upkeep","tools/databases","tools/hours","tools/overseer","tools/safety-rules","tools/tunnels","tools/verdicts"],"reviewers":["K10","K12"],"edges":["K10: T11 -> D3","K10: T12 -> D3","K10: T1 -> D3","K10: T8 -> D3","K10: T10 -> D3","K10: T14 -> D3","K12: T1 -> S6","K12: T8 -> S8","K12: T10 -> S8"]}],"2":[{"id":"K2","name":"App shell and board","effort":"high","priority":1,"modules":["A6","A14"],"crates":["tend-app/src/catalog/page.rs","tend-app/src/desktop/{shell,daemon}.rs"],"reviewers":["K4","K9"],"edges":["K4: N1 -> A6","K9: D2 -> A6"]},{"id":"K3","name":"App regions","effort":"mid","priority":1,"modules":["A8","A9","A10","A11","A12","A13","A15","A25"],"crates":["tend-app/src/catalog/conversation/composer.rs","tend-app/src/catalog/conversation/rows.rs","tend-app/src/catalog/desk.rs","tend-app/src/catalog/grid.rs","tend-app/src/catalog/workflow.rs","tend-app/src/catalog/{ask,time_left,asks_region}.rs","tend-app/src/catalog/{garden_card,code_tendies,standup,health}.rs","tend-app/src/catalog/{header,code_tendy}.rs"],"reviewers":["K2","K6"],"edges":["K2: A2 -> A8","K2: A3 -> A8","K2: A4 -> A8","K2: A5 -> A8","K2: A2 -> A9","K2: A3 -> A9","K2: A4 -> A9","K2: A3 -> A10","K2: A4 -> A10","K2: A4 -> A11","K2: A3 -> A12","K2: A4 -> A12","K2: A5 -> A12","K2: A4 -> A13","K2: A3 -> A25","K2: A4 -> A25","K2: A5 -> A25","K2: A3 -> A15","K2: A5 -> A15","K2: A1 -> A8","K6: D27 -> A9","K6: D5 -> A10","K6: D5 -> A11"]},{"id":"K4","name":"Native crates, phone and ssh","effort":"mid","priority":1,"modules":["A16"],"crates":["tend-app/src/desktop/updater.rs"],"reviewers":["K8"],"edges":["K8: D34 -> A16"]},{"id":"K6","name":"Conversations","effort":"high","priority":1,"modules":["D26"],"crates":["crates/tend-mail"],"reviewers":["K7","K8"],"edges":["K7: D11 -> D26","K8: D26 -> D32"]},{"id":"K7","name":"Sessions and worktrees","effort":"high","priority":0,"modules":["D11"],"crates":["crates/tend-sessions"],"reviewers":["K6","K12"],"edges":["K6: D11 -> D23","K6: D11 -> D27","K6: D5 -> D11","K6: D11 -> D26","K12: S8 -> D11","K12: S9 -> D11","K12: S10 -> D11","K12: S11 -> D11"]},{"id":"K8","name":"State, boot and handover","effort":"high","priority":1,"modules":["D34"],"crates":["crates/tend-handover"],"reviewers":["K4","K9"],"edges":["K4: D34 -> A16","K4: N3 -> D34","K9: D2 -> D34"]},{"id":"K9","name":"Link, serve and helper","effort":"high","priority":1,"modules":["D16","D17"],"crates":["crates/tend-machines","crates/tend-phone"],"reviewers":["K4","K3"],"edges":["K4: N2 -> D17","K4: D17 -> A22","K4: D17 -> A23","K4: N2 -> D17","K3: D16 -> A21"]},{"id":"K11","name":"Gardens, boards and workflows","effort":"high","priority":1,"modules":["D13","D14","D30"],"crates":["crates/tend-isolate","crates/tend-settings","crates/tend-templates"],"reviewers":["K8","K3"],"edges":["K8: D1 -> D13","K8: D1 -> D14","K3: D13 -> A20"]},{"id":"K12","name":"PR work","effort":"mid","priority":1,"modules":["T3","S2","S11"],"crates":["scarves/plan","scarves/spec-writer","tools/pr"],"reviewers":["K7","K10"],"edges":["K7: S11 -> D11","K10: T3 -> D3"]},{"id":"K13","name":"Pantry, Tunnels, Safety, Upkeep and Home","effort":"high","priority":1,"modules":["S13","S15","S17","S18","S20"],"crates":["scarves/home","scarves/pantry","scarves/safety-gate","scarves/safety-reviewer","scarves/tunnels"],"reviewers":["K7","K10"],"edges":["K7: S13 -> D24","K7: S15 -> D24","K7: S18 -> D11","K7: S20 -> D11","K10: S17 -> D28"]}],"3":[{"id":"K2","name":"App shell and board","effort":"high","priority":1,"modules":["A18","A19","A24"],"crates":["tend-app/src/catalog/comments/","tend-app/src/palette/","tend-app/src/windows/"],"reviewers":["K11","K4"],"edges":["K11: D31 -> A18","K11: D21 -> A19","K4: A24 -> A23"]},{"id":"K3","name":"App regions","effort":"mid","priority":1,"modules":["A17","A20","A21"],"crates":["tend-app/src/catalog/settings/{agents,models,accounts,secrets,appearance}.rs","tend-app/src/catalog/settings/{machines,updates,storage}.rs","tend-app/src/catalog/terminal.rs"],"reviewers":["K2","K4"],"edges":["K2: A3 -> A20","K2: A4 -> A20","K2: A3 -> A21","K2: A4 -> A21","K4: N4 -> A17"]},{"id":"K4","name":"Native crates, phone and ssh","effort":"mid","priority":1,"modules":["A22","A23"],"crates":["tend-app/src/mobile/","tend-app/src/pairing/"],"reviewers":["K2","K9"],"edges":["K2: A4 -> A22","K2: A4 -> A23","K2: A24 -> A23","K9: D17 -> A22","K9: D17 -> A23"]},{"id":"K6","name":"Conversations","effort":"high","priority":1,"modules":["D23","D27"],"crates":["crates/tend-asks","crates/tend-monitors"],"reviewers":["K7","K3"],"edges":["K7: D11 -> D23","K7: D11 -> D27","K3: D27 -> A9"]},{"id":"K7","name":"Sessions and worktrees","effort":"high","priority":0,"modules":["D24","D29"],"crates":["crates/tend-files","crates/tend-tendies"],"reviewers":["K3","K10"],"edges":["K3: D24 -> A8","K3: D29 -> A13","K10: D3 -> D24","K10: D4 -> D24"]},{"id":"K11","name":"Gardens, boards and workflows","effort":"high","priority":1,"modules":["D20","D21","D33"],"crates":["crates/tend-boards","crates/tend-gardens","crates/tend-workflows"],"reviewers":["K2","K7"],"edges":["K2: D21 -> A14","K2: D21 -> A19","K7: D11 -> D20","K7: D11 -> D21"]},{"id":"K12","name":"PR work","effort":"mid","priority":1,"modules":["S3","S6","S8","S9","S10"],"crates":["scarves/builder","scarves/github","scarves/lander","scarves/reviewer","scarves/scout"],"reviewers":["K7","K13"],"edges":["K7: S3 -> D24","K7: S6 -> D24","K7: S8 -> D11","K7: S9 -> D11","K7: S10 -> D11","K13: T1 -> S6","K13: T8 -> S8","K13: T10 -> S8"]}],"4":[{"id":"K8","name":"State, boot and handover","effort":"high","priority":0,"modules":["D32"],"crates":["crates/tend-boot"],"reviewers":["K6","K7"],"edges":["K6: D5 -> D32","K6: D26 -> D32","K7: D11 -> D32","K7: D24 -> D32"]},{"id":"K11","name":"Gardens, boards and workflows","effort":"high","priority":1,"modules":["D31"],"crates":["crates/tend-comments"],"reviewers":["K6","K2"],"edges":["K6: D26 -> D31","K6: D27 -> D31","K2: D31 -> A18"]}]}
// build-plan:end

const GATES_SCHEMA = { type: 'object', properties: Object.fromEntries(GATES.map((g) => [g, { type: 'boolean' }])), required: GATES }

const BLOCKED_SCHEMA = {
  type: 'object',
  properties: {
    blocked: {
      type: 'array',
      items: { type: 'object', properties: { module: { type: 'string' }, waitsOn: { type: 'string' } }, required: ['module', 'waitsOn'] },
    },
  },
  required: ['blocked'],
}

const BUILD_SCHEMA = {
  type: 'object',
  properties: {
    head: { type: 'string' },
    modules: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          done: { type: 'boolean' },
          gates: GATES_SCHEMA,
          untraced: { type: 'array', items: { type: 'string' } },
          failures: { type: 'array', items: { type: 'object', properties: { gate: { type: 'string' }, output: { type: 'string' } }, required: ['gate', 'output'] } },
        },
        required: ['id', 'done', 'gates', 'untraced', 'failures'],
      },
    },
    contractRequests: { type: 'array', items: { type: 'string' } },
    handback: { type: 'string' },
  },
  required: ['head', 'modules', 'contractRequests', 'handback'],
}

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['approve', 'changes'] },
    testsBranch: { type: 'string' },
    testsCommit: { type: 'string' },
    ledgerCommit: { type: 'string' },
    edgeTests: { type: 'boolean' },
    findings: {
      type: 'array',
      items: { type: 'object', properties: { module: { type: 'string' }, edge: { type: 'string' }, problem: { type: 'string' }, test: { type: 'string' } }, required: ['module', 'edge', 'problem', 'test'] },
    },
    contractRequests: { type: 'array', items: { type: 'string' } },
  },
  required: ['verdict', 'testsBranch', 'testsCommit', 'ledgerCommit', 'edgeTests', 'findings', 'contractRequests'],
}

const LAND_SCHEMA = {
  type: 'object',
  properties: { landed: { type: 'boolean' }, mainHead: { type: 'string' }, failure: { type: 'string' }, acceptance: { type: 'string' } },
  required: ['landed', 'mainHead', 'failure', 'acceptance'],
}

const CONTRACT_SCHEMA = {
  type: 'object',
  properties: { landed: { type: 'array', items: { type: 'string' } }, refused: { type: 'array', items: { type: 'string' } }, mainHead: { type: 'string' } },
  required: ['landed', 'refused', 'mainHead'],
}

const TRACER_SCHEMA = {
  type: 'object',
  properties: { worked: { type: 'boolean' }, steps: { type: 'array', items: { type: 'string' } }, findings: { type: 'array', items: { type: 'string' } } },
  required: ['worked', 'steps', 'findings'],
}

const wave = String(args?.wave ?? '')
if (!['0', 'tracer', '1', '2', '3', '4'].includes(wave)) throw new Error('args.wave must be "0", "tracer", "1", "2", "3" or "4"')
const tracer = wave === 'tracer'

const branchOf = (k) => `rust/w${wave}/${k}`
const reviewBranchOf = (k, r) => `rust/w${wave}/${k}-edge-${r}`
const landBranchOf = (k, n) => `rust/w${wave}/${k}-land-${n}`

let mainLock = Promise.resolve()
const onMain = (fn) => {
  const run = mainLock.then(fn)
  mainLock = run.catch(() => null)
  return run
}
const contractsLanded = []
const contractNews = () => contractsLanded.length
  ? `Contract changes landed on main during this step, newest last: ${JSON.stringify(contractsLanded)}. Rebase onto origin/main and build against them.`
  : ''

phase('Plan')
const step = STEPS[wave]
const stepModules = step.flatMap((o) => o.modules)
const { blocked } = await agent(
  `${RULES}

You check which modules of step "${wave}" cannot start yet. The step's modules: ${stepModules.join(', ')}. Read their cards in ${PLAN} for their dependencies, and backlog/rust-rewrite/issues/00-spikes.md.
A dependency that is itself one of this step's modules never blocks: its owner builds the step in dependency order. A module is blocked when a dependency outside this step is not on main yet (\`git fetch origin\`, \`git log origin/main\` and dioxus/ for the crates), and P1-P4 are blocked while spike 7 (blocking hooks and tools/list_changed per program) has no result in 00-spikes.md. Hand back only the blocked ones, each with what it waits on.`,
  { label: `plan:${wave}`, phase: 'Plan', schema: BLOCKED_SCHEMA, model: MODEL, effort: 'medium' },
)
const isBlocked = new Set(blocked.map((b) => b.module))
const owners = step
  .map((o) => {
    const modules = o.modules.filter((m) => !isBlocked.has(m))
    const touches = (e) => modules.some((m) => new RegExp(`\\b${m}\\b`).test(e))
    const reviewers = o.reviewers.filter((r) => o.edges.some((e) => e.startsWith(`${r}:`) && touches(e)))
    return { ...o, modules, reviewers, edges: o.edges.filter((e) => reviewers.some((r) => e.startsWith(`${r}:`))) }
  })
  .filter((o) => o.modules.length && (!args?.owners || args.owners.includes(o.id)))
  .sort((a, b) => a.priority - b.priority)
log(`step ${wave}: ${owners.length} owners; blocked: ${blocked.map((b) => `${b.module} (${b.waitsOn})`).join(', ') || 'none'}`)
if (!owners.length) return { wave, landed: [], notLanded: [], needsBrian: [], blocked }

const EFFORT_OF = Object.fromEntries(Object.values(STEPS).flat().map((o) => [o.id, o.effort]))
const effortOf = (k) => EFFORT[EFFORT_OF[k]]
const incomplete = (built) => built.modules.filter((m) => !m.done || m.untraced.length || GATES.some((g) => !m.gates[g]))

const buildPrompt = (o, extra) => `${RULES}

You are owner ${o.id} (${o.name}) of the Rust rewrite, building step "${wave}". You own these modules for the whole build; this step you build: ${o.modules.join(', ')}.
Your memory across steps is ${ledger(o.id)}: read it first (and your reviewers' ledgers: ${o.reviewers.map(ledger).join(', ') || 'none'}), and after each module's commit append to yours what you built, the interfaces you agreed with neighbours, and what is still open, committing it with the module.

Load the rust-skills, ponytail, simplify and leanness-review skills before writing code: idiomatic Rust, the smallest change that fully satisfies the card (ponytail), nothing the card does not ask for, and a simplify pass over each module before its commit.

1. \`git fetch origin\`. Work on branch ${branchOf(o.id)}: if it exists, \`git switch --detach\` to its tip and \`git branch -f\` it as you commit; otherwise create it at origin/main.
2. For each module in order: read its card in ${PLAN} and the known-issues it names. Write the failing tests first (every Must keep and Test bullet becomes a named test; every Must not migrate line becomes a test that would catch it), then the code, until the module's Done when holds.
3. Run every gate per module; commit as you go on ${branchOf(o.id)}.
${args?.notes?.[o.id] ?? ''}
${extra ?? ''}
${contractNews()}
Hand back: head sha of ${branchOf(o.id)}, per module done / gates / untraced / failures (each failing gate with the decisive lines of its output), contractRequests (one paragraph each, for K1), and a short handback naming any brief you think is wrong.`

const edgesOf = (o, r) => o.edges.filter((e) => e.startsWith(`${r}:`)).map((e) => e.slice(r.length + 1).trim()).join('; ')

const reviewPrompt = (o, r, built, recheck) => `${RULES}

Before you start, load the rust-skills skill (.claude/skills/rust-skills) and the simplify and leanness-review skills. Review with all three: idiomatic Rust per rust-skills, and the leanest code that does the job. Over-built code across the edge (an abstraction, option or layer nothing needs, code the repo, a workspace crate or std already has) is a finding like any other, with the simpler shape named.

You are owner ${r}, reviewing your neighbour ${o.id} (${o.name}) on step "${wave}". You build the modules on the other side of these edges, so you must live with this interface: ${edgesOf(o, r)}.
Their modules: ${o.modules.join(', ')}; their crates: ${o.crates.join(', ')}; their head: ${built.head}. Read both ledgers, ${ledger(r)} and ${ledger(o.id)}, for interfaces already agreed.

${recheck
  ? `This is the one recheck after the peer reviews, for every reviewer who asked for changes, yours included: ${recheck.map((v) => `${v.by} (edges ${edgesOf(o, v.by)}; tests ${v.testsCommit}): ${JSON.stringify(v.findings)}`).join(' | ')}. \`git switch --detach ${built.head}\`. Confirm each finding is fixed and every edge test from those commits passes there. Then re-read each edge a finding names, on either reviewer's side, for a fix that passes its test but moves a responsibility to the wrong module. Return your own review's testsBranch, testsCommit and edgeTests.`
  : `1. BEFORE reading their implementation: \`git switch --detach ${built.head}\`, then \`git switch -c ${reviewBranchOf(o.id, r)}\`. Write failing edge tests from the briefs alone, in ${o.crates.map((c) => `${c}/tests/edge_from_${r}.rs`).join(' or ')}, using only the signatures on their module cards: what your side needs from theirs (interface, behaviour, errors, who owns which responsibility) and the Must keep / Test bullets of their modules that touch the edge. Commit only those test files, as the first commit on ${reviewBranchOf(o.id, r)}, with the subject \`test(edge): ${o.id} edges from ${r}\`; that sha is testsCommit. Run the edgeTests gate on your branch and report it as edgeTests. Your test file lands in their crate, so it must pass their leaks and traceability gates too: run \`cargo xtask leaks\` before committing (a core crate's file may not use the words xtask/leaks.toml lists, comments and strings included, and no file outside adapters/git may hold the text \`git push\`); and write no \`// traces:\` comment unless it is exactly \`// traces: <module> keep|test|not "<words of that bullet>"\`.
2. Then run them and read their code across the edges.
3. Review only the connection: does the interface match the card and what your side needs; is it the simplest interface and code that serve both sides (simplify, leanness-review) and idiomatic per rust-skills; does each responsibility sit with the module the plan gives it; are fakes faithful to the real adapter; do their tests prove the edge or only restate the code.`}

A test of yours that fails on their head is a finding, unless the interface on the card is itself in question: then it is a contract request. Verdict "approve" only if your edge tests pass and nothing blocks; otherwise "changes" with findings (module, edge, problem, and the named test that shows it). Never commit anything but test files and your ledger, and never to their branch. Before you hand back, append to ${ledger(r)} what you agreed across these edges and commit only that file, as \`docs(owners): ${r} on ${o.id}\`, on your review branch after the edge tests; hand back its sha as ledgerCommit.`

const fixPrompt = (o, built, reviews, lane) => `${buildPrompt(o, `This is a fix round after your neighbours' review. First merge each reviewer's edge-test branch into ${branchOf(o.id)}: ${reviews.map((v) => v.testsBranch).join(', ')} (they are based on your head ${built.head}). Then fix the findings until every edge test and every gate passes. Fix toward less code, never around it, and before handing back run the simplify skill over everything you changed in this round.
Findings: ${JSON.stringify(reviews.flatMap((v) => v.findings))}
${lane ? `The contract lane answered: landed ${JSON.stringify(lane.landed)}; refused ${JSON.stringify(lane.refused)}.` : ''}`)}`

const contractLane = (requests, from) => onMain(() => agent(
  `${RULES}

You are owner K1, the contract lane (C1-C9). Owners filed these contract change requests during step "${wave}": ${JSON.stringify(requests)} (from ${from}).
For each: decide whether the contract really must change (a request that only suits one builder is refused, with the reason). Load the rust-skills, ponytail, simplify and leanness-review skills before writing code: idiomatic Rust, the smallest change that fully satisfies the request (ponytail), nothing the request does not need, and a simplify pass over each change before its commit. Land the accepted ones yourself: \`git fetch origin\`, create a branch at origin/main, change the contract, its contract suite and fixtures test-first, run every gate on the whole workspace, \`git rebase origin/main\`, and \`git push origin HEAD:main\`. Record each landed change in ${ledger('K1')}. Hand back what landed (one line each), what was refused and why, and main's head.`,
  { label: `contracts:${from}`, phase: 'Build', schema: CONTRACT_SCHEMA, model: MODEL, effort: 'max', isolation: 'worktree' },
)).then((lane) => {
  if (lane) contractsLanded.push(...lane.landed)
  return lane
})

const land = (o, built, reviews, n) => onMain(() => agent(
  `${RULES}

You are the integrator for step "${wave}". Land owner ${o.id}'s work at ${built.head} on main.
1. \`git fetch origin\`, \`git switch -c ${landBranchOf(o.id, n)} ${built.head}\`, \`git rebase origin/main\`. Resolve only mechanical conflicts (Cargo.lock, the append-only tend-wire lib.rs, the workspace member list); anything else is a failure to hand back.
2. Cherry-pick each reviewer's edge-test and ledger commits (${reviews.flatMap((v) => [v.testsCommit, v.ledgerCommit]).join(', ') || 'none'}) that are not already ancestors of HEAD, so every reviewer's edge tests and ledger land with the work.
3. Wire the new modules into the composition roots R1/R2 only where ${PLAN} says they plug in.
4. Run every gate on the whole workspace (edgeTests and boundaries refuse the landing on their own), plus the acceptance crate (C9) against R2 (every scenario that exists) and the traceability check over every landed module: ${o.id}'s modules may have no orphan, and no module anywhere a stray; another owner's orphans are listed in your hand-back but do not refuse this landing, since that owner adds those tests in this step.
5. If all green: \`git push origin HEAD:main\`. If the push is refused because main moved, fetch, rebase and rerun the gates once.
${contractNews()}
Hand back landed, main's head, the first failure if any (gate, test, output), and the acceptance summary.`,
  { label: `land:${o.id}:${n}`, phase: 'Land', schema: LAND_SCHEMA, model: MODEL, effort: 'high', isolation: 'worktree' },
))

const review = (o, r, built, recheck) => agent(reviewPrompt(o, r, built, recheck), {
  label: `${recheck ? 'recheck' : 'review'}:${o.id}-by-${r}`, phase: recheck ? 'Fix' : 'Review', schema: REVIEW_SCHEMA, model: MODEL, effort: effortOf(r), isolation: 'worktree',
}).then((v) => v && { ...v, by: r })

const results = await pipeline(
  owners,
  async (o) => {
    const opts = (label) => ({ label, phase: 'Build', schema: BUILD_SCHEMA, model: MODEL, effort: effortOf(o.id), isolation: 'worktree' })
    let built = await agent(buildPrompt(o), opts(`build:${o.id}`))
    if (built && built.contractRequests.length) {
      const lane = await contractLane(built.contractRequests, o.id)
      built = await agent(buildPrompt(o, `The contract lane answered: landed ${JSON.stringify(lane?.landed ?? [])}; refused ${JSON.stringify(lane?.refused ?? [])}. Finish against the contracts as they now stand on main.`), opts(`build:${o.id}:contracts`))
    }
    if (built && incomplete(built).length) {
      built = await agent(buildPrompt(o, `Your last hand-back left these incomplete (not done, a failing gate, or untraced bullets): ${JSON.stringify(incomplete(built))}. Finish them.`), opts(`build:${o.id}:finish`))
    }
    if (!built) {
      log(`${o.id}: build agent died`)
      return { o, outcome: 'died' }
    }
    if (incomplete(built).length) return { o, outcome: 'incomplete', built }
    return { o, outcome: 'built', built }
  },
  async (step) => {
    if (step.outcome !== 'built') return step
    const { o } = step
    let built = step.built
    if (!o.reviewers.length) return { ...step, reviews: [] }
    const reviews = (await parallel(o.reviewers.map((r) => () => review(o, r, built)))).filter(Boolean)
    let open = reviews.filter((v) => v.verdict === 'changes')
    for (let round = 1; round <= 2 && open.length; round++) {
      const requests = open.flatMap((v) => v.contractRequests)
      const lane = requests.length ? await contractLane(requests, `${o.id}-reviewers`) : null
      const fixed = await agent(fixPrompt(o, built, open, lane), { label: `fix:${o.id}:${round}`, phase: 'Fix', schema: BUILD_SCHEMA, model: MODEL, effort: effortOf(o.id), isolation: 'worktree' })
      if (!fixed || incomplete(fixed).length) return { o, outcome: 'needsBrian', built, findings: open, note: `fix round ${round} did not finish` }
      built = fixed
      if (round === 2) {
        open = []
        break
      }
      const recheck = await review(o, open[0].by, built, open)
      if (!recheck) return { o, outcome: 'needsBrian', built, findings: open, note: 'the recheck died' }
      open = recheck.verdict === 'changes' ? [recheck] : []
    }
    if (open.length) return { o, outcome: 'needsBrian', built, findings: open }
    if (reviews.length < o.reviewers.length) return { o, outcome: 'needsBrian', built, findings: [], note: 'a reviewer died' }
    return { o, outcome: 'reviewed', built, reviews }
  },
  async (step) => {
    if (!['reviewed', 'built'].includes(step.outcome)) return step
    const { o } = step
    let built = step.built
    const badTests = (step.reviews ?? []).filter((v) => !v.edgeTests)
    if (badTests.length) return { o, outcome: 'needsBrian', built, findings: badTests, note: `edge-test commits touching more than tests: ${badTests.map((v) => v.by).join(', ')}` }
    let landed = await land(o, built, step.reviews ?? [], 1)
    if (landed && !landed.landed) {
      const fixed = await agent(buildPrompt(o, `The integrator could not land your work: ${landed.failure}. Rebase on origin/main and fix it.`),
        { label: `fix:${o.id}:land`, phase: 'Fix', schema: BUILD_SCHEMA, model: MODEL, effort: effortOf(o.id), isolation: 'worktree' })
      if (fixed && !incomplete(fixed).length) {
        built = fixed
        landed = await land(o, built, step.reviews ?? [], 2)
      }
    }
    if (!landed || !landed.landed) return { o, outcome: 'notLanded', built, failure: landed?.failure ?? 'integrator died' }
    return { o, outcome: 'landed', built, mainHead: landed.mainHead, acceptance: landed.acceptance }
  },
)

const by = (outcome) => results.filter((r) => r && r.outcome === outcome)
const summary = {
  wave,
  landed: by('landed').map((r) => ({ owner: r.o.id, mainHead: r.mainHead, acceptance: r.acceptance, handback: r.built.handback })),
  notLanded: [...by('notLanded'), ...by('incomplete'), ...by('died')].map((r) => ({ owner: r.o.id, outcome: r.outcome, failure: r.failure, incomplete: r.built ? incomplete(r.built) : null })),
  needsBrian: by('needsBrian').map((r) => ({ owner: r.o.id, note: r.note ?? 'two fix rounds without approval', findings: r.findings })),
  blocked,
  contractsLanded,
}
log(`step ${wave}: landed ${summary.landed.length}/${owners.length}; not landed ${summary.notLanded.length}; needs Brian ${summary.needsBrian.length}`)

if (tracer && summary.landed.length === owners.length) {
  phase('Tracer')
  summary.tracer = await onMain(() => agent(
    `${RULES}

You are the integrator, judging the tracer step end to end on origin/main. Build R1 and R2 with the repo's mise tools, start the Rust daemon and the Dioxus app with real processes on a temp \`Install\` (never the installed app's paths), and drive the slice the tracer bullet in ${PLAN} names: a person types in the app; the daemon launches the program (or FakeProgram); rows come back to the app; one MCP tool call travels helper -> D2 -> D3 -> fake tool -> answer. Write the run as a scenario in the acceptance crate (C9) so it stays green, commit it, run every gate, and push it to main if it passes.
Hand back worked, the steps you saw, and findings wave 1 must start on.`,
    { label: 'tracer:end-to-end', phase: 'Tracer', schema: TRACER_SCHEMA, model: MODEL, effort: 'high', isolation: 'worktree' },
  ))
}

summary.checkpoint = wave === '0' ? 'Stop: Brian reviews the SDK contract (C5) before step "tracer".' : null
return summary
