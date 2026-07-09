// app/view-html.js
// DOM-free SECURITY CORE for the "UI Element" authoring format (ticket 018):
// an agent draws a UI element as FREE-FORM HTML using a consistent class/icon
// vocabulary, {path} bindings, and data-intent actions. That HTML is UNTRUSTED
// (composed from other people's PR content), so this module decides — with no
// DOM and no deps beyond ./view-schema.js — exactly which tags, inline-style
// props, and attributes survive sanitization, and how {path} tokens bind.
//
// Every decision here is DEFAULT-DENY: an allowlist that only lets known-safe
// presentational constructs through, rejecting everything else. The DOMParser-
// based DOM rebuild (browser-only) is a later piece that merely APPLIES these
// decisions; this file holds no DOM references and pulls in nothing else.
//
// Shared by the webview renderer (app/main.js) and node tests
// (src/view-html.test.mjs).

import { resolvePath } from "./view-schema.js";

// ---------------------------------------------------------------------------
// 1. isAllowedTag(tag) -> boolean
//    Default-deny allowlist of PRESENTATIONAL tags only. Case-insensitive.
//    Nothing executable, navigational, embedding, form-submitting, or unknown.
// ---------------------------------------------------------------------------

const ALLOWED_TAGS = new Set([
	"div", "span", "p", "section", "header", "footer",
	"ul", "ol", "li",
	"strong", "em", "b", "i", "small", "code", "pre",
	"br", "hr",
	"h2", "h3", "h4",
	"table", "thead", "tbody", "tr", "td", "th",
	"button",
]);

export function isAllowedTag(tag) {
	if (typeof tag !== "string") return false;
	// A bare tag name only — no surrounding whitespace, which would never be a
	// real element name and hints at smuggling. Lowercased for case-insensitivity.
	if (tag !== tag.trim() || tag === "") return false;
	return ALLOWED_TAGS.has(tag.toLowerCase());
}

// ---------------------------------------------------------------------------
// 2. sanitizeStyle(styleString) -> string
//    The safe LAYOUT-ONLY inline-style subset. Keeps only layout/spacing props,
//    drops everything else (position, color, background, border, ...), and
//    rejects dangerous VALUES even on an allowed prop. Returns a clean
//    "prop: val; prop: val" string or "".
// ---------------------------------------------------------------------------

const ALLOWED_STYLE_PROPS = new Set([
	"display",
	"flex", "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "flex-basis",
	"gap", "row-gap", "column-gap",
	"grid-template-columns", "grid-template-rows",
	"align-items", "align-content", "justify-content", "justify-items",
	"padding", "padding-left", "padding-right", "padding-top", "padding-bottom",
	"margin", "margin-left", "margin-right", "margin-top", "margin-bottom",
	"width", "min-width", "max-width",
	"height", "min-height", "max-height",
	"text-align", "overflow", "text-overflow", "white-space", "line-height",
]);

// Cap on the length of any single declaration value, to bound untrusted input.
const MAX_STYLE_VALUE_LENGTH = 64;

// Dangerous substrings that must never appear in a property VALUE
// (case-insensitive): expression — legacy IE script; javascript:/vbscript: —
// script schemes; data: — inline-resource scheme. Presence drops THAT
// declaration. (url( is handled by DANGEROUS_VALUE_PATTERNS below so the ban
// also catches "url (" / "url\t(" with whitespace before the paren.)
const DANGEROUS_VALUE_SUBSTRINGS = ["expression", "javascript:", "vbscript:", "data:"];

// Dangerous patterns that must never appear in a property VALUE
// (case-insensitive). CSS functional notation requires the function name
// immediately before "(", but whitespace ("url (x)", "url\t(x)") is inert-yet-
// confusing, so we ban the whole `url` ... `(` shape to make the denial
// self-evident rather than relying on the contiguous "url(" substring alone.
const DANGEROUS_VALUE_PATTERNS = [/url\s*\(/i];

// Structural sequences that poison the ENTIRE style string (not just one
// declaration), because they break out of the inline-style context rather than
// living inside a single value: an @import at-rule (remote stylesheet pull), a
// CSS comment, a backslash escape, or any markup / brace character that could
// terminate the declaration or the surrounding attribute/markup. If any appears
// anywhere in the input, nothing survives — so a clean declaration can never be
// smuggled alongside a breakout.
function hasStringLevelBreakout(styleString) {
	if (/[<>{}\\]/.test(styleString)) return true; // markup/brace/backslash-escape
	if (styleString.includes("/*") || styleString.includes("*/")) return true; // CSS comment
	if (styleString.toLowerCase().includes("@import")) return true; // at-rule
	return false;
}

function isSafeStyleValue(value) {
	if (value.length === 0 || value.length > MAX_STYLE_VALUE_LENGTH) return false;
	const lower = value.toLowerCase();
	for (const bad of DANGEROUS_VALUE_SUBSTRINGS) {
		if (lower.includes(bad)) return false;
	}
	for (const bad of DANGEROUS_VALUE_PATTERNS) {
		if (bad.test(value)) return false;
	}
	return true;
}

export function sanitizeStyle(styleString) {
	if (typeof styleString !== "string" || styleString.length === 0) return "";

	// A string-level breakout (@import, comment, backslash, markup/brace) poisons
	// the WHOLE input — reject everything rather than keeping the "clean" half.
	if (hasStringLevelBreakout(styleString)) return "";

	const kept = [];
	for (const decl of styleString.split(";")) {
		const idx = decl.indexOf(":");
		if (idx <= 0) continue; // no colon, or empty prop name
		const prop = decl.slice(0, idx).trim().toLowerCase();
		const value = decl.slice(idx + 1).trim();
		if (prop === "" || value === "") continue;
		// Own-membership against the allowlist Set — a __proto__/constructor prop
		// name is simply absent from the Set, never walks the prototype chain.
		if (!ALLOWED_STYLE_PROPS.has(prop)) continue;
		if (!isSafeStyleValue(value)) continue;
		kept.push(`${prop}: ${value}`);
	}
	return kept.join("; ");
}

// ---------------------------------------------------------------------------
// 3. sanitizeAttributes(tag, attrs) -> object
//    Keeps ONLY: class (safe tokens), style (run through sanitizeStyle),
//    data-icon, data-intent, data-tone, title, aria-label, role. Drops every
//    other attribute (on* handlers, href, src, id, ...). Case-insensitive on
//    names; survivors are emitted under their canonical lowercase name.
//
//    `tag` is currently advisory — the v1 allowlist is global across all allowed
//    tags — but is accepted so per-tag rules can be added later without a
//    signature change.
// ---------------------------------------------------------------------------

// Exact attribute allowlist (NOT a "data-*" prefix match): off-list data-*
// attributes like data-bind/data-action are dropped.
const ALLOWED_ATTRS = new Set([
	"class", "style",
	"data-icon", "data-intent", "data-tone",
	"title", "aria-label", "role",
]);

// A safe class token: word chars, dash, underscore only — nothing that could
// break out of the attribute or carry markup.
const SAFE_CLASS_TOKEN = /^[A-Za-z0-9_-]+$/;

function sanitizeClass(value) {
	if (typeof value !== "string") return "";
	const tokens = value.split(/\s+/).filter((t) => t && SAFE_CLASS_TOKEN.test(t));
	return tokens.join(" ");
}

export function sanitizeAttributes(tag, attrs) {
	const out = {};
	if (!attrs || typeof attrs !== "object") return out;

	// Own enumerable keys only — inherited/prototype keys never surface, and a
	// literal "__proto__" own key is treated as just another (off-list) name.
	for (const rawName of Object.keys(attrs)) {
		const name = rawName.toLowerCase();
		if (!ALLOWED_ATTRS.has(name)) continue;

		const value = attrs[rawName];

		if (name === "class") {
			const cleaned = sanitizeClass(value);
			// Assign even when empty so the key is present (the input had a class);
			// the DOM layer treats "" as no tokens.
			out[name] = cleaned;
			continue;
		}

		if (name === "style") {
			const cleaned = sanitizeStyle(typeof value === "string" ? value : "");
			// An all-dropped style is not emitted — never a dangerous declaration.
			if (cleaned !== "") out[name] = cleaned;
			continue;
		}

		// Remaining allowlisted attrs carry plain text; coerce to string.
		out[name] = typeof value === "string" ? value : String(value ?? "");
	}

	return out;
}

// ---------------------------------------------------------------------------
// 4. bindText(text, data) -> string
//    Replaces {dot.path} tokens with resolvePath(data, path) coerced to a
//    string. A missing/undefined value or an UNSAFE path ({__proto__.x},
//    {a.constructor}) yields "" (resolvePath already rejects those). Non-{}
//    text is preserved literally. Never throws; never reaches the prototype
//    chain; never re-binds already-resolved values (single pass).
// ---------------------------------------------------------------------------

const TOKEN_PATTERN = /\{([^}]*)\}/g;

export function bindText(text, data) {
	if (typeof text !== "string") return "";
	return text.replace(TOKEN_PATTERN, (_match, body) => {
		// resolvePath returns undefined for unsafe/malformed/missing paths and
		// never walks the prototype chain. Coerce a defined value to a string.
		const resolved = resolvePath(data, body.trim());
		return resolved === undefined || resolved === null ? "" : String(resolved);
	});
}
