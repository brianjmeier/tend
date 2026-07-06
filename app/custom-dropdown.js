// custom-dropdown.js
//
// One reusable custom "glass" dropdown for the whole app, so there is a single
// dropdown implementation and visual instead of a custom control for the
// connection profile plus a native <select> for the PR picker.
//
// A dropdown owns a trigger <button> and a menu <ul role="listbox"> of
// <li role="option"> items. Each option carries a value and an optional dataset
// (so callers can stash a PR's branch/title on the option, the way the native
// <select> did). Open/close is wired to the trigger, an outside click, and the
// Escape key; the menu items are focusable and arrow-key navigable for
// keyboard accessibility. Selecting an item invokes onSelect(value, item) — or,
// for a trailing non-value "action" item (e.g. "+ Add remote…", "Set up remote"),
// its own onSelect. A dropdown may carry several contextual trailing actions.
//
// The control keeps no global listeners alive past close: the outside-click and
// keydown handlers are attached only while the menu is open and removed on
// close, so cloned per-context pickers do not leak listeners.

const ITEM_CLASS = "dropdown-item";
const ACTION_CLASS = "dropdown-item dropdown-action";

// `staticLabel` pins the trigger to a fixed category word (e.g. "Profile")
// instead of echoing the selected option — the menu's aria-selected item is
// then the one place the current choice shows.
export function createCustomDropdown({ trigger, menu, label, onSelect, placeholder = "Select…", staticLabel }) {
	if (!trigger || !menu) throw new Error("createCustomDropdown requires a trigger and a menu");
	menu.setAttribute("role", "listbox");
	menu.hidden = true;
	trigger.setAttribute("aria-haspopup", "listbox");
	trigger.setAttribute("aria-expanded", "false");

	let options = [];
	let actions = []; // optional trailing [{ label, onSelect }] items
	let selectedValue = "";

	const labelEl = trigger.querySelector("[data-dropdown-label]") ?? trigger;

	function isOpen() {
		return !menu.hidden;
	}

	function open() {
		if (isOpen()) return;
		menu.hidden = false;
		trigger.setAttribute("aria-expanded", "true");
		document.addEventListener("click", onOutsideClick, true);
		document.addEventListener("keydown", onKeydown, true);
		menu.querySelector(`.${ITEM_CLASS}[aria-selected="true"], .${ITEM_CLASS}`)?.focus();
	}

	function close() {
		if (!isOpen()) return;
		menu.hidden = true;
		trigger.setAttribute("aria-expanded", "false");
		document.removeEventListener("click", onOutsideClick, true);
		document.removeEventListener("keydown", onKeydown, true);
	}

	function toggle() {
		if (isOpen()) close();
		else open();
	}

	function onOutsideClick(event) {
		if (trigger.contains(event.target) || menu.contains(event.target)) return;
		close();
	}

	function onKeydown(event) {
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			trigger.focus();
			return;
		}
		const focusables = [...menu.querySelectorAll(".dropdown-item")];
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const index = focusables.indexOf(document.activeElement);
			const next = event.key === "ArrowDown" ? index + 1 : index - 1;
			const clamped = (next + focusables.length) % focusables.length;
			focusables[clamped]?.focus();
		}
	}

	function labelForValue(value) {
		return options.find((option) => option.value === value)?.label ?? placeholder;
	}

	function renderLabel() {
		labelEl.textContent = staticLabel ?? labelForValue(selectedValue);
	}

	function buildItem(option) {
		const li = document.createElement("li");
		li.className = ITEM_CLASS;
		li.tabIndex = -1;
		li.setAttribute("role", "option");
		li.textContent = option.label;
		li.dataset.value = option.value;
		for (const [key, val] of Object.entries(option.dataset ?? {})) li.dataset[key] = val;
		li.setAttribute("aria-selected", option.value === selectedValue ? "true" : "false");
		const choose = () => {
			selectedValue = option.value;
			renderLabel();
			markSelected();
			close();
			trigger.focus();
			onSelect?.(option.value, li);
		};
		li.addEventListener("click", choose);
		li.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				choose();
			}
		});
		return li;
	}

	function buildAction(action) {
		const li = document.createElement("li");
		li.className = ACTION_CLASS;
		li.tabIndex = -1;
		li.setAttribute("role", "option");
		li.textContent = action.label;
		const run = () => {
			close();
			action.onSelect?.();
		};
		li.addEventListener("click", run);
		li.addEventListener("keydown", (event) => {
			if (event.key === "Enter" || event.key === " ") {
				event.preventDefault();
				run();
			}
		});
		return li;
	}

	function markSelected() {
		for (const li of menu.querySelectorAll(`.${ITEM_CLASS}`)) {
			li.setAttribute("aria-selected", li.dataset.value === selectedValue ? "true" : "false");
		}
	}

	function render() {
		const nodes = options.map(buildItem);
		for (const action of actions) nodes.push(buildAction(action));
		menu.replaceChildren(...nodes);
		renderLabel();
	}

	const api = {
		// Replace the list of value-bearing options. `opts` is
		// [{ value, label, dataset? }]. `selected` sets the active value.
		setOptions(opts, selected = selectedValue) {
			options = Array.isArray(opts) ? opts : [];
			selectedValue = selected ?? "";
			render();
		},
		// Configure a single trailing action item (e.g. "+ Add remote…").
		// Back-compat shim over setActions for callers with just one action.
		setAction(actionConfig) {
			actions = actionConfig ? [actionConfig] : [];
			render();
		},
		// Configure the ordered list of trailing action items. Passing [] clears
		// them. Used when the trailing actions are contextual (e.g. "Set up remote"
		// only appears while a remote profile is active).
		setActions(actionList) {
			actions = Array.isArray(actionList) ? actionList.filter(Boolean) : [];
			render();
		},
		setSelected(value) {
			selectedValue = value ?? "";
			renderLabel();
			markSelected();
		},
		getValue() {
			return selectedValue;
		},
		// The currently-selected option's <li>, so callers can read its dataset
		// (branch/title) exactly like the old <select>.selectedOptions[0].
		getSelectedItem() {
			return menu.querySelector(`.${ITEM_CLASS}[aria-selected="true"]`) ?? undefined;
		},
		open,
		close,
		focus() {
			trigger.focus();
		},
	};

	trigger.addEventListener("click", (event) => {
		event.preventDefault();
		toggle();
	});
	if (label) labelEl.textContent = label;
	return api;
}
