
import { expect, test } from "bun:test"
import { join } from "node:path"

const ROOT = join(import.meta.dir, "..")
const ROOTS = ["apps", "packages", "examples", "tests", "tooling", "native", "poc"]
const EXTENSIONS = /\.(ts|tsx|js|mjs|cjs|rs|css|html|sh|toml|md|c|swift|kt|mm|m|h|yml|yaml)$/

const FILES: readonly (readonly [RegExp, string])[] = [
  [/^packages\/tend\/src\/[a-z-]*-transport[a-z.-]*\.ts$/, "program transports: the model's context and the encode context"],
  [/^tests\/acceptance\/agents\/fake-[a-z]+\.ts$/, "fake programs speaking their programs' protocols"],
  [/diagnostic-context/, "W3C trace context"],
  [/^apps\/daemon\/src\/state\/(state-document-version|station-layout-migration|pre-rename-spelling|provider-main-v4)(\.test)?\.ts$/, "migrations of pre-rename data"],
  [/^apps\/daemon\/src\/state\/(state-document|state-writer)\.test\.ts$/, "pre-rename documents opened by the ladder"],
  [/^apps\/daemon\/src\/machines\/remote-state-migration(\.test)?\.ts$/, "the legacy remote layout this migration moves"],
  [/^tooling\/maintenance\/(cutover-alpha47-alpha48|pi-[a-z-]*migration[a-z-]*)(\.test)?\.ts$/, "operations run against alpha.47/48 data"],
  [/^tooling\/maintenance\/cutover-stations-directory(\.test)?\.ts$/, "migration of the pre-rename source-directory spelling"],
  [/^packages\/tend\/src\/aliases\.test\.ts$/, "the one-alpha aliases"],
  [/^examples\/stations\/pr-(babysitters|reviewers)\/github[a-z.-]*\.ts$/, "GitHub's status contexts"],
  [/^examples\/stations\/github-data\.test\.ts$/, "GitHub's status contexts"],
  [/^tooling\/visual\/(board-fullscreen\.mjs|board-proof\/proof\.ts|mermaid-types\.gate\.ts|a11y-audit\.mjs|a11y-deep\.mjs)$/, "Playwright's browser context"],
  [/^native\/tend-shell\/src\/desktop\/updates\.rs$/, "tauri's mock context"],
  [/^apps\/daemon\/src\/agents\/pi-extension(\.test)?\.ts$/, "Pi's extension context and its context files"],
  [/^apps\/mobile\/bootstrap\/launcher\.js$/, "the pairing draft's context"],
  [/^examples\/stations\/brian\/lib\/github\.ts$/, "GitHub's status contexts"],
  [/^tooling\/station-vocabulary\.test\.ts$/, "this guard"],
]

const IDENTIFIERS = new Set(`
contextWindow contextPercent contextTokens context_management contextPercentOf contextFillOf modelContextWindow
model_context_window contextCompaction contextUsage environment_context turn_context generate_context
useContext createContext AnnotationContext ToolPresentationContext ClockContext ViewerZoneContext StatusContext
ContentContext TipDelayContext TimersContext IdsContext RailContext ChatLinkNoticeContext ClipboardContext ChatToastContext ChatWholeTextContext
ChatLinkMachineContext ChatSessionRefsContext WorkerDoorContext DeskContext CommentOutboxesContext MachineRecoveryContext TestContext RuntimeContext CompletionContext PiEventContext
PiCommandContext ProcedureExecutionContext DiagnosticContext DiagnosticContextV1 MailAimsContext AimedMailContext
DIAGNOSTIC_CONTEXT_BYTE_LIMIT acceptedDiagnosticContext decodeNativeDiagnosticContext
telemetry_context_crosses_the_native_seal networkApprovalContext BrowserContext
launchPersistentContext isSecureContext getContext CGContext C4Context runInNewContext contextmenu
onContextMenu ContextMenu contextMenu openContextMenu contextMenuItems ContextMenuAction ContextMenuEntry ContextMenuOpening ContextMenuGrouping
ContextMenuVerbs ContextMenuFacts onTabContextMenu mock_context embeddedContext ContextVisitor
statusContextStateOf STATUS_CONTEXT_STATE_OF contextFor contextSeparator contexted nContext
defineContext ContextConfig ContextProps useContextView context_order contextOrder
settings_tolerate_and_shed_the_legacy_context_order
`.split(/\s+/).filter(Boolean))

const PHRASES = new RegExp([
  "context window", "context-window", "model'?s context", "model context", "\\bcontext (percentage|reading|limit|length|size|fill|usage)",
  "React context", "\\.Provider\\b", "context menu", "Context menu", "context-menu", "Context actions",
  "execution context", "trace context", "secure context", "SECURE context",
  "StatusContext", "__typename", "context: \"deploy", "context state \\}",
  "tauri::", "cx: &mut Context", "--no-context-files",
  "\\(frame, previous, context\\)", "\\(request, context\\)",
  "portable context", "the program rewrites its context", "the context carries the two facts", "context\\.resume", "context\\?: \\{ readonly resume",
  "context: \\{ readonly commandId", "printFactsOf", "reserved (id )?`context`", "id: \"context\"", "label: \"context\"",
  "\"context \\d", "\\bcontext \\d", "glance's context",
  "\"hunk\" \\| \"context\"", "return \"context\"", "context: \"text-muted\"", ": \"context\"$",
    "tend-context-transfer-v1", "contexts-unavailable", "ContextsUnavailable", "The contexts directory is unavailable",
  "contexts\\.\\*", "\\^contexts\\\\\\.", "access: \"context\"", "\"context\" \\| \"user\"", "\"context\", or \"user\"", "context: true,",
  "contextsDirectory", "--contexts-directory", "--context\\b", "config/tend/contexts", "tend\\.context\\.ts", "context-builder",
  "contexts: stations", "spelled === \"context\"",
  "Compact the context", "compacted context", "prior context", "label \"context\" is printed", "Context [\\d,]+ tokens", "`Context \\$\\{choice",
  "\"contexts/\\*\\*", "`id` \\(`context`\\)", "rewriting context", "tend\\.new-context", "TEND_CONTEXT_(TEMPLATES|DRAFTS)", "\"context-drafts\"", "context-replacements",
  "verified in this context", "in their own context", "contexts: Tend<", "contexts_unavailable", "check\\.context",
  "\"/contexts\"", "Context builder", "modelcontextprotocol", "your context is warm", "none of your context",
].join("|"), "g")

const MARKERS = new RegExp([
  "[Dd]iagnostic", "traceparent", "traceCorrelation", "std::task", "\\bPoll\\b", "from_waker",
  "RESERVED_CHIPS", "compaction", "statusCheckRollup", "TendNonToolKey",
].join("|"))

const OLD_DATA = /contextId|kind: "context"|kind === "context"|window kind "context"|\{ context, desk \}|contexts-root-children|"context", "station"/
const SCOPED: readonly (readonly [RegExp, RegExp, string])[] = [
  [/^examples\/stations\/brian\/lib\/(roster-shape\.ts|worker-roster\.test\.ts)$/, OLD_DATA, "a roster's station origin and desk target"],
  [/^packages\/renderer\/src\/boards\/board-preferences(\.detached\.test)?\.ts$/, OLD_DATA, "a stored board's focus and detached windows"],
  [/^examples\/stations\/brian\/stations\/workers\/replacement\/station-replacement(\.test)?\.ts$/, OLD_DATA, "a replacement staged before the rename"],
  [/^apps\/daemon\/src\/sessions\/session-mail\.test\.ts$/, OLD_DATA, "a send's id hashed as before the rename"],
  [/^apps\/daemon\/src\/stations\/station-source-publications\.test\.ts$/, OLD_DATA, "custody kept in the pre-rename spelling"],
  [/^apps\/daemon\/src\/stations\/station-hosting\.test\.ts$/, /does not know the key "contextId"/, "an old authored source that fails on the renamed SDK"],
  [/^apps\/daemon\/src\/stations\/install-station-types\.ts$/, /before the station rename is still `contexts\/`/, "editor types cover a kept pre-rename root"],
  [/^native\/tend-shell\/src\/desktop\/initial-sources\.rs$/, /contextsRoot/, "a receipt written before the rename"],
  [/^native\/tend-shell\/src\/desktop\/settings\.rs$/, /legacy_root|legacy root|pre-rename `contexts` root/, "the default keeps a pre-rename root"],
  [/^packages\/tend\/src\/catalogue\.ts$/, /deprecated `contexts` alias/, "the one-alpha tool alias"],
  [/^packages\/tend\/src\/(catalogue|handle|agent-guidance)\.ts$/, /context says what you were doing|required: \["id", "context", "questions", "waits"\]|context: \{ type: "string", (maxLength: \d+, )?description: "What you were doing|^  context: string$|^\{"context": /, "the field of an ask that says what the agent was doing"],
  [/^apps\/daemon\/src\/machines\/(remote-daemon-plan\.ts|remote-user-service(\.test)?\.ts|persistent-remote-daemon-adoption\.test\.ts|machine-provisioner\.test\.ts)$/, /contexts-directory/, "the before-station-rename-v1 unit rung launches with the old flag"],
  [/^apps\/daemon\/src\/machines\/(remote-daemon-plan|machine-provisioner)(\.test)?\.ts$/, /\/contexts[`"]/, "a devbox's persistent unit keeps its pre-rename stations root"],
  [/^examples\/stations\/brian\/carry-declaration\.test\.ts$/, /"tend", "contexts"|"tend\/contexts\//, "the setup's station folders still sit under their pre-rename folder on disk"],
  [/^examples\/stations\/brian\/scripts\/link-carried-setup\.sh$/, /\bagents context extensions\b/, "Pi's context-files directory in the carried setup"],
  [/^examples\/stations\/brian\/lib\/pr-station\/checks\.ts$/, /\bcontext\?: string|entry\.context\b/, "GitHub's status-check context, a check's name"],
  [/^tooling\/verification\/rules-engine-lab\/station-ports\.ts$/, /\brollup\.contexts\b|\bcontext: "Fixture CI rollup"/, "GitHub's native status-check fields at the fictional service boundary"],
  [/^tooling\/verification\/rules-engine-lab\/pr-checks-source\.test\.ts$/, /\bcontexts: \{ nodes:|\bcontext: "/, "GitHub's native status-check payload fixtures"],
]

// Mask only the known external/diff words, leaving every other token on the
// same line subject to the guard. These are not file or whole-line exemptions.
const SCOPED_WORDS: readonly (readonly [RegExp, RegExp, string])[] = [
  [/^(apps\/daemon\/src\/sessions\/(session-asks|session-prompt|asks-widget|asks-widget-board|sign-in-asks|station-asks|start-failed-asks|board-answers)(\.test)?\.ts|apps\/daemon\/src\/transport\/procedures\.test\.ts|apps\/daemon\/src\/machines\/remote-routing\.test\.ts|apps\/daemon\/src\/stations\/station-hosting\.test\.ts|packages\/protocol\/src\/session-ask(\.test)?\.ts|packages\/renderer\/src\/shell\/((QuestionsPage|AskNotices)(\.test)?\.tsx|use-open-asks\.test\.ts)|packages\/renderer\/src\/boards\/asks-answer\.test\.ts|examples\/stations\/brian\/lib\/(asks\.test|asks-move(\.test)?|gcloud-asks(\.test)?)\.ts|examples\/stations\/brian\/testing\/session-board\.ts|examples\/stations\/brian\/stations\/(backlog|workers|upkeep)\/tend\.station\.test\.ts|examples\/stations\/brian\/stations\/upkeep\/station\.ts|packages\/tend\/src\/(catalogue|index\.test)\.ts|examples\/stations\/brian\/stations\/backlog\/asks\.test\.ts|examples\/stations\/brian\/stations\/backlog\/due-dates(\.test)?\.ts|examples\/stations\/brian\/lib\/pr-station\/ladder(\.test)?\.ts|examples\/stations\/brian\/lib\/pr-station\/(reviewer-asks|writes\.test|preview-rounds(\.test)?)\.ts|examples\/stations\/brian\/stations\/workers\/replacement\/(carried-replacement\.test|station-replacement(\.test)?)\.ts|packages\/gardens\/src\/views\.test\.tsx|packages\/renderer\/src\/app\/GardenApp\.test\.tsx|tooling\/visual\/src\/gardens-fixtures\.ts)$/, /\bASK_CONTEXT_MAX\b|\bcontext(?=[:,)}]| =| is \d+ characters)|\.context\b|"context"|`context`|~context\b|\bask-context-/g, "the field of an ask that says what the agent was doing"],
  [/^tooling\/benchmarks\/interaction-latency\/README\.md$/, /\bbrowser context\b/g, "the benchmark browser profile"],
  [/^tooling\/benchmarks\/interaction-latency\/run\.ts$/, /\bbrowser\.newContext(?=\()|\bcontext(?= = await browser\.newContext\(|\.newPage\(|\.tracing\.(?:start|stop)\(|\.close\()/g, "the benchmark Playwright profile and its exact API calls"],
  [/^apps\/relay\/worker-owner-migration\.test\.ts$/, /\bcontext(?= = \(storage: Storage, sockets: Socket\[\] = \[\]\) => \(\{ storage, getWebSockets: \(\) => sockets \}\) as unknown as DurableObjectState\b|\(storage(?:, \[(?:homeSocket, foreign, machineSocket|home)\])?\))/g, "Cloudflare's DurableObjectState fixture and its exact calls"],
  [/^examples\/stations\/brian\/(stations\/upkeep\/(settings\.ts|landing\.test\.ts|setup-check\.test\.ts|tend\.station\.test\.ts|brief(\.test)?\.ts|README\.md)|README\.md|scripts\/sync-setup(\.test)?\.ts)$/, /\bcontexts(?=[\\/`">])|\bstations: "contexts"/g, "the setup's station folders still sit under their pre-rename folder on disk"],
  [/^examples\/stations\/brian\/lib\/pr-station\/(reads(\.test)?|facts|io|testing\/tend)\.ts$/, /\bStatusContext\b|\bcontext(?= state targetUrl\b|: "|: string; state: RollupState\b)/g, "GitHub's GraphQL StatusContext type and its context field"],
  [/^examples\/stations\/brian\/lib\/caveman-skills\.ts$/, /\bcontexts?\b/g, "the caveman skills' prose: a reader's or a model's context"],
  [/^tooling\/build\/prepare-wry-android\.ts$/, /zero-context unified diff offset\.|patch context/g, "unified diff hunk terminology"],
  [/^tooling\/build\/wry-main-frame\.gate\.ts$/, /\bbrowser\.newContext(?=\(\))/g, "Playwright's external browser API"],
  [/^tooling\/benchmarks\/interaction-latency\/run\.ts$/, /\bbrowser\.newContext(?=\(\{ viewport: \{ width: 1440, height: 1000 \} \}\))/g, "Playwright's external browser API in the interaction measurement"],
]

const TOKEN = /[A-Za-z0-9_$]*[Cc][Oo][Nn][Tt][Ee][Xx][Tt][A-Za-z0-9_$]*/g

const contextLines = (): string[] => {
  const listing = Bun.spawnSync(["git", "grep", "-n", "-i", "-I", "context", "--", ...ROOTS], { cwd: ROOT }).stdout.toString()
  return listing.split("\n").filter((row) => row !== "")
}

const unplacedRow = (row: string): boolean => {
  const [path = "", number = "", ...rest] = row.split(":")
  const line = rest.join(":")
  const isOurs = EXTENSIONS.test(path) && !path.includes("/fixtures/") && !FILES.some(([pattern]) => pattern.test(path))
  const isScoped = SCOPED.some(([file, lines]) => file.test(path) && lines.test(line))
  let words = line.replace(PHRASES, " ")
  for (const [file, phrase] of SCOPED_WORDS) if (file.test(path)) words = words.replace(phrase, " ")
  const stray = (words.match(TOKEN) ?? []).filter((token) => !IDENTIFIERS.has(token))
  return isOurs && number !== "" && stray.length > 0 && !MARKERS.test(line) && !isScoped
}

test("known Cloudflare, unified diff, Playwright and setup-folder words leave unrelated station vocabulary guarded", () => {
  const rows = [
    'apps/relay/worker-owner-migration.test.ts:48:const context = (storage: Storage, sockets: Socket[] = []) => ({ storage, getWebSockets: () => sockets }) as unknown as DurableObjectState',
    'apps/relay/worker-owner-migration.test.ts:77:new TendRelayDoor(context(storage, [homeSocket, foreign, machineSocket]), env as never)',
    'apps/relay/worker-owner-migration.test.ts:106:new TendRelayDoor(context(storage), env as never)',
    'apps/relay/worker-owner-migration.test.ts:114:new TendRelayDoor(context(storage, [home]), env as never)',
    'tooling/build/prepare-wry-android.ts:79:// This is the standard zero-context unified diff offset.',
    'tooling/build/prepare-wry-android.ts:85:throw refused("patch context")',
    'tooling/build/wry-main-frame.gate.ts:93:const control = await browser.newContext()',
    'examples/stations/brian/stations/upkeep/settings.ts:30:    stations: "contexts",',
    'examples/stations/brian/stations/upkeep/landing.test.ts:138:  await expect(w.land()).rejects.toThrow("contexts/prs holds changes nobody committed in the live checkout")',
    'tooling/benchmarks/interaction-latency/run.ts:54:const browserSession = await browser.newContext({ viewport: { width: 1440, height: 1000 } })',
  ]
  for (const row of rows) {
    expect(unplacedRow(row)).toBe(false)
    expect(unplacedRow(`${row}; const contexts = []`)).toBe(true)
  }
  expect(unplacedRow('apps/relay/worker-owner-migration.test.ts:1:const contexts = []')).toBe(true)
  expect(unplacedRow('apps/daemon/src/stations/example.ts:1:const context = storage')).toBe(true)
})

test("benchmark browser APIs leave other tokens and files guarded", () => {
  const path = "tooling/benchmarks/interaction-latency/run.ts"
  const rows = [
    `${path}:54:const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })`,
    `${path}:55:const page = await context.newPage()`,
    `${path}:61:await context.tracing.start({ screenshots: true, snapshots: true, sources: true })`,
    `${path}:268:await context.tracing.stop({ path: join(evidence, "trace.zip") })`,
    `${path}:269:await context.close()`,
  ]
  for (const row of rows) {
    expect(unplacedRow(row)).toBe(false)
    expect(unplacedRow(`${row}; const contexts = []`)).toBe(true)
    expect(unplacedRow(row.replace(path, "tooling/benchmarks/another/run.ts"))).toBe(true)
  }
  expect(unplacedRow(`${path}:1:const context = source`)).toBe(true)
  const prose = "tooling/benchmarks/interaction-latency/README.md:14:browser context"
  expect(unplacedRow(prose)).toBe(false)
  expect(unplacedRow(`${prose}; contexts`)).toBe(true)
})

test("every `context` left in current source is another sense, old data, or an alias", () => {
  const unplaced = contextLines().filter(unplacedRow)
  expect(unplaced).toEqual([])
})
