/**
 * The Tend unit is a station (ST-02, ADR 2026-09-30). `context` stays only
 * where it means something else, or where old data or the one-alpha aliases
 * need its literal spelling. This guard reads every current source file and
 * refuses a `context` it cannot place in one of those senses, so the old word
 * cannot come back as a second name for a station. It is a classifier, not a
 * word ban: a new use in another sense belongs in one of the lists below,
 * with its reason.
 */

import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

const ROOT = join(import.meta.dir, "..")
const ROOTS = ["apps", "packages", "examples", "tests", "tooling", "native", "poc"]
const EXTENSIONS = /\.(ts|tsx|js|mjs|cjs|rs|css|html|sh|toml|md|c|swift|kt|mm|m|h|yml|yaml)$/

/** Whole files whose `context` is another sense, or old data by design. */
const FILES: readonly (readonly [RegExp, string])[] = [
  [/^packages\/tend\/src\/[a-z-]*-transport[a-z.-]*\.ts$/, "program transports: the model's context and the encode context"],
  [/^tests\/acceptance\/agents\/fake-[a-z]+\.ts$/, "fake programs speaking their programs' protocols"],
  [/diagnostic-context/, "W3C trace context"],
  [/^apps\/daemon\/src\/state\/(state-document-version|station-layout-migration|pre-rename-spelling|provider-main-v4)(\.test)?\.ts$/, "migrations of pre-rename data"],
  [/^apps\/daemon\/src\/state\/(state-document|state-writer)\.test\.ts$/, "pre-rename documents opened by the ladder"],
  [/^apps\/daemon\/src\/machines\/remote-state-migration(\.test)?\.ts$/, "the legacy remote layout this migration moves"],
  [/^tooling\/maintenance\/(cutover-alpha47-alpha48|pi-[a-z-]*migration[a-z-]*)(\.test)?\.ts$/, "operations run against alpha.47/48 data"],
  [/^packages\/tend\/src\/aliases\.test\.ts$/, "the one-alpha aliases"],
  [/^examples\/stations\/pr-(babysitters|reviewers)\/github[a-z.-]*\.ts$/, "GitHub's status contexts"],
  [/^examples\/stations\/github-data\.test\.ts$/, "GitHub's status contexts"],
  [/^tooling\/visual\/(board-fullscreen\.mjs|board-proof\/proof\.ts|mermaid-types\.gate\.ts)$/, "Playwright's browser context"],
  [/^native\/tend-shell\/src\/desktop\/updates\.rs$/, "tauri's mock context"],
  [/^apps\/daemon\/src\/agents\/pi-extension(\.test)?\.ts$/, "Pi's extension context and its context files"],
  [/^apps\/mobile\/bootstrap\/launcher\.js$/, "the pairing draft's context"],
  [/^examples\/stations\/brian\/lib\/github\.ts$/, "GitHub's status contexts"],
  [/^tooling\/station-vocabulary\.test\.ts$/, "this guard"],
]

/** Identifiers in another sense, or kept as aliases. */
const IDENTIFIERS = new Set(`
contextWindow contextPercent contextTokens context_management contextPercentOf modelContextWindow
model_context_window contextCompaction contextUsage environment_context turn_context generate_context
useContext createContext AnnotationContext ToolPresentationContext ClockContext StatusContext
ContentContext TipDelayContext TimersContext RailContext DeskCueContext ChatLinkNoticeContext
ChatLinkMachineContext WorkerDoorContext TestContext RuntimeContext CompletionContext PiEventContext
PiCommandContext ProcedureExecutionContext DiagnosticContext DiagnosticContextV1
DIAGNOSTIC_CONTEXT_BYTE_LIMIT acceptedDiagnosticContext decodeNativeDiagnosticContext
telemetry_context_crosses_the_native_seal networkApprovalContext BrowserContext
launchPersistentContext isSecureContext getContext CGContext C4Context runInNewContext contextmenu
onContextMenu ContextMenu contextMenu openContextMenu contextMenuItems ContextMenuAction
ContextMenuVerbs ContextMenuFacts onTabContextMenu mock_context embeddedContext ContextVisitor
statusContextStateOf STATUS_CONTEXT_STATE_OF contextFor contextSeparator contexted nContext
defineContext ContextConfig ContextProps useContextView context_order contextOrder
settings_tolerate_and_shed_the_legacy_context_order
`.split(/\s+/).filter(Boolean))

/** Lines whose bare word is another sense, a legacy literal or an alias. */
const LINES = new RegExp([
  "context window", "context-window", "\\bcompact", "model'?s context", "model context", "\\bcontext (percentage|reading|limit|length|size|fill|usage)",
  "React context", "\\.Provider\\b", "context menu", "Context menu", "context-menu", "Context actions",
  "execution context", "[Dd]iagnostic", "trace context", "traceparent", "secure context", "SECURE context",
  "statusCheckRollup", "StatusContext", "__typename", "context: \"deploy", "context state \\}",
  "tauri::", "std::task", "\\bPoll\\b", "from_waker", "cx: &mut Context", "--no-context-files",
  "portable context", "the program rewrites its context", "the context carries the two facts", "context\\.resume", "context\\?: \\{ readonly resume",
  "context: \\{ readonly commandId", "RESERVED_CHIPS", "chips", "printFactsOf", "reserved (id )?`context`", "id: \"context\"", "label: \"context\"",
  "\"context \\d", "\\bcontext \\d", "glance's context",
  "\"hunk\" \\| \"context\"", "return \"context\"", "context: \"text-muted\"", ": \"context\"$",
  "pre-rename", "before the station rename", "legacy", "LEGACY_", "PRE_RENAME", "deprecated", "alias",
  "tend-context-transfer-v1", "contexts-unavailable", "ContextsUnavailable", "The contexts directory is unavailable",
  "contexts\\.\\*", "\\^contexts\\\\\\.", "access: \"context\"", "\"context\" \\| \"user\"", "\"context\", or \"user\"", "context: true,",
  "contextsDirectory", "--contexts-directory", "--context\\b", "config/tend/contexts", "tend\\.context\\.ts", "context-builder",
  "context\\.mjs", "context-pins", "context-changes", "context-builds", "context-loads", "owned-contexts-v1", "remote-context-ownership-v1",
  "\\[\"contexts\", \"hosted-stations\"\\]", "contexts: stations", "TendNonToolKey",
  "traceCorrelation", "Compact the context", "label \"context\" is printed", "Context [\\d,]+ tokens", "`Context \\$\\{choice",
  "\"contexts/\\*\\*", "`id` \\(`context`\\)", "rewriting context", "tend\\.new-context", "TEND_CONTEXT_(TEMPLATES|DRAFTS)", "\"context-drafts\"", "context-replacements",
  "verified in this context", "in their own context", "contexts: Tend<", "contexts_unavailable", "renamedKey\\(value, \"context\"", "check\\.context",
].join("|"))

/** Readers that accept old data's spelling, scoped to their files. */
const READERS: readonly (readonly [RegExp, string])[] = [
  [/^apps\/daemon\/src\/machines\/remote-hosting\.ts$/, "a host manifest's `contextId`"],
  [/^examples\/stations\/brian\/lib\/(roster-shape\.ts|worker-roster\.test\.ts)$/, "a roster's station origin and desk target"],
  [/^packages\/renderer\/src\/boards\/board-preferences(\.detached\.test)?\.ts$/, "a stored board's focus and detached windows"],
  [/^examples\/stations\/brian\/stations\/workers\/replacement\/station-replacement(\.test)?\.ts$/, "a replacement staged before the rename"],
  [/^apps\/daemon\/src\/sessions\/session-mail\.test\.ts$/, "a send's id hashed as before the rename"],
  [/^apps\/daemon\/src\/stations\/station-source-publications\.test\.ts$/, "custody kept in the pre-rename spelling"],
]
const OLD_DATA = /contextId|kind: "context"|kind === "context"|window kind "context"|\{ context, desk \}|contexts-root-children/

const TOKEN = /[A-Za-z0-9_$]*[Cc][Oo][Nn][Tt][Ee][Xx][Tt][A-Za-z0-9_$]*/g

const trackedFiles = async (): Promise<string[]> => {
  const listing = Bun.spawnSync(["git", "ls-files", "--", ...ROOTS], { cwd: ROOT }).stdout.toString()
  return listing.split("\n").filter((path) => EXTENSIONS.test(path) && !path.includes("/fixtures/"))
}

test("every `context` left in current source is another sense, old data, or an alias", async () => {
  const unplaced: string[] = []
  for (const path of await trackedFiles()) {
    if (FILES.some(([pattern]) => pattern.test(path))) continue
    const reader = READERS.some(([pattern]) => pattern.test(path))
    const text = await readFile(join(ROOT, path), "utf8").catch(() => "")
    text.split("\n").forEach((line, index) => {
      const tokens = line.match(TOKEN) ?? []
      const stray = tokens.filter((token) => !IDENTIFIERS.has(token))
      if (stray.length > 0 && !LINES.test(line) && !(reader && OLD_DATA.test(line))) unplaced.push(`${path}:${index + 1}: ${line.trim().slice(0, 160)}`)
    })
  }
  expect(unplaced).toEqual([])
})
