import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

function cssRule(css, selector) {
	const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const match = css.match(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`));
	assert.ok(match, `${selector} rule exists`);
	return match[1];
}

function cssRuleAfter(css, marker, selector) {
	const markerIndex = css.indexOf(marker);
	assert.notEqual(markerIndex, -1, `${marker} exists`);
	return cssRule(css.slice(markerIndex), selector);
}

function readRendererSources() {
	const root = "react-app";
	const sources = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
			} else if (/\.(html|js|jsx|ts|tsx|css)$/.test(entry.name)) {
				sources.push(read(full));
			}
		}
	};
	walk(root);
	return sources.join("\n");
}

test("React renderer is the Tend app target", () => {
	const pkg = JSON.parse(read("package.json"));
	assert.equal(pkg.scripts["renderer:dev"], "bash scripts/tend-app react-dev");
	assert.equal(pkg.scripts["renderer:check"], "bash scripts/tend-app react-check");
	assert.equal(pkg.scripts["renderer:build"], "bash scripts/tend-app react-build");
	assert.equal(pkg.scripts["renderer:preview"], "bash scripts/tend-app react-preview");
	assert.equal(pkg.scripts["app:qc"], undefined);
	assert.equal(pkg.scripts.css, undefined);
	assert.equal(pkg.scripts["css:watch"], undefined);
	assert.match(pkg.scripts.check, /npm run renderer:check/);
	assert.doesNotMatch(pkg.scripts.check, /app\/main\.js/);

	const vite = read("vite.config.ts");
	assert.match(vite, /root: "react-app"/);
	assert.match(vite, /outDir: "\.\.\/dist\/renderer"/);

	const tauri = JSON.parse(read("src-tauri/tauri.conf.json"));
	assert.equal(tauri.build.frontendDist, "../dist/renderer");

	const wrapper = read("scripts/tend-app");
	assert.doesNotMatch(wrapper, /side-by-side/);
	assert.match(wrapper, /Build the React app renderer into dist\/renderer/);

	const build = read("src-tauri/build.rs");
	assert.match(build, /fn build_react_renderer\(/);
	assert.match(build, /\.arg\("renderer:build"\)/);
	assert.doesNotMatch(build, /app\/styles\.css/);

	const tailwind = read("styles/input.css");
	assert.match(tailwind, /@source "\.\.\/react-app\/\*\*\/\*\.\{html,ts,tsx,js,jsx\}"/);
	assert.doesNotMatch(tailwind, /@source "\.\.\/app/);
});

test("legacy static renderer is quarantined outside the Tend app target", () => {
	assert.equal(existsSync("app"), false, "tend/app must not exist as a runnable renderer path");
	assert.match(read("reference/static-renderer/index.html"), /<main class="board-shell"/);
	assert.match(read("reference/static-renderer/main.js"), /invokeTend/);

	const pkg = JSON.parse(read("package.json"));
	const tauri = JSON.parse(read("src-tauri/tauri.conf.json"));
	assert.doesNotMatch(`${pkg.scripts.check}\n${tauri.build.frontendDist}`, /app\/main\.js|\.\.\/app/);

	const renderer = readRendererSources();
	assert.doesNotMatch(renderer, /app\/vendor|vendor\/core|\.\.\/app|reference\/static-renderer/);
});

test("React renderer keeps Tend boot and surface-click contracts", () => {
	const html = read("react-app/index.html");
	const app = read("react-app/src/App.tsx");
	const uiButton = read("react-app/src/components/ui/button.tsx");
	const collapsible = read("react-app/src/components/ui/collapsible.tsx");
	const dialog = read("react-app/src/components/ui/dialog.tsx");
	const dropdownMenu = read("react-app/src/components/ui/dropdown-menu.tsx");
	const select = read("react-app/src/components/ui/select.tsx");
	const sheet = read("react-app/src/components/ui/sheet.tsx");
	const input = read("react-app/src/components/ui/input.tsx");
	const textarea = read("react-app/src/components/ui/textarea.tsx");
	const tabs = read("react-app/src/components/ui/tabs.tsx");
	const tooltip = read("react-app/src/components/ui/tooltip.tsx");
	const toolbar = read("react-app/src/components/ui/toolbar.tsx");
	const toast = read("react-app/src/components/ui/toast.tsx");
	const radioGroup = read("react-app/src/components/ui/radio-group.tsx");
	const css = read("react-app/src/styles.css");
	const pkg = JSON.parse(read("package.json"));
	const state = read("react-app/src/state/useTendBoardData.ts");
	const shell = read("react-app/src/state/useTendShellState.ts");
	const overview = read("react-app/src/state/contextOverview.js");
	const sessionPane = read("react-app/src/state/sessionPane.js");
	const terminalLifecycle = read("react-app/src/state/usePaneTerminalLifecycle.ts");
	const modalState = read("react-app/src/state/modalState.js");
	const modalLayer = existsSync("react-app/src/state/useModalLayer.ts")
		? read("react-app/src/state/useModalLayer.ts")
		: "";
	const reviewDocsSurface = read("react-app/src/state/reviewDocsSurface.js");
	const sessionReview = read("react-app/src/state/sessionReview.js");
	const reviewLifecycle = read("react-app/src/state/useSessionReview.ts");

	assert.ok(
		html.indexOf("tend.theme") > -1 && html.indexOf("tend.theme") < html.indexOf('src="/src/main.tsx"'),
		"persisted theme must apply before the React module paints",
	);
	assert.match(app, /className="titlebar-drag"[^>]*data-tauri-drag-region/);
	assert.match(state, /createTendClient/);
	assert.match(state, /invokeTend\("tend_board_get"/);
	assert.match(state, /loadServeConfig/);
	assert.match(state, /base: base \?\? ""/);
	assert.match(state, /TAURI_UNAVAILABLE/);
	assert.match(state, /packages\/core\/src\/pane-layout\.js/);
	assert.match(state, /packages\/core\/src\/screen-model\.js/);
	assert.match(state, /addPane/);
	assert.match(state, /createWorkspace/);
	assert.match(state, /layoutFor/);
	assert.match(state, /reconcile/);
	assert.match(state, /buildContextOverview/);
	assert.match(state, /openSession/);
	assert.match(state, /buildSessionPane/);
	assert.match(overview, /contextScreen/);
	assert.match(overview, /classifyAttention/);
	assert.match(overview, /sessionTarget/);
	assert.match(sessionPane, /buildSessionPane/);
	assert.match(sessionPane, /agentTerminalId/);
	assert.match(sessionPane, /shellTerminalId/);
	assert.match(terminalLifecycle, /usePaneTerminalLifecycle/);
	assert.doesNotMatch(terminalLifecycle, /toggleShell/);
	assert.doesNotMatch(terminalLifecycle, /toggleFullscreen/);
	assert.doesNotMatch(modalState, /MODAL_TITLES|openModal|layerTitle|closeLayer|assertKnown/);
	assert.equal(existsSync("react-app/src/state/useModalLayer.ts"), false);
	assert.doesNotMatch(modalLayer, /CloseLayerOptions|restoreFocus\?: boolean|requestAnimationFrame|options\.restoreFocus|document\.getElementById/);
	assert.doesNotMatch(modalLayer, /closeTendLayer|restoreFocus\(/);
	assert.doesNotMatch(`${app}\n${modalState}\n${modalLayer}`, /openDropdown|TendDropdownId|profileMenuOpen|kind:\s*"dropdown"/);
	assert.match(reviewDocsSurface, /buildDocsSurface/);
	assert.match(sessionReview, /loadReviewSnapshot/);
	assert.match(sessionReview, /buildReviewDecisionRequest/);
	assert.match(sessionReview, /buildReviewFeedbackRequest/);
	assert.match(reviewLifecycle, /useSessionReview/);
	assert.doesNotMatch(app, /useModalLayer|TendLayer|OpenModal|LayerOverlay|ModalShell/);
	assert.match(dialog, /@radix-ui\/react-dialog/);
	assert.match(sheet, /@radix-ui\/react-dialog/);
	assert.match(sheet, /SheetPrimitive\.Root/);
	assert.match(sheet, /SheetPrimitive\.Trigger/);
	assert.match(sheet, /SheetPrimitive\.Close/);
	assert.match(sheet, /SheetPrimitive\.Content/);
	assert.match(collapsible, /@radix-ui\/react-collapsible/);
	assert.match(collapsible, /CollapsiblePrimitive\.Root/);
	assert.match(collapsible, /CollapsiblePrimitive\.Trigger/);
	assert.match(collapsible, /CollapsiblePrimitive\.Content/);
	assert.match(dropdownMenu, /@radix-ui\/react-dropdown-menu/);
	assert.match(select, /@radix-ui\/react-select/);
	assert.match(tabs, /@radix-ui\/react-tabs/);
	assert.equal(existsSync("react-app/src/components/ui/toggle.tsx"), false);
	assert.match(tooltip, /@radix-ui\/react-tooltip/);
	assert.match(tooltip, /TooltipPrimitive\.Provider/);
	assert.match(tooltip, /TooltipPrimitive\.Root/);
	assert.match(tooltip, /TooltipPrimitive\.Trigger/);
	assert.match(tooltip, /TooltipPrimitive\.Content/);
	assert.match(toolbar, /@radix-ui\/react-toolbar/);
	assert.match(toolbar, /ToolbarPrimitive\.Root/);
	assert.match(toolbar, /ToolbarPrimitive\.Button/);
	assert.match(toast, /@radix-ui\/react-toast/);
	assert.match(toast, /ToastPrimitive\.Provider/);
	assert.match(toast, /ToastPrimitive\.Root/);
	assert.match(toast, /ToastPrimitive\.Viewport/);
	assert.match(toast, /ToastPrimitive\.Description/);
	assert.match(toast, /ToastPrimitive\.Close/);
	assert.match(radioGroup, /@radix-ui\/react-radio-group/);
	assert.equal(pkg.dependencies["@radix-ui/react-toggle"], undefined);
	assert.equal(pkg.dependencies["@radix-ui/react-tooltip"], "^1.2.12");
	assert.equal(pkg.dependencies["@radix-ui/react-toolbar"], "^1.1.15");
	assert.equal(pkg.dependencies["@radix-ui/react-toast"], "^1.2.19");
	assert.doesNotMatch(css, /\.toggle-control/);
	assert.doesNotMatch(shell, /cycleProfile|cycleTheme/);
	assert.doesNotMatch(state, /cycleProfile/);
	assert.match(app, /import \{ Toolbar, ToolbarButton \} from "@\/components\/ui\/toolbar";/);
	assert.match(app, /import \{[\s\S]*Toast[\s\S]*ToastClose[\s\S]*ToastDescription[\s\S]*ToastProvider[\s\S]*ToastViewport[\s\S]*\} from "@\/components\/ui\/toast";/);
	assert.match(app, /import \{[\s\S]*Tooltip[\s\S]*TooltipContent[\s\S]*TooltipProvider[\s\S]*TooltipTrigger[\s\S]*\} from "@\/components\/ui\/tooltip";/);
	assert.match(app, /function ControlTooltip/);
	assert.match(app, /function SessionNotice/);
	assert.match(app, /const SESSION_NOTICE_DURATION_MS = 6_000;/);
	assert.match(app, /<ToastProvider swipeDirection="right" duration=\{SESSION_NOTICE_DURATION_MS\}>/);
	assert.match(app, /<TooltipProvider delayDuration=\{300\}>/);
	assert.match(app, /<ToastViewport className="session-toast-viewport" \/>/);
	assert.doesNotMatch(app, /\stitle=/, "React app controls must use Radix Tooltip instead of native title attributes");
	assert.match(app, /<ControlTooltip label="New context">[\s\S]*<DialogTrigger asChild>[\s\S]*id="new-context-button"/);
	assert.match(app, /<ControlTooltip label="Profile">[\s\S]*<DropdownMenuTrigger asChild>[\s\S]*id="profile-trigger"/);
	assert.match(app, /<ControlTooltip label="Theme">[\s\S]*<DropdownMenuTrigger asChild>[\s\S]*id="theme-trigger"/);
	assert.match(app, /<ControlTooltip label=\{context\.label\}>[\s\S]*<RadioGroupItem[\s\S]*className="sidebar-context-button"/);
	assert.match(app, /<ControlTooltip label=\{pane\.title\}>[\s\S]*<RadioGroupItem[\s\S]*className="workspace-pane-head"/);
	assert.match(app, /<ControlTooltip label="Terminal">[\s\S]*<TabsTrigger className="session-action-button" value="terminal"/);
	assert.match(app, /<ControlTooltip label="Shell">[\s\S]*<CollapsibleTrigger asChild>\s*<ToolbarButton[\s\S]*aria-label=\{terminal\.shellOpen \? "Close session shell" : "Open session shell"\}/);
	assert.doesNotMatch(app, /terminal\.toggleShell/);
	assert.match(app, /<ControlTooltip label="Fullscreen">[\s\S]*<SheetTrigger asChild>\s*<ToolbarButton[\s\S]*aria-label="Expand session view"/);
	assert.match(app, /<Toolbar className="context-action-row" aria-label=\{`\$\{monitor\.title\} actions`\}>/);
	assert.match(app, /<ToolbarButton\s*className="context-action-chip context-action-button"[\s\S]*aria-label=\{`\$\{action\}: \$\{monitor\.title\}`\}[\s\S]*onClick=\{\(\) => void handleClick\(\)\}/);
	assert.doesNotMatch(app, /<span className="context-action-chip" key=\{action\}>/);
	assert.match(app, /<Dialog open=\{open\} onOpenChange=\{setOpen\}>\s*<ControlTooltip label="Choose which PRs this monitor babysits \(opt-in\)">[\s\S]*<DialogTrigger asChild>\s*<ToolbarButton[\s\S]*id=\{triggerId\}[\s\S]*className="context-action-chip context-action-button"[\s\S]*aria-label=\{`Watch PRs for \$\{monitor\.title\}`\}/);
	assert.match(app, /<ModalDialogContent heading="Watch PRs" id=\{triggerId\}>[\s\S]*<WatchPrsModal[\s\S]*monitorId=\{monitor\.id\}[\s\S]*monitorTitle=\{monitor\.title\}[\s\S]*watchedPrs=\{monitor\.watchedPrs \?\? \[\]\}/);
	assert.doesNotMatch(app, /<ToolbarButton asChild>\s*<DialogTrigger asChild>\s*<Button[\s\S]{0,240}id=\{triggerId\}/);
	assert.match(app, /<Toolbar className="review-decision-row" aria-label="Review decisions">[\s\S]*onClick=\{refreshReview\}[\s\S]*onClick=\{\(\) => void decide\("approve"\)\}[\s\S]*onClick=\{\(\) => void decide\("reject"\)\}/);
	assert.match(app, /<ToolbarButton className="review-decision-button review-reject-button" disabled=\{decisionsDisabled\}[\s\S]*Reject &amp; restore/);
	assert.doesNotMatch(app, /<div className="review-decision-row" aria-label="Review decisions">/);
	assert.doesNotMatch(app, /<Button className="review-decision-button"/);
	assert.match(app, /<Toolbar className="review-decision-row" aria-label="Docs actions" aria-describedby=\{surface\.availability\.id\}>[\s\S]*<ToolbarButton className="review-decision-button" disabled type="button">[\s\S]*Submit answers/);
	assert.doesNotMatch(app, /<Button className="review-decision-button" disabled size="compact" type="button" variant="plain">[\s\S]*Submit answers/);
	assert.match(app, /\{terminalVisible && \(session\.notice \|\| session\.activityMessage\) \? \(\s*<SessionNotice message=\{session\.notice \|\| session\.activityMessage\} \/>/);
	assert.doesNotMatch(app, /<p className="session-notice"/);
	assert.match(app, /ProfileDropdownContent/);
	assert.equal(existsSync("react-app/src/components/ui/toggle-group.tsx"), false, "required board selections must use RadioGroup, not ToggleGroup");
	assert.equal(existsSync("react-app/src/components/SurfaceButton.tsx"), false, "surface buttons must use the shared Button primitive");
	assert.doesNotMatch(app, /SurfaceButton|ariaLabel=|ariaControls=|ariaExpanded=|ariaHaspopup=/);
	assert.doesNotMatch(app, /className="ui-button surface-button/);
	assert.match(app, /<DropdownMenuTrigger asChild>\s*<Button[\s\S]*id="profile-trigger"[\s\S]*className="status-control"/);
	assert.match(app, /<DropdownMenuTrigger asChild>\s*<Button[\s\S]*id="theme-trigger"[\s\S]*className="status-control theme-control"/);
	assert.doesNotMatch(app, /openModal\("new-context"/);
	assert.doesNotMatch(app, /openModal\("add-remote"/);
	assert.doesNotMatch(app, /layer\.id === "model-picker"|ModelPickerModal|model-default-option/);
	assert.doesNotMatch(app, /openModal\("model-picker", \{ returnFocusId: "new-context-button" \}\)/);
	assert.doesNotMatch(app, /openModal\("watch-prs"/);
	assert.match(app, /ReviewSurfacePanel/);
	assert.match(app, /DocsSurfacePanel/);
	assert.match(app, /<ToolbarButton[\s\S]*className="review-decision-button"/);
	assert.match(app, /<Button[\s\S]*className="modal-close-button"/);
	assert.match(app, /<Button[\s\S]*className="modal-primary-action"/);
	assert.match(app, /<Button[\s\S]*className="modal-secondary-action"/);
	assert.doesNotMatch(app, /document\.getElementById|returnFocusId|returnFocusRef/);
	assert.doesNotMatch(modalLayer, /ReturnFocusRef|returnFocusRef|Omit<TendLayer, "returnFocusRef">/);
	assert.match(app, /import \{[\s\S]*DialogTrigger[\s\S]*\} from "@\/components\/ui\/dialog";/);
	assert.doesNotMatch(app, /<Dialog open=\{layer\.layer\?\.kind === "modal"\} onOpenChange=\{\(open\) => !open && layer\.closeLayer\(\)\}>/);
	assert.doesNotMatch(app, /<Dialog open onOpenChange=\{\(open\) => !open && closeLayer\(\)\}>/);
	assert.match(app, /<Dialog open=\{newContextOpen\} onOpenChange=\{setNewContextOpen\}>\s*<ControlTooltip label="New context">[\s\S]*<DialogTrigger asChild>\s*<Button[\s\S]*id="new-context-button"/);
	assert.match(app, /<ModalDialogContent heading="New context" id="new-context">[\s\S]*<NewContextModal createContext=\{createContext\} listModels=\{listModels\} onDone=\{\(\) => setNewContextOpen\(false\)\} \/>/);
	assert.match(app, /<Dialog open=\{open\} onOpenChange=\{setOpen\}>\s*<ControlTooltip label="Choose which PRs this monitor babysits \(opt-in\)">[\s\S]*<DialogTrigger asChild>\s*<ToolbarButton[\s\S]*id=\{triggerId\}/);
	assert.match(app, /<ModalDialogContent heading="Watch PRs" id=\{triggerId\}>[\s\S]*<WatchPrsModal[\s\S]*monitorId=\{monitor\.id\}[\s\S]*watchedPrs=\{monitor\.watchedPrs \?\? \[\]\}/);
	assert.doesNotMatch(app, /<DialogTrigger asChild>\s*<Button[\s\S]{0,240}id=\{triggerId\}[\s\S]{0,400}openModal\("watch-prs", \{/);
	assert.match(app, /const profileTriggerRef = useRef<HTMLButtonElement>\(null\);/);
	assert.match(app, /<Dialog open=\{addRemoteOpen\} onOpenChange=\{setAddRemoteOpen\}>[\s\S]*<DropdownMenu modal=\{false\}>[\s\S]*ref=\{profileTriggerRef\}[\s\S]*id="profile-trigger"[\s\S]*<ProfileDropdownContent[\s\S]*onAddRemote=\{\(\) => setAddRemoteOpen\(true\)\}/);
	assert.match(app, /<ModalDialogContent[\s\S]*heading="Add SSH connection"[\s\S]*id="add-remote"[\s\S]*onCloseAutoFocus=\{\(event\) => \{[\s\S]*event\.preventDefault\(\);[\s\S]*profileTriggerRef\.current\?\.focus\(\);[\s\S]*\}\}[\s\S]*>[\s\S]*<AddRemoteModal addRemote=\{addRemote\} onDone=\{\(\) => setAddRemoteOpen\(false\)\} \/>/);
	assert.doesNotMatch(app, /<DialogTrigger asChild key=\{item\.id\}>\s*<DropdownMenuItem className="dropdown-action-row">/);
	assert.match(app, /<DropdownMenuItem[\s\S]{0,120}className="dropdown-action-row"[\s\S]{0,120}onSelect=\{onAddRemote\}/);
	assert.doesNotMatch(app, /<DropdownMenuItem[\s\S]{0,160}className="dropdown-action-row"[\s\S]{0,160}event\.preventDefault\(\)/);
	assert.doesNotMatch(app, /onOpenAutoFocus|layer\.initialFocusId|document\.getElementById\(layer\.initialFocusId\)/);
	assert.doesNotMatch(`${modalState}\n${modalLayer}`, /MODAL_INITIAL_FOCUS|modalInitialFocusId|initialFocusId/);
	assert.match(app, /<Input[\s\S]*id="context-name"[\s\S]*autoFocus/);
	assert.match(app, /<Input[\s\S]*id="remote-manual-target"[\s\S]*autoFocus/);
	assert.match(app, /<Button className="modal-secondary-action" id="watch-prs-cancel"[\s\S]*autoFocus/);
	assert.match(app, /<DialogClose asChild>\s*<Button className="modal-secondary-action"/);
	assert.doesNotMatch(app, /<Button className="modal-secondary-action"[\s\S]{0,160}onClick=\{\(\) => closeLayer\(\)\}/);
	assert.match(app, /id="watch-prs-cancel"/);
	assert.doesNotMatch(app, /<Button className="modal-secondary-action" id="watch-prs-close"/);
	assert.doesNotMatch(app, /<AddRemoteModal closeLayer=\{closeLayer\}/);
	assert.doesNotMatch(app, /<WatchPrsModal closeLayer=\{closeLayer\}/);
	for (const className of [
		"review-decision-button",
		"modal-close-button",
		"modal-primary-action",
		"modal-secondary-action",
	]) {
		assert.doesNotMatch(app, new RegExp(`<button[^>]*className="${className}"`));
	}
	assert.match(app, /import \{ Input \} from "@\/components\/ui\/input";/);
	assert.match(app, /import \{ Textarea \} from "@\/components\/ui\/textarea";/);
	assert.match(app, /import \{ Label \} from "@\/components\/ui\/label";/);
	assert.match(app, /<Label htmlFor=\{`\$\{surface\.askForm\.id\}-\$\{question\.id\}`\}>\{question\.label\}<\/Label>/);
	assert.match(app, /<Label htmlFor=\{inputId\}>\{form\.label\}<\/Label>/);
	assert.match(app, /<Label className="modal-field" htmlFor="context-name">[\s\S]*<Input[\s\S]*id="context-name"/);
	assert.match(app, /<Label className="modal-field" htmlFor="context-intent">[\s\S]*<Textarea[\s\S]*id="context-intent"/);
	assert.match(app, /<Label className="modal-field" htmlFor="remote-manual-name">[\s\S]*<Input id="remote-manual-name"/);
	assert.match(app, /<Label className="modal-field" htmlFor="remote-manual-target">[\s\S]*<Input[\s\S]{0,80}id="remote-manual-target"/);
	assert.match(app, /<Label className="modal-field" htmlFor="remote-manual-state">[\s\S]*<Input[\s\S]{0,80}id="remote-manual-state"/);
	assert.doesNotMatch(app, /<label\b/);
	assert.match(app, /<Input[\s\S]*id=\{inputId\}[\s\S]*className="new-session-input"/);
	assert.match(app, /<Input[\s\S]*id="context-name"/);
	assert.match(app, /<Textarea id=\{`review-comment-\$\{session\.id\}`\}[\s\S]*maxLength=\{10_000\}/);
	assert.match(app, /<Textarea[\s\S]*id=\{`\$\{surface\.askForm\.id\}-\$\{question\.id\}`\}/);
	assert.match(app, /<Textarea[\s\S]*id="context-intent"/);
	assert.match(app, /<Input[\s\S]*id="remote-manual-name"/);
	assert.match(app, /<Input[\s\S]*id="remote-manual-target"/);
	assert.match(app, /<Input[\s\S]*id="remote-manual-state"/);
	assert.doesNotMatch(app, /<input(?![^>]*type="hidden")/);
	assert.doesNotMatch(app, /<textarea/);
	assert.match(app, /QuestionChoiceSelect/);
	const questionChoiceSelect = app.match(/function QuestionChoiceSelect[\s\S]*?function TerminalWell/)?.[0] ?? "";
	assert.match(questionChoiceSelect, /const options: string\[\] = questionChoiceOptions\(question\);/);
	assert.match(questionChoiceSelect, /const normalizedValue = normalizeQuestionChoiceValue\(question\);/);
	assert.match(questionChoiceSelect, /const \[selectedValue, setSelectedValue\] = useState\(normalizedValue\)/);
	assert.match(questionChoiceSelect, /setSelectedValue\(normalizedValue\)/);
	assert.match(questionChoiceSelect, /}, \[normalizedValue, optionsKey, question\.id\]\);/);
	assert.match(questionChoiceSelect, /<Select value=\{selectedValue\} onValueChange=\{setSelectedValue\} name=\{inputId\} disabled=\{disabled \|\| options\.length === 0\}>/);
	assert.match(questionChoiceSelect, /className="docs-choice-picker"/);
	assert.doesNotMatch(questionChoiceSelect, /aria-controls=/);
	assert.doesNotMatch(questionChoiceSelect, /className="chevron"/);
	assert.doesNotMatch(questionChoiceSelect, /<select|<option/);
	assert.match(app, /<Tabs[\s\S]*value=\{terminal\.surface\}[\s\S]*onValueChange=\{handleSurfaceChange\}/);
	assert.match(app, /<TabsList className="session-surface-tabs" aria-label=\{\`\$\{session\.title\} surfaces\`\}>/);
	assert.match(app, /<TabsTrigger className="session-action-button" value="terminal"/);
	assert.match(app, /<TabsTrigger className="session-action-button" value="review"/);
	assert.match(app, /<TabsTrigger className="session-action-button" value="docs"/);
	assert.match(app, /<Toolbar className="session-command-row" aria-label=\{\`\$\{session\.title\} commands\`\}>/);
	assert.match(app, /<CollapsibleTrigger asChild>\s*<ToolbarButton[\s\S]*className="session-action-button"[\s\S]*aria-label=\{terminal\.shellOpen \? "Close session shell" : "Open session shell"\}[\s\S]*aria-expanded=\{terminal\.shellOpen\}/);
	assert.doesNotMatch(app, /<CollapsibleTrigger[\s\S]{0,180}<Button/);
	assert.doesNotMatch(app, /terminal\.toggleShell/);
	assert.match(app, /<SheetTrigger asChild>\s*<ToolbarButton[\s\S]*className="session-action-button"[\s\S]*aria-label="Expand session view"[\s\S]*aria-expanded=\{terminal\.fullscreen\}/);
	assert.match(app, /<SheetClose asChild>\s*<ToolbarButton[\s\S]*className="session-action-button"[\s\S]*aria-label="Exit full session view"[\s\S]*aria-expanded=\{terminal\.fullscreen\}/);
	assert.doesNotMatch(app, /aria-label="Exit session"/);
	assert.match(app, /<ToolbarButton\s*className="session-action-button session-stop-button"[\s\S]*aria-label="Stop session"[\s\S]*disabled=\{stopping\}[\s\S]*onClick=\{\(\) => void stopSession\(\)\}/);
	assert.doesNotMatch(app, /<ToolbarButton asChild>\s*<(CollapsibleTrigger|SheetTrigger|SheetClose)/);
	assert.match(app, /<(SheetTrigger|SheetClose)\b/);
	assert.doesNotMatch(app, /<ToolbarButton(?![^>]*asChild)[\s\S]{0,160}<Button/);
	assert.doesNotMatch(app, /<(CollapsibleTrigger|SheetTrigger|SheetClose)(?![^>]*asChild)[\s\S]{0,180}<Button/);
	assert.doesNotMatch(app, /<Toolbar[^>]*>\s*<TabsList/);
	assert.match(app, /<TabsContent value="terminal" className="session-tab-panel session-terminal-tab-panel"/);
	assert.match(app, /<TabsContent value="review" className="session-tab-panel"/);
	assert.match(app, /<TabsContent value="docs" className="session-tab-panel"/);
	assert.doesNotMatch(app, /pressed=\{terminal\.surface === "(review|docs)"\}/);
	assert.doesNotMatch(terminalLifecycle, /current === next \? "terminal" : next/);
	assert.doesNotMatch(app, /import \{ Toggle \} from "@\/components\/ui\/toggle";/);
	assert.match(app, /import \{ Collapsible, CollapsibleContent, CollapsibleTrigger \} from "@\/components\/ui\/collapsible";/);
	assert.match(app, /<Collapsible open=\{terminal\.shellOpen\} onOpenChange=\{terminal\.setShellOpen\} asChild>/);
	assert.match(app, /<CollapsibleTrigger asChild>\s*<ToolbarButton[\s\S]*className="session-action-button"[\s\S]*aria-label=\{terminal\.shellOpen \? "Close session shell" : "Open session shell"\}/);
	assert.match(app, /<Button[\s\S]*className="session-back-button"[\s\S]*size="icon"/);
	assert.match(app, /<ToolbarButton[\s\S]*className="session-action-button"/);
	assert.match(app, /<ToolbarButton\s*className="session-action-button session-stop-button"/);
	assert.match(app, /<div className="session-terminals" data-shell-open=\{terminal\.shellOpen \? "true" : "false"\}>/);
	assert.match(app, /<CollapsibleContent className="session-shell-panel">[\s\S]*<TerminalWell[\s\S]*onInput=\{\(data\) => terminal\.sendTerminalInput\("shell", data\)\}[\s\S]*terminal=\{terminal\.terminals\.shell\}/);
	assert.doesNotMatch(app, /terminal\.shellOpen \? \([\s\S]*<TerminalWell terminal=\{terminal\.terminals\.shell\}/);
	assert.match(app, /import \{ Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger \} from "@\/components\/ui\/sheet";/);
	assert.match(app, /<Sheet open=\{terminal\.fullscreen\} onOpenChange=\{terminal\.setFullscreen\}>/);
	assert.match(app, /<SheetTrigger asChild>\s*<ToolbarButton[\s\S]*aria-label="Expand session view"[\s\S]*aria-expanded=\{terminal\.fullscreen\}/);
	assert.match(app, /<SheetContent className="session-fullscreen-content"/);
	assert.match(app, /<SheetTitle className="sr-only">\{session\.title\} full session view<\/SheetTitle>/);
	assert.match(app, /<SheetClose asChild>\s*<ToolbarButton[\s\S]*aria-label="Exit full session view"[\s\S]*aria-expanded=\{terminal\.fullscreen\}/);
	assert.doesNotMatch(app, /onClick=\{\(\) => terminal\.setFullscreen\((true|false)\)\}/);
	assert.doesNotMatch(app, /<(Button|Toggle)[\s\S]{0,180}(pressed|onPressedChange)=/);
	assert.doesNotMatch(app, /data-fullscreen/);
	assert.doesNotMatch(css, /\.session-panel\[data-fullscreen="true"\]/);
	assert.doesNotMatch(app, /<SurfaceButton[\s\S]{0,260}>\s*(Shell|Full)\s*<\/SurfaceButton>/);
	assert.match(app, /<RadioGroup[\s\S]*className="sidebar-contexts"[\s\S]*value=\{activeContext\.id\}[\s\S]*onValueChange=\{selectContext\}/);
	assert.match(app, /<RadioGroupItem[\s\S]*className="sidebar-context-button"[\s\S]*value=\{context\.id\}/);
	assert.doesNotMatch(app, /<SurfaceButton[\s\S]{0,260}className="sidebar-context-button"[\s\S]{0,260}pressed=\{isActive\}/);
	assert.match(app, /<div[\s\S]*className="tend-workspace"[\s\S]*data-n=\{panes\.length\}[\s\S]*data-layout=\{activePane\.layout\}[\s\S]*aria-label="Workspace"/);
	assert.doesNotMatch(app, /<RadioGroup[\s\S]*className="tend-workspace"/);
	assert.match(app, /<RadioGroup[\s\S]*className="workspace-pane-selector"[\s\S]*value=\{activePaneId\}[\s\S]*onValueChange=\{selectPane\}/);
	assert.match(app, /<RadioGroupItem[\s\S]*className="workspace-pane-head"[\s\S]*value=\{pane\.id\}/);
	assert.doesNotMatch(app, /contextId && selectContext|paneId && selectPane|<ToggleGroup|<ToggleGroupItem/);
	assert.doesNotMatch(app, /<SurfaceButton[\s\S]{0,260}className="workspace-pane-head"[\s\S]{0,260}pressed=\{isActive\}/);
	assert.doesNotMatch(state, /eval\(/);
	assert.match(uiButton, /forwardRef<HTMLButtonElement/);
	assert.match(uiButton, /@radix-ui\/react-slot/);
	assert.match(uiButton, /asChild\?: boolean/);
	assert.match(uiButton, /variant\?: "surface" \| "plain"/);
	assert.match(uiButton, /size\?: "default" \| "compact" \| "icon"/);
	assert.match(uiButton, /surface: "surface-button"/);
	assert.match(uiButton, /compact: "ui-button-size-compact"/);
	assert.match(uiButton, /icon: "ui-button-size-icon"/);
	assert.match(select, /SelectPrimitive\.Icon[\s\S]*className="chevron"/);
	assert.match(select, /SelectPrimitive\.ScrollUpButton[\s\S]*className="select-scroll-button"/);
	assert.match(select, /SelectPrimitive\.ScrollDownButton[\s\S]*className="select-scroll-button"/);
	assert.match(select, /SelectPrimitive\.ItemIndicator[\s\S]*className="select-item-indicator"/);
	assert.match(input, /forwardRef<HTMLInputElement/);
	assert.match(input, /className=\{cn\("ui-input", className\)\}/);
	assert.match(textarea, /forwardRef<HTMLTextAreaElement/);
	assert.match(textarea, /className=\{cn\("ui-textarea", className\)\}/);
	assert.doesNotMatch(app, /role=["']button["']/);
	assert.match(app, /data-layout=\{[^}]*layout/);
	assert.match(css, /\.tend-workspace\[data-n="1"\]/);
	assert.match(css, /\.tend-workspace\[data-layout="vertical"\]/);
	assert.match(css, /\.tend-workspace\[data-layout="main-stacked"\]/);
	assert.match(css, /\.tend-workspace\[data-layout="grid"\]/);
	assert.match(css, /\.tend-workspace\[data-layout="full"\]/);
	assert.match(app, /Open \$\{context\.label\} in a new pane/);
	assert.match(app, /ContextOverview/);
	assert.match(app, /context-session-row/);
	assert.match(app, /SessionPane/);
	assert.match(app, /TerminalWell/);
	assert.match(app, /session-activity-chip/);
	assert.match(app, /session-action-button/);
	assert.match(css, /\.surface-button[\s\S]*width: 100%;/);
	assert.match(css, /\.surface-button[\s\S]*border-radius: 0;/);
	assert.match(css, /\.surface-button:focus-visible[\s\S]*var\(--ring\)/);
	assert.match(cssRule(css, ".ui-button"), /min-height:\s*36px;/);
	assert.match(cssRule(css, ".ui-button"), /min-width:\s*36px;/);
	assert.match(css, /\.modal-scrim/);
	assert.match(css, /\.modal-shell[\s\S]*var\(--shadow-pop\)/);
	assert.match(css, /\.profile-dropdown/);
	assert.match(cssRule(css, ".model-option-list"), /z-index:\s*var\(--z-dropdown\);/);
	assert.match(css, /\.select-scroll-button/);
	assert.match(css, /\.select-item-indicator/);
	assert.match(cssRule(css, ".model-inline-picker"), /z-index:\s*calc\(var\(--z-modal\) \+ 1\);/);
	assert.doesNotMatch(cssRule(css, ".docs-choice-picker"), /z-index:\s*calc\(var\(--z-modal\) \+ 1\);/);
	assert.match(css, /\.context-action-button[\s\S]*width: auto;/);
	assert.match(cssRule(css, ".ui-button.ui-button-size-compact"), /min-height:\s*36px;/);
	assert.match(cssRule(css, ".ui-button.ui-button-size-icon"), /width:\s*36px;/);
	assert.match(cssRule(css, ".ui-button.ui-button-size-icon"), /height:\s*36px;/);
	assert.match(cssRule(css, ".session-action-button"), /min-height:\s*36px;/);
	assert.match(cssRule(css, ".session-command-row"), /display:\s*flex;/);
	assert.match(cssRule(css, ".context-action-button"), /min-height:\s*32px;/);
	assert.doesNotMatch(css, /\.context-action-button:hover\s*\{/);
	assert.match(cssRule(css, ".context-action-button:hover:not(:disabled)"), /border-color:\s*var\(--accent\);/);
	assert.match(cssRule(css, ".sidebar-context-row"), /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*36px;/);
	assert.match(cssRule(css, ".sidebar-footer-button"), /min-height:\s*36px;/);
	assert.match(cssRule(css, ".session-back-button"), /min-height:\s*36px;/);
	assert.match(cssRule(css, ".session-notice-close"), /width:\s*36px;/);
	assert.match(cssRule(css, ".session-notice-close"), /height:\s*36px;/);
	assert.match(cssRule(css, ".status-control"), /min-height:\s*36px;/);
	assert.match(cssRule(css, ".tend-statusbar"), /height:\s*40px;/);
	assert.match(cssRule(css, ".review-decision-button"), /min-height:\s*32px;/);
	assert.match(cssRule(css, ".modal-primary-action,\n.modal-secondary-action"), /min-height:\s*32px;/);
	assert.match(cssRule(css, ".select-scroll-button"), /min-height:\s*32px;/);
	assert.match(cssRule(css, ".tooltip-layer"), /z-index:\s*var\(--z-tooltip\);/);
	assert.match(app, /<Button[\s\S]*className="sidebar-split-button"[\s\S]*size="icon"/);
	assert.match(app, /<Button[\s\S]*className="sidebar-footer-button"[\s\S]*size="compact"/);
	assert.match(app, /<Button[\s\S]*className="context-action-chip context-action-button"[\s\S]*size="compact"/);
	assert.match(app, /<ToolbarButton[\s\S]*className="review-decision-button"/);
	assert.match(app, /<Button[\s\S]*className="modal-primary-action"[\s\S]*size="compact"/);
	assert.match(app, /<Button[\s\S]*className="modal-secondary-action"[\s\S]*size="compact"/);
	assert.match(css, /\.session-panel[\s\S]*var\(--term-bg\)/);
	assert.match(css, /\.session-fullscreen-layer[\s\S]*z-index:\s*var\(--z-session-fullscreen\);/);
	assert.match(css, /\.session-fullscreen-content[\s\S]*position:\s*fixed;[\s\S]*inset:\s*0;/);
	assert.match(css, /\.session-terminals\[data-shell-open="true"\]/);
	assert.match(css, /\.session-review-surface/);
	assert.match(css, /\.review-decision-button/);
	assert.match(css, /\.docs-preview-line/);
	assert.doesNotMatch(css, /\.session-notice\s*\{/);
	assert.match(cssRule(css, ".session-toast-viewport"), /z-index:\s*var\(--z-session-notice\);/);
	assert.match(cssRule(css, ".session-notice-toast"), /pointer-events:\s*auto;/);
	assert.match(
		css,
		/\.tend-workspace[\s\S]*padding: 32px var\(--space-2\) var\(--space-2\);/,
		"workspace panes must clear the 28px titlebar drag strip so full button surfaces are clickable",
	);
	assert.match(cssRule(css, ".tend-sidebar"), /padding-top:\s*26px;/);
	assert.match(
		cssRuleAfter(css, "@media (max-width: 760px)", ".tend-sidebar"),
		/padding-top:\s*18px;/,
		"mobile sidebar controls must clear the 28px titlebar drag strip",
	);
});
