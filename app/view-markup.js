// view-markup.js — the inert HTML renderer for UI Contexts (ticket 018).
//
// Agents author UI Elements as FREE-FORM HTML: a consistent ui-* class vocabulary
// (styles.css) + sanitized layout-only inline styles + {dot.path} data bindings +
// data-intent actions. The HTML is UNTRUSTED. This module never trusts it: it parses
// the markup, then REBUILDS a fresh DOM tree from scratch using only the allowlist
// decisions in view-html.js (allowed tags, sanitized attributes) — innerHTML is never
// used, so script, event handlers, <a>/<img>, overlay styles, and url()/javascript:
// payloads can never reach the live document. Dynamic text binds through bindText
// (safe dot-paths → textContent only). Actions carry only an intent id, dispatched
// through the caller-supplied onIntent callback (which routes to the backend's closed
// intent allowlist) — the renderer itself holds no command.
//
// Browser-only: relies on DOMParser + document. Verified via the in-app browser
// harness (app/dev/view-markup-harness.html); the pure allowlist core it stands on is
// exhaustively unit-tested in src/view-html.test.mjs.
import { isAllowedTag, sanitizeAttributes, bindText } from "./vendor/core/view-html.js";

// Build inert DOM from untrusted agent HTML bound to `data`. Returns a
// DocumentFragment ready to append, or null when there is nothing to render.
// onIntent(intentId, data) is invoked on click of any [data-intent] button.
export function mountMarkup(html, data, { onIntent } = {}) {
	if (typeof html !== "string" || !html.trim()) return null;
	const parsed = new DOMParser().parseFromString(`<div id="ui-root">${html}</div>`, "text/html");
	const root = parsed.getElementById("ui-root");
	const fragment = document.createDocumentFragment();
	for (const child of root.childNodes) {
		const node = sanitizeNode(child, data);
		if (node) fragment.appendChild(node);
	}
	if (typeof onIntent === "function") {
		for (const button of fragment.querySelectorAll("button[data-intent]")) {
			button.addEventListener("click", () => onIntent(button.dataset.intent, data));
		}
	}
	return fragment;
}

// Rebuild ONE node safely: text nodes get {path}-bound; element nodes are recreated
// with only an allowlisted tag + sanitized attributes; disallowed elements (script,
// a, img, …) are dropped entirely (default-deny). Recurses into allowed children.
export function sanitizeNode(node, data) {
	if (node.nodeType === Node.TEXT_NODE) {
		return document.createTextNode(bindText(node.textContent ?? "", data));
	}
	if (node.nodeType !== Node.ELEMENT_NODE) return null;
	const tag = node.tagName.toLowerCase();
	if (!isAllowedTag(tag)) return null;
	const el = document.createElement(tag);
	const attrs = {};
	for (const attr of node.attributes) attrs[attr.name] = attr.value;
	for (const [name, value] of Object.entries(sanitizeAttributes(tag, attrs))) {
		el.setAttribute(name, value);
	}
	for (const child of node.childNodes) {
		const safe = sanitizeNode(child, data);
		if (safe) el.appendChild(safe);
	}
	return el;
}
