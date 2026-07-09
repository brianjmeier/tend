import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

import {
	isWatchPrsAction,
	profileMenuItems,
	watchPrChoices,
} from "../react-app/src/state/modalState.js";

const read = (path) => readFileSync(path, "utf8");

function cssRule(css, selector) {
	const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const match = css.match(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`));
	assert.ok(match, `${selector} rule exists`);
	return match[1];
}

test("React modal state is fully local to Radix Dialog roots", () => {
	const app = read("react-app/src/App.tsx");
	const modalState = read("react-app/src/state/modalState.js");

	assert.equal(existsSync("react-app/src/state/useModalLayer.ts"), false);
	assert.doesNotMatch(modalState, /MODAL_TITLES|openModal|layerTitle|closeLayer|assertKnown/);
	assert.doesNotMatch(app, /useModalLayer|TendLayer|OpenModal|LayerOverlay|ModalShell/);
	assert.doesNotMatch(app, /openModal\(|closeLayer\(|layer\.layer|layer\.openModal|layer\.closeLayer/);
	assert.doesNotMatch(app, /<Dialog open=\{layer\.layer\?\.kind === "modal"\}/);
	assert.match(app, /<Dialog open=\{open\} onOpenChange=\{setOpen\}>\s*<ControlTooltip label="Choose which PRs this monitor babysits \(opt-in\)">[\s\S]*<DialogTrigger asChild>\s*<ToolbarButton[\s\S]*id=\{triggerId\}[\s\S]*aria-label=\{`Watch PRs for \$\{monitor\.title\}`\}/);
	assert.match(app, /<ModalDialogContent heading="Watch PRs" id=\{triggerId\}>[\s\S]*<WatchPrsModal[\s\S]*monitorId=\{monitor\.id\}[\s\S]*monitorTitle=\{monitor\.title\}[\s\S]*watchedPrs=\{monitor\.watchedPrs \?\? \[\]\}/);
	assert.match(app, /function WatchPrsModal\(\{\s*actions,\s*contextId,\s*monitorId,\s*monitorTitle,\s*onDone,\s*open,\s*watchedPrs,\s*\}:/);
});

test("React profile menu rows stay data-only for the Radix dropdown", () => {
	const items = profileMenuItems([{ id: "local", label: "Local", location: "~/.pi/tend" }]);
	assert.deepEqual(items.map((item) => item.id), ["local", "add-remote"]);
	assert.equal("active" in items[0], false);
	assert.equal(items[1].kind, "action");
});

test("React profile rows select the clicked profile", () => {
	const items = profileMenuItems(
		[
			{ id: "local", label: "Local", location: "~/.pi/tend" },
			{ id: "ssh:box:~/.pi/tend", label: "Box", location: "box:~/.pi/tend" },
		],
	);

	assert.deepEqual(items.map((item) => item.id), ["local", "ssh:box:~/.pi/tend", "add-remote"]);
	assert.equal("active" in items[1], false);

	const app = read("react-app/src/App.tsx");
	const shell = read("react-app/src/state/useTendShellState.ts");
	const boardData = read("react-app/src/state/useTendBoardData.ts");
	assert.match(app, /<DropdownMenuRadioGroup value=\{activeProfile\.id\} onValueChange=\{selectProfile\}>/);
	assert.doesNotMatch(app, /cycleProfile\(\);\s*closeLayer\(\);/);
	assert.match(shell, /selectProfile: \(profileId: string\) => void/);
	assert.match(boardData, /selectProfile: \(profileId: string\) => void/);
});

test("React dropdowns close on outside pointer without stealing focus", () => {
	const app = read("react-app/src/App.tsx");
	const shell = read("react-app/src/state/useTendShellState.ts");
	const boardData = read("react-app/src/state/useTendBoardData.ts");
	const modalState = read("react-app/src/state/modalState.js");
	const modalLayer = existsSync("react-app/src/state/useModalLayer.ts")
		? read("react-app/src/state/useModalLayer.ts")
		: "";
	const dropdownMenu = read("react-app/src/components/ui/dropdown-menu.tsx");
	const dialog = read("react-app/src/components/ui/dialog.tsx");
	const select = read("react-app/src/components/ui/select.tsx");
	const checkbox = read("react-app/src/components/ui/checkbox.tsx");
	const tabs = read("react-app/src/components/ui/tabs.tsx");
	const radioGroup = read("react-app/src/components/ui/radio-group.tsx");
	const css = read("react-app/src/styles.css");
	const pkg = JSON.parse(read("package.json"));

	assert.match(app, /<DropdownMenu\s+modal=\{false\}>/);
	assert.match(app, /<DropdownMenuTrigger asChild>\s*<Button[\s\S]*id="profile-trigger"[\s\S]*className="status-control"/);
	assert.match(app, /<DropdownMenuTrigger asChild>\s*<Button[\s\S]*id="profile-trigger"[\s\S]*size="compact"/);
	assert.doesNotMatch(app, /className="ui-button surface-button status-control"/);
	assert.doesNotMatch(app, /<DropdownMenuTrigger[\s\S]*className="ui-button surface-button/);
	assert.match(app, /<DropdownMenuContent[\s\S]*className="profile-dropdown"/);
	assert.match(app, /<DropdownMenuRadioGroup value=\{activeProfile\.id\} onValueChange=\{selectProfile\}>/);
	assert.match(app, /<DropdownMenuRadioItem[\s\S]*className="dropdown-radio-row"[\s\S]*value=\{item\.id\}/);
	assert.match(app, /<DropdownMenuItemIndicator[\s\S]*className="dropdown-radio-indicator"/);
	assert.doesNotMatch(app, /aria-current=\{item\.active/);
	assert.doesNotMatch(app, /data-autofocus=\{item\.active/);
	assert.doesNotMatch(css, /\.dropdown-row\[aria-current="true"\]/);
	assert.match(app, /<DropdownMenuTrigger asChild>\s*<Button[\s\S]*id="theme-trigger"[\s\S]*className="status-control theme-control"/);
	assert.match(app, /<DropdownMenuTrigger asChild>\s*<Button[\s\S]*id="theme-trigger"[\s\S]*size="compact"/);
	assert.match(app, /<DropdownMenuRadioGroup value=\{theme\.name\} onValueChange=\{\(themeName\) => selectTheme\(themeName as ThemeName\)\}/);
	assert.match(app, /THEME_SEEDS\.map\(\(themeOption\) => \([\s\S]*<DropdownMenuRadioItem[\s\S]*value=\{themeOption\.name\}/);
	assert.match(app, /<DropdownMenuItemIndicator[\s\S]*className="dropdown-radio-indicator"/);
	assert.doesNotMatch(app, /aria-controls="(?:profile|theme)-menu"|aria-haspopup="menu"/);
	assert.doesNotMatch(app, /ariaLabel=\{\`Current theme: \$\{theme\.label\}\. Cycle theme`\}[\s\S]*onClick=\{cycleTheme\}/);
	assert.doesNotMatch(app, /profileMenuOpen|openDropdown|TendDropdownId/);
	assert.doesNotMatch(app, /closeLayer\(\{ restoreFocus: false \}\)/);
	assert.match(app, /const profileTriggerRef = useRef<HTMLButtonElement>\(null\);/);
	assert.doesNotMatch(app, /document\.getElementById|returnFocusId|returnFocusRef/);
	assert.doesNotMatch(modalLayer, /ReturnFocusRef|returnFocusRef|Omit<TendLayer, "returnFocusRef">/);
	assert.match(app, /import \{[\s\S]*DialogTrigger[\s\S]*\} from "@\/components\/ui\/dialog";/);
	assert.doesNotMatch(app, /<Dialog open=\{layer\.layer\?\.kind === "modal"\} onOpenChange=\{\(open\) => !open && layer\.closeLayer\(\)\}>/);
	assert.doesNotMatch(app, /<Dialog open onOpenChange=\{\(open\) => !open && closeLayer\(\)\}>/);
	assert.match(app, /<Dialog open=\{newContextOpen\} onOpenChange=\{setNewContextOpen\}>\s*<ControlTooltip label="New context">[\s\S]*<DialogTrigger asChild>\s*<Button[\s\S]*id="new-context-button"/);
	assert.match(app, /<ModalDialogContent heading="New context" id="new-context">[\s\S]*<NewContextModal createContext=\{createContext\} listModels=\{listModels\} onDone=\{\(\) => setNewContextOpen\(false\)\} \/>/);
	assert.doesNotMatch(app, /openModal\("new-context"/);
	assert.doesNotMatch(app, /openModal\("watch-prs"/);
	assert.match(app, /<Dialog open=\{open\} onOpenChange=\{setOpen\}>\s*<ControlTooltip label="Choose which PRs this monitor babysits \(opt-in\)">[\s\S]*<DialogTrigger asChild>\s*<ToolbarButton[\s\S]*id=\{triggerId\}/);
	assert.match(app, /<ModalDialogContent heading="Watch PRs" id=\{triggerId\}>[\s\S]*<WatchPrsModal[\s\S]*monitorId=\{monitor\.id\}[\s\S]*watchedPrs=\{monitor\.watchedPrs \?\? \[\]\}/);
	assert.doesNotMatch(app, /<ToolbarButton asChild>\s*<DialogTrigger asChild>\s*<Button[\s\S]{0,240}id=\{triggerId\}/);
	assert.doesNotMatch(app, /<DialogTrigger asChild>\s*<Button[\s\S]{0,240}id=\{triggerId\}[\s\S]{0,400}openModal\("watch-prs", \{/);
	assert.match(app, /<Dialog open=\{addRemoteOpen\} onOpenChange=\{setAddRemoteOpen\}>[\s\S]*<DropdownMenu modal=\{false\}>[\s\S]*ref=\{profileTriggerRef\}[\s\S]*id="profile-trigger"[\s\S]*<ProfileDropdownContent[\s\S]*onAddRemote=\{\(\) => setAddRemoteOpen\(true\)\}/);
	assert.match(app, /<ModalDialogContent[\s\S]*heading="Add SSH connection"[\s\S]*id="add-remote"[\s\S]*onCloseAutoFocus=\{\(event\) => \{[\s\S]*event\.preventDefault\(\);[\s\S]*profileTriggerRef\.current\?\.focus\(\);[\s\S]*\}\}[\s\S]*>[\s\S]*<AddRemoteModal addRemote=\{addRemote\} onDone=\{\(\) => setAddRemoteOpen\(false\)\} \/>/);
	assert.doesNotMatch(app, /<DialogTrigger asChild key=\{item\.id\}>\s*<DropdownMenuItem className="dropdown-action-row">/);
	assert.match(app, /<DropdownMenuItem[\s\S]{0,120}className="dropdown-action-row"[\s\S]{0,120}onSelect=\{onAddRemote\}/);
	assert.doesNotMatch(app, /<DropdownMenuItem[\s\S]{0,160}className="dropdown-action-row"[\s\S]{0,160}event\.preventDefault\(\)/);
	assert.doesNotMatch(app, /openModal\("add-remote"/);
	assert.match(app, /<Button[\s\S]*className="modal-close-button"[\s\S]*size="icon"/);
	assert.doesNotMatch(app, /onOpenAutoFocus|layer\.initialFocusId|document\.getElementById\(layer\.initialFocusId\)/);
	assert.doesNotMatch(modalState, /MODAL_INITIAL_FOCUS|modalInitialFocusId|initialFocusId/);
	assert.doesNotMatch(modalState, /returnFocusId/);
	assert.doesNotMatch(modalLayer, /initialFocusId|document\.getElementById/);
	assert.match(app, /<Input[\s\S]*id="context-name"[\s\S]*autoFocus/);
	assert.match(app, /<Input[\s\S]*id="remote-manual-target"[\s\S]*autoFocus/);
	assert.match(app, /<Button className="modal-secondary-action" id="watch-prs-cancel"[\s\S]*autoFocus/);
	assert.doesNotMatch(app, /event\.preventDefault\(\);\s*openModal\("add-remote"/);
	assert.match(app, /<DialogClose asChild>\s*<Button className="modal-secondary-action"/);
	assert.doesNotMatch(app, /<Button className="modal-secondary-action"[\s\S]{0,160}onClick=\{\(\) => closeLayer\(\)\}/);
	assert.match(app, /id="watch-prs-cancel"/);
	assert.doesNotMatch(app, /<Button className="modal-secondary-action" id="watch-prs-close"/);
	assert.doesNotMatch(app, /<AddRemoteModal closeLayer=\{closeLayer\}/);
	assert.doesNotMatch(app, /<WatchPrsModal closeLayer=\{closeLayer\}/);
	assert.doesNotMatch(css, /\.dropdown-layer\s*\{[\s\S]*position:\s*fixed/);
	assert.match(app, /<Select value=\{selectedModelId\} onValueChange=\{setSelectedModelId\}>/);
	assert.doesNotMatch(app, /function useDropdownDismiss|function useOutsidePointerDismiss|function useLayerFocus/);
	assert.doesNotMatch(app, /document\.addEventListener\("pointerdown"|FOCUSABLE_SELECTOR/);
	assert.doesNotMatch(modalState, /openDropdown|DROPDOWN_TITLES|kind:\s*"dropdown"/);
	assert.doesNotMatch(modalLayer, /openDropdown|TendDropdownId|kind:\s*"dropdown"/);
	assert.match(dropdownMenu, /@radix-ui\/react-dropdown-menu/);
	assert.match(dropdownMenu, /DropdownMenuPrimitive\.RadioGroup/);
	assert.match(dropdownMenu, /DropdownMenuPrimitive\.RadioItem/);
	assert.match(dropdownMenu, /DropdownMenuPrimitive\.ItemIndicator/);
	assert.match(dialog, /@radix-ui\/react-dialog/);
	assert.match(select, /@radix-ui\/react-select/);
	assert.match(checkbox, /@radix-ui\/react-checkbox/);
	assert.match(tabs, /@radix-ui\/react-tabs/);
	assert.equal(existsSync("react-app/src/components/ui/toggle.tsx"), false);
	assert.match(radioGroup, /@radix-ui\/react-radio-group/);
	assert.match(app, /<RadioGroup[\s\S]*className="sidebar-contexts"[\s\S]*value=\{activeContext\.id\}[\s\S]*onValueChange=\{selectContext\}/);
	assert.match(app, /<div[\s\S]*className="tend-workspace"[\s\S]*data-n=\{panes\.length\}[\s\S]*data-layout=\{activePane\.layout\}/);
	assert.doesNotMatch(app, /<RadioGroup[\s\S]*className="tend-workspace"/);
	assert.match(app, /<RadioGroup[\s\S]*className="workspace-pane-selector"[\s\S]*value=\{activePaneId\}[\s\S]*onValueChange=\{selectPane\}/);
	assert.doesNotMatch(app, /<ToggleGroup|<ToggleGroupItem|contextId && selectContext|paneId && selectPane/);
	assert.doesNotMatch(app, /@\/components\/ui\/toggle|<Toggle\b/);
	assert.match(css, /\.sidebar-context-button\[data-state="checked"\]/);
	assert.doesNotMatch(css, /\.sidebar-context-button\[data-state="on"\]/);
	assert.doesNotMatch(css, /\.toggle-control/);
	assert.equal(pkg.dependencies["@radix-ui/react-dropdown-menu"], "^2.1.20");
	assert.equal(pkg.dependencies["@radix-ui/react-dialog"], "^1.1.19");
	assert.equal(pkg.dependencies["@radix-ui/react-select"], "^2.3.3");
	assert.equal(pkg.dependencies["@radix-ui/react-checkbox"], "^1.3.7");
	assert.equal(pkg.dependencies["@radix-ui/react-collapsible"], "^1.1.15");
	assert.equal(pkg.dependencies["@radix-ui/react-tabs"], "^1.1.17");
	assert.equal(pkg.dependencies["@radix-ui/react-toggle"], undefined);
	assert.equal(pkg.dependencies["@radix-ui/react-radio-group"], "^1.4.3");
	assert.equal(pkg.dependencies["@radix-ui/react-toggle-group"], undefined);
	assert.doesNotMatch(shell, /cycleProfile|cycleTheme/);
	assert.doesNotMatch(boardData, /cycleProfile/);
	assert.match(shell, /selectTheme: \(themeName: ThemeName\) => void/);
	assert.doesNotMatch(modalLayer, /CloseLayerOptions|restoreFocus\?: boolean|requestAnimationFrame|options\.restoreFocus|document\.getElementById/);
	assert.doesNotMatch(modalLayer, /closeTendLayer|restoreFocus\(/);
});

test("React New Context keeps draft state while choosing a model", () => {
	const app = read("react-app/src/App.tsx");
	const css = read("react-app/src/styles.css");
	const newContextModal = app.match(/function NewContextModal[\s\S]*?function AddRemoteModal/)?.[0] ?? "";

	assert.match(app, /const \[contextName, setContextName\] = useState\(""\)/);
	assert.match(app, /const \[contextIntent, setContextIntent\] = useState\(""\)/);
	assert.match(app, /value=\{contextName\}/);
	assert.match(app, /value=\{contextIntent\}/);
	assert.match(app, /<Select value=\{selectedModelId\} onValueChange=\{setSelectedModelId\}>/);
	assert.match(newContextModal, /<Label htmlFor="context-model-trigger">Model<\/Label>/);
	assert.match(newContextModal, /<SelectTrigger id="context-model-trigger">/);
	assert.match(app, /<SelectContent className="model-inline-picker" id="context-model-options" aria-label="Models">/);
	assert.match(cssRule(css, ".model-option-list"), /z-index:\s*var\(--z-dropdown\);/);
	assert.match(cssRule(css, ".model-inline-picker"), /z-index:\s*calc\(var\(--z-modal\) \+ 1\);/);
	assert.doesNotMatch(cssRule(css, ".docs-choice-picker"), /z-index:\s*calc\(var\(--z-modal\) \+ 1\);/);
	assert.doesNotMatch(newContextModal, /<span>Model<\/span>/);
	assert.doesNotMatch(newContextModal, /"Selected"|model\.id === selectedModelId/);
	assert.doesNotMatch(newContextModal, /aria-controls="context-model-options"/);
	assert.doesNotMatch(newContextModal, /className="chevron"/);
	assert.doesNotMatch(app, /modelPickerOpen|setModelPickerOpen/);
	assert.doesNotMatch(app, /ModelPickerModal|model-default-option|role="listbox"|role="option"/);
	assert.doesNotMatch(app, /openModal\("model-picker", \{ returnFocusId: "new-context-button" \}\)/);
});

test("React modal form controls use shared Radix primitives", () => {
	const app = read("react-app/src/App.tsx");
	const checkbox = read("react-app/src/components/ui/checkbox.tsx");
	const label = read("react-app/src/components/ui/label.tsx");
	const switchControl = read("react-app/src/components/ui/switch.tsx");
	const css = read("react-app/src/styles.css");
	const pkg = JSON.parse(read("package.json"));

	assert.match(app, /import \{ Checkbox \} from "@\/components\/ui\/checkbox";/);
	assert.match(app, /import \{ Label \} from "@\/components\/ui\/label";/);
	assert.match(app, /import \{ Switch \} from "@\/components\/ui\/switch";/);
	assert.match(app, /<Label htmlFor=\{`\$\{surface\.askForm\.id\}-\$\{question\.id\}`\}>\{question\.label\}<\/Label>/);
	assert.match(app, /<Label htmlFor=\{inputId\}>\{form\.label\}<\/Label>/);
	assert.match(app, /<Label className="modal-field" htmlFor="context-name">[\s\S]*<Input[\s\S]*id="context-name"/);
	assert.match(app, /<Label className="modal-field" htmlFor="context-intent">[\s\S]*<Textarea[\s\S]*id="context-intent"/);
	assert.match(app, /<Label className="modal-field" htmlFor="remote-manual-name">[\s\S]*<Input id="remote-manual-name"/);
	assert.match(app, /<Label className="modal-field" htmlFor="remote-manual-target">[\s\S]*<Input[\s\S]{0,80}id="remote-manual-target"/);
	assert.match(app, /<Label className="modal-field" htmlFor="remote-manual-state">[\s\S]*<Input[\s\S]{0,80}id="remote-manual-state"/);
	assert.match(app, /<Label className="modal-switch-row" htmlFor="remote-manual-zellij">[\s\S]*<Switch id="remote-manual-zellij" defaultChecked aria-label="Use zellij for sessions" onCheckedChange=\{setUseZellij\} \/>/);
	assert.match(app, /<Label className="modal-check-row watch-pr-row" htmlFor=\{choice\.id\} key=\{choice\.id\}>[\s\S]*<Checkbox[\s\S]{0,120}id=\{choice\.id\}[\s\S]{0,120}checked=\{choice\.checked\}[\s\S]{0,180}aria-label=\{choice\.label\}/);
	assert.doesNotMatch(app, /<label\b/);
	assert.doesNotMatch(app, /<Checkbox id="remote-manual-zellij"/);
	assert.doesNotMatch(app, /<label className="modal-check-row/);
	assert.doesNotMatch(app, /type="checkbox"/);
	assert.match(checkbox, /CheckboxPrimitive\.Root/);
	assert.match(checkbox, /CheckboxPrimitive\.Indicator/);
	assert.match(label, /@radix-ui\/react-label/);
	assert.match(label, /LabelPrimitive\.Root/);
	assert.match(switchControl, /@radix-ui\/react-switch/);
	assert.match(switchControl, /SwitchPrimitive\.Root/);
	assert.match(switchControl, /SwitchPrimitive\.Thumb/);
	assert.match(css, /\.checkbox-control/);
	assert.match(css, /\.checkbox-indicator/);
	assert.match(css, /\.switch-control/);
	assert.match(css, /\.switch-thumb/);
	assert.match(css, /\.modal-check-row:focus-within/);
	assert.match(cssRule(css, ".modal-check-row"), /cursor:\s*pointer/);
	assert.match(cssRule(css, ".modal-switch-row"), /cursor:\s*pointer/);
	assert.equal(pkg.dependencies["@radix-ui/react-label"], "^2.1.8");
	assert.equal(pkg.dependencies["@radix-ui/react-switch"], "^1.2.7");
});

test("React monitor helpers expose only the Watch PRs modal action", () => {
	assert.equal(isWatchPrsAction("Watch PRs"), true);
	assert.equal(isWatchPrsAction("Run now"), false);

	assert.deepEqual(
		watchPrChoices([7, 19]).map((choice) => [choice.id, choice.label, choice.checked]),
		[
			["pr-7", "#7", true],
			["pr-19", "#19", true],
		],
	);
});
