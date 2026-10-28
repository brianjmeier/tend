export const meta = {
  name: 'rust-build',
  description: 'Build one step of the Rust rewrite: owners build their clusters test-first, neighbour owners review the edges, the integrator lands on main',
  whenToUse: 'Run once per step of backlog/rust-rewrite/modules.md: args.wave is "0", "tracer", "1", "2", "3" or "4". Run them in order; stop after "0" for Brian to review the SDK contract (C5).',
  phases: [
    { title: 'Plan', detail: 'read modules.md: this step\'s modules per owner, priority, blocked modules and each owner\'s closest reviewers' },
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
const GATES = ['fmt', 'clippy', 'test', 'boundaries', 'leaks', 'scarfDiff', 'mutants', 'traceability']

const RULES = `Standing rules (Brian's, not up for change):
- Work only inside the git worktree you are given; the repo is ${REPO}. Never touch ~/.config/tend, ~/Library/Application Support/dev.michiadas.tend, the installed app, ai-sharing or Brian's setup. No global installs; tools come from the repo's nix flake.
- The Rust app lives in dioxus/. The TS/Tauri app must keep working: never edit it.
- Plain separate git commands (a guard refuses compound ones). Worktrees share one repo, so never check out a branch by name that another worktree may hold: use \`git switch --detach <sha>\` or create a new branch at a sha. Commit with Conventional Commits and end each message with "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>". Never push; only the integrator and the contract lane push, to main.
- Load the rust-skills skill (.claude/skills/rust-skills) before writing Rust, and inject-io-interfaces and test-writing before writing tests. IO is injected; no real clock, network or randomness in tests.
- ${PLAN} is the source of truth: each module's brief (interface, adapters and fakes, Must keep, Test, Must not migrate, Done when), the forks decided and the owner clusters. backlog/rust-rewrite/known-issues.md holds the invariants. If a brief and the code disagree, the brief wins; if a brief is wrong, say so in your hand-back, never silently diverge.
- A contract (C1-C9) you need changed is not yours to change: file a contract request in your hand-back.
- Gates, each reported true only if it ran and passed: fmt (cargo fmt --check), clippy (cargo clippy --all-targets -- -D warnings, unwrap_used and expect_used denied outside tests), test (cargo test), boundaries, leaks, scarfDiff (cargo xtask boundaries / leaks / scarf-diff), mutants (cargo mutants on size-L crates, surviving mutants listed; true when not size L), traceability (cargo xtask traceability: every Must keep and Test bullet maps to a named #[test]; until C4 ships it, check by hand and list orphans). No #[ignore] outside a named manual lane.`

const ledger = (k) => `dioxus/owners/${k}.md`

const GATES_SCHEMA = { type: 'object', properties: Object.fromEntries(GATES.map((g) => [g, { type: 'boolean' }])), required: GATES }

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    owners: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          crates: { type: 'array', items: { type: 'string' } },
          priority: { type: 'integer' },
          modules: { type: 'array', items: { type: 'string' } },
          reviewers: { type: 'array', items: { type: 'string' }, maxItems: 2 },
          edges: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'name', 'crates', 'priority', 'modules', 'reviewers', 'edges'],
      },
    },
    blocked: {
      type: 'array',
      items: { type: 'object', properties: { owner: { type: 'string' }, module: { type: 'string' }, waitsOn: { type: 'string' } }, required: ['owner', 'module', 'waitsOn'] },
    },
    efforts: { type: 'object', additionalProperties: { type: 'string', enum: ['mid', 'high', 'max'] } },
  },
  required: ['owners', 'blocked', 'efforts'],
}

const BUILD_SCHEMA = {
  type: 'object',
  properties: {
    head: { type: 'string' },
    modules: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, done: { type: 'boolean' }, gates: GATES_SCHEMA, untraced: { type: 'array', items: { type: 'string' } } },
        required: ['id', 'done', 'gates', 'untraced'],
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
    findings: {
      type: 'array',
      items: { type: 'object', properties: { module: { type: 'string' }, edge: { type: 'string' }, problem: { type: 'string' }, test: { type: 'string' } }, required: ['module', 'edge', 'problem', 'test'] },
    },
    contractRequests: { type: 'array', items: { type: 'string' } },
  },
  required: ['verdict', 'testsBranch', 'testsCommit', 'findings', 'contractRequests'],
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
const plan = await agent(
  `${RULES}

You plan step "${wave}" of the Rust rewrite build. Read ${PLAN} whole: the waves table, the tracer row and the tracer bullet in "How agents build this" (the tracer has no module card), the owner clusters table (owners K1-K13, their modules, effort and neighbour clusters), forks F2 and F6, and each module card's owner and reviewers. Read backlog/rust-rewrite/issues/00-spikes.md.

Return, for every owner with work in step "${wave}"${tracer ? ' (the thin slices the tracer bullet names, per owner)' : ''}:
- id, name, crates (the crate paths its modules live in);
- priority: 0 for owners holding a module on the critical path or F6's start-first list, 1 otherwise;
- modules: the module ids it builds in this step, in dependency order;
- reviewers: ${tracer ? 'empty (the tracer is judged end to end, not per owner)' : 'the closest neighbour owners for this step\'s modules, the ones with the most dependency or port edges into or out of them: two, or one when every edge goes to one owner; never the owner itself; for K1, from the contract reviewers the plan names'};
- edges: each edge between this owner's modules and a reviewer's modules, prefixed with that reviewer's id, as "K3: A4 -> A14".
blocked: every module of this step whose dependencies are not on main yet (check \`git fetch origin\`, \`git log origin/main\` and dioxus/ for the crates), and P1-P4 while spike 7 (blocking hooks and tools/list_changed per program) has no result in 00-spikes.md. A blocked module is left out of its owner's list.
efforts: a map from every owner id that appears anywhere (builders and reviewers) to its effort from the clusters table.`,
  { label: `plan:${wave}`, phase: 'Plan', schema: PLAN_SCHEMA, model: MODEL, effort: 'medium' },
)
const owners = plan.owners.filter((o) => o.modules.length).sort((a, b) => a.priority - b.priority)
log(`step ${wave}: ${owners.length} owners; blocked: ${plan.blocked.map((b) => `${b.module} (${b.waitsOn})`).join(', ') || 'none'}`)
if (!owners.length) return { wave, landed: [], notLanded: [], needsBrian: [], blocked: plan.blocked }

const effortOf = (k) => EFFORT[plan.efforts[k] ?? 'high']
const incomplete = (built) => built.modules.filter((m) => !m.done || m.untraced.length || GATES.some((g) => !m.gates[g]))

const buildPrompt = (o, extra) => `${RULES}

You are owner ${o.id} (${o.name}) of the Rust rewrite, building step "${wave}". You own these modules for the whole build; this step you build: ${o.modules.join(', ')}.
Your memory across steps is ${ledger(o.id)}: read it first (and your reviewers' ledgers: ${o.reviewers.map(ledger).join(', ') || 'none'}), and before you finish write in yours what you built, the interfaces you agreed with neighbours, and what is still open.

1. \`git fetch origin\`. Work on branch ${branchOf(o.id)}: if it exists, \`git switch --detach\` to its tip and \`git branch -f\` it as you commit; otherwise create it at origin/main.
2. For each module in order: read its card in ${PLAN} and the known-issues it names. Write the failing tests first (every Must keep and Test bullet becomes a named test; every Must not migrate line becomes a test that would catch it), then the code, until the module's Done when holds.
3. Run every gate per module; commit as you go on ${branchOf(o.id)}.
${extra ?? ''}
${contractNews()}
Hand back: head sha of ${branchOf(o.id)}, per module done / gates / untraced, contractRequests (one paragraph each, for K1), and a short handback naming any brief you think is wrong.`

const reviewPrompt = (o, r, built, recheck) => `${RULES}

You are owner ${r}, reviewing your neighbour ${o.id} (${o.name}) on step "${wave}". You build the modules on the other side of these edges, so you must live with this interface: ${o.edges.filter((e) => e.startsWith(`${r}:`)).map((e) => e.slice(r.length + 1).trim()).join('; ')}.
Their modules: ${o.modules.join(', ')}; their crates: ${o.crates.join(', ')}; their head: ${built.head}. Read both ledgers, ${ledger(r)} and ${ledger(o.id)}, for interfaces already agreed.

${recheck
  ? `This is a recheck. Your earlier findings: ${JSON.stringify(recheck.findings)}. \`git switch --detach ${built.head}\` and confirm each is fixed; the edge tests from your commit ${recheck.testsCommit} must pass there. Return the same testsBranch and testsCommit.`
  : `1. BEFORE reading their implementation: \`git switch --detach ${built.head}\`, then \`git switch -c ${reviewBranchOf(o.id, r)}\`. Write failing edge tests from the briefs alone, in ${o.crates.map((c) => `${c}/tests/edge_from_${r}.rs`).join(' or ')}, using only the signatures on their module cards: what your side needs from theirs (interface, behaviour, errors, who owns which responsibility) and the Must keep / Test bullets of their modules that touch the edge. Commit only those test files, as the first commit on ${reviewBranchOf(o.id, r)}; that sha is testsCommit.
2. Then run them and read their code across the edges.
3. Review only the connection: does the interface match the card and what your side needs; does each responsibility sit with the module the plan gives it; are fakes faithful to the real adapter; do their tests prove the edge or only restate the code.`}

A test of yours that fails on their head is a finding, unless the interface on the card is itself in question: then it is a contract request. Verdict "approve" only if your edge tests pass and nothing blocks; otherwise "changes" with findings (module, edge, problem, and the named test that shows it). Never commit anything but test files, and never to their branch.`

const fixPrompt = (o, built, reviews, lane) => `${buildPrompt(o, `This is a fix round after your neighbours' review. First merge each reviewer's edge-test branch into ${branchOf(o.id)}: ${reviews.map((v) => v.testsBranch).join(', ')} (they are based on your head ${built.head}). Then fix the findings until every edge test and every gate passes.
Findings: ${JSON.stringify(reviews.flatMap((v) => v.findings))}
${lane ? `The contract lane answered: landed ${JSON.stringify(lane.landed)}; refused ${JSON.stringify(lane.refused)}.` : ''}`)}`

const contractLane = (requests, from) => onMain(() => agent(
  `${RULES}

You are owner K1, the contract lane (C1-C9). Owners filed these contract change requests during step "${wave}": ${JSON.stringify(requests)} (from ${from}).
For each: decide whether the contract really must change (a request that only suits one builder is refused, with the reason). Land the accepted ones yourself: \`git fetch origin\`, create a branch at origin/main, change the contract, its contract suite and fixtures test-first, run every gate on the whole workspace, \`git rebase origin/main\`, and \`git push origin HEAD:main\`. Record each landed change in ${ledger('K1')}. Hand back what landed (one line each), what was refused and why, and main's head.`,
  { label: `contracts:${from}`, phase: 'Build', schema: CONTRACT_SCHEMA, model: MODEL, effort: 'max', isolation: 'worktree' },
)).then((lane) => {
  if (lane) contractsLanded.push(...lane.landed)
  return lane
})

const land = (o, built, reviews, n) => onMain(() => agent(
  `${RULES}

You are the integrator for step "${wave}". Land owner ${o.id}'s work at ${built.head} on main.
1. \`git fetch origin\`, \`git switch -c ${landBranchOf(o.id, n)} ${built.head}\`, \`git rebase origin/main\`. Resolve only mechanical conflicts (Cargo.lock, the append-only tend-wire lib.rs, the workspace member list); anything else is a failure to hand back.
2. Refuse the landing if any reviewer's first commit (${reviews.map((v) => v.testsCommit).join(', ') || 'none'}) touches anything but tests/ files, or if a new third-party crate appears outside [workspace.dependencies].
3. Wire the new modules into the composition roots R1/R2 only where ${PLAN} says they plug in.
4. Run every gate on the whole workspace, plus the acceptance crate (C9) against R2 (every scenario that exists) and the traceability check over every landed module.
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
      open = (await parallel(open.map((v) => () => review(o, v.by, built, v)))).filter(Boolean).filter((v) => v.verdict === 'changes')
    }
    if (open.length) return { o, outcome: 'needsBrian', built, findings: open }
    return { o, outcome: 'reviewed', built, reviews }
  },
  async (step) => {
    if (!['reviewed', 'built'].includes(step.outcome)) return step
    const { o } = step
    let built = step.built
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
  blocked: plan.blocked,
  contractsLanded,
}
log(`step ${wave}: landed ${summary.landed.length}/${owners.length}; not landed ${summary.notLanded.length}; needs Brian ${summary.needsBrian.length}`)

if (tracer && summary.landed.length === owners.length) {
  phase('Tracer')
  summary.tracer = await onMain(() => agent(
    `${RULES}

You are the integrator, judging the tracer step end to end on origin/main. Build R1 and R2 from the repo's nix flake, start the Rust daemon and the Dioxus app with real processes on a temp \`Install\` (never the installed app's paths), and drive the slice the tracer bullet in ${PLAN} names: a person types in the app; the daemon launches the program (or FakeProgram); rows come back to the app; one MCP tool call travels helper -> D2 -> D3 -> fake tool -> answer. Write the run as a scenario in the acceptance crate (C9) so it stays green, commit it, run every gate, and push it to main if it passes.
Hand back worked, the steps you saw, and findings wave 1 must start on.`,
    { label: 'tracer:end-to-end', phase: 'Tracer', schema: TRACER_SCHEMA, model: MODEL, effort: 'high', isolation: 'worktree' },
  ))
}

summary.checkpoint = wave === '0' ? 'Stop: Brian reviews the SDK contract (C5) before step "tracer".' : null
return summary
