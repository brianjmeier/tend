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
  "context window", "context-window", "model'?s context", "model context", "\\bcontext (percentage|reading|limit|length|size|fill|usage)",
  "React context", "\\.Provider\\b", "context menu", "Context menu", "context-menu", "Context actions",
  "execution context", "[Dd]iagnostic", "trace context", "traceparent", "secure context", "SECURE context",
  "statusCheckRollup", "StatusContext", "__typename", "context: \"deploy", "context state \\}",
  "tauri::", "std::task", "\\bPoll\\b", "from_waker", "cx: &mut Context", "--no-context-files",
  "portable context", "the program rewrites its context", "the context carries the two facts", "context\\.resume", "context\\?: \\{ readonly resume",
  "context: \\{ readonly commandId", "RESERVED_CHIPS", "printFactsOf", "reserved (id )?`context`", "id: \"context\"", "label: \"context\"",
  "\"context \\d", "\\bcontext \\d", "glance's context",
  "\"hunk\" \\| \"context\"", "return \"context\"", "context: \"text-muted\"", ": \"context\"$",
    "tend-context-transfer-v1", "contexts-unavailable", "ContextsUnavailable", "The contexts directory is unavailable",
  "contexts\\.\\*", "\\^contexts\\\\\\.", "access: \"context\"", "\"context\" \\| \"user\"", "\"context\", or \"user\"", "context: true,",
  "contextsDirectory", "--contexts-directory", "--context\\b", "config/tend/contexts", "tend\\.context\\.ts", "context-builder",
  "contexts: stations", "TendNonToolKey", "spelled === \"context\"",
  "traceCorrelation", "Compact the context", "compacted context", "compaction", "prior context", "label \"context\" is printed", "Context [\\d,]+ tokens", "`Context \\$\\{choice",
  "\"contexts/\\*\\*", "`id` \\(`context`\\)", "rewriting context", "tend\\.new-context", "TEND_CONTEXT_(TEMPLATES|DRAFTS)", "\"context-drafts\"", "context-replacements",
  "verified in this context", "in their own context", "contexts: Tend<", "contexts_unavailable", "check\\.context",
].join("|"))

/** Old data's spelling and the aliases, allowed only in the file that
 *  handles them and only on lines that say so. */
const OLD_DATA = /contextId|kind: "context"|kind === "context"|window kind "context"|\{ context, desk \}|contexts-root-children|"context", "station"/
const SCOPED: readonly (readonly [RegExp, RegExp, string])[] = [
  [/^examples\/stations\/brian\/lib\/(roster-shape\.ts|worker-roster\.test\.ts)$/, OLD_DATA, "a roster's station origin and desk target"],
  [/^packages\/renderer\/src\/boards\/board-preferences(\.detached\.test)?\.ts$/, OLD_DATA, "a stored board's focus and detached windows"],
  [/^examples\/stations\/brian\/stations\/workers\/replacement\/station-replacement(\.test)?\.ts$/, OLD_DATA, "a replacement staged before the rename"],
  [/^apps\/daemon\/src\/sessions\/session-mail\.test\.ts$/, OLD_DATA, "a send's id hashed as before the rename"],
  [/^apps\/daemon\/src\/stations\/station-source-publications\.test\.ts$/, OLD_DATA, "custody kept in the pre-rename spelling"],
  [/^apps\/daemon\/src\/stations\/install-station-types\.ts$/, /before the station rename is still `contexts\/`/, "editor types cover a kept pre-rename root"],
  [/^native\/tend-shell\/src\/desktop\/initial-sources\.rs$/, /contextsRoot/, "a receipt written before the rename"],
  [/^native\/tend-shell\/src\/desktop\/settings\.rs$/, /legacy_root|legacy root|pre-rename `contexts` root/, "the default keeps a pre-rename root"],
  [/^packages\/tend\/src\/catalogue\.ts$/, /deprecated `contexts` alias/, "the one-alpha tool alias"],
]

const TOKEN = /[A-Za-z0-9_$]*[Cc][Oo][Nn][Tt][Ee][Xx][Tt][A-Za-z0-9_$]*/g

/** Every current source line that says `context`, as `path:line:text`, from one `git grep`. */
const contextLines = (): string[] => {
  const listing = Bun.spawnSync(["git", "grep", "-n", "-i", "-I", "context", "--", ...ROOTS], { cwd: ROOT }).stdout.toString()
  return listing.split("\n").filter((row) => row !== "")
}

test("every `context` left in current source is another sense, old data, or an alias", () => {
  const unplaced = contextLines().filter((row) => {
    const [path = "", number = "", ...rest] = row.split(":")
    const line = rest.join(":")
    const isOurs = EXTENSIONS.test(path) && !path.includes("/fixtures/") && !FILES.some(([pattern]) => pattern.test(path))
    const isScoped = SCOPED.some(([file, lines]) => file.test(path) && lines.test(line))
    const stray = (line.match(TOKEN) ?? []).filter((token) => !IDENTIFIERS.has(token))
    return isOurs && number !== "" && stray.length > 0 && !LINES.test(line) && !isScoped
  })
  expect(unplaced).toEqual([])
})
