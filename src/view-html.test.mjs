import test from "node:test";
import assert from "node:assert/strict";

// The DOM-free SECURITY CORE for the "UI Element" authoring format (ticket 018):
// an agent draws a UI element as FREE-FORM HTML using a consistent class/icon
// vocabulary, {path} bindings, and data-intent actions. That HTML is UNTRUSTED
// (composed from other people's PR content), so this module decides — with no DOM,
// no deps — exactly which tags, inline-style props, and attributes survive, and
// how {path} tokens bind. The DOMParser-based rebuild is a later, browser-only
// piece that merely APPLIES these decisions.
//
// These tests pin the CONTRACT (what survives vs. is stripped), never internal
// helper names or the exact allowlist data structure. The module does NOT exist
// yet — this suite fails to import (RED) until view-html.js is written.
import { isAllowedTag, sanitizeStyle, sanitizeAttributes, bindText } from "../packages/core/src/view-html.js";

// ==========================================================================
// 1. isAllowedTag(tag) -> boolean
//    Default-deny allowlist of PRESENTATIONAL tags only. Case-insensitive.
// ==========================================================================

test("isAllowedTag allows presentational structural/text tags", () => {
	const allowed = [
		"div", "span", "p", "section", "header", "footer",
		"ul", "ol", "li",
		"strong", "em", "b", "i", "small", "code", "pre",
		"br", "hr",
		"h2", "h3", "h4",
		"table", "thead", "tbody", "tr", "td", "th",
		"button",
	];
	for (const tag of allowed) {
		assert.equal(isAllowedTag(tag), true, `${tag} should be allowed`);
	}
});

test("isAllowedTag is case-insensitive on allowed tags", () => {
	assert.equal(isAllowedTag("DIV"), true);
	assert.equal(isAllowedTag("Span"), true);
	assert.equal(isAllowedTag("BUTTON"), true);
	assert.equal(isAllowedTag("Td"), true);
	assert.equal(isAllowedTag("H3"), true);
});

test("isAllowedTag rejects executable/dangerous and interactive tags", () => {
	// Script execution, external loads, navigation, embedding, form submission —
	// every vector that could run code, exfiltrate, or navigate must be denied.
	const denied = [
		"script", "style", "link", "iframe", "object", "embed",
		"img", "svg", "a", "form", "input", "meta", "base", "template",
		"textarea", "select", "option", "audio", "video", "source",
		"math", "foreignobject", "use", "animate",
	];
	for (const tag of denied) {
		assert.equal(isAllowedTag(tag), false, `${tag} must be rejected`);
	}
});

test("isAllowedTag rejects dangerous tags regardless of case", () => {
	assert.equal(isAllowedTag("SCRIPT"), false);
	assert.equal(isAllowedTag("Script"), false);
	assert.equal(isAllowedTag("IFRAME"), false);
	assert.equal(isAllowedTag("Img"), false);
	assert.equal(isAllowedTag("SVG"), false);
	assert.equal(isAllowedTag("A"), false);
});

test("isAllowedTag rejects unknown/off-list tags and non-string input", () => {
	for (const tag of ["marquee", "blink", "custom-element", "xyz", "h1", "h5", "h6"]) {
		assert.equal(isAllowedTag(tag), false, `${tag} must be rejected`);
	}
	// Never throws on hostile / non-string input; defaults to deny.
	assert.equal(isAllowedTag(""), false);
	assert.equal(isAllowedTag("  div  "), false); // whitespace-padded is not a bare tag name
	assert.equal(isAllowedTag(undefined), false);
	assert.equal(isAllowedTag(null), false);
	assert.equal(isAllowedTag(42), false);
	assert.equal(isAllowedTag({}), false);
	assert.equal(isAllowedTag(["div"]), false);
});

// ==========================================================================
// 2. sanitizeStyle(styleString) -> string
//    LAYOUT-ONLY inline-style subset. Drops everything else. Rejects dangerous
//    VALUES even on an allowed prop. Returns "prop: val; prop: val" or "".
// ==========================================================================

// Helper: parse a returned style string into a {prop: value} map so tests assert
// on BEHAVIOR (which declarations survived) rather than exact whitespace.
function styleMap(styleString) {
	const out = {};
	for (const decl of String(styleString).split(";")) {
		const trimmed = decl.trim();
		if (!trimmed) continue;
		const idx = trimmed.indexOf(":");
		assert.ok(idx > 0, `malformed declaration in output: "${trimmed}"`);
		const prop = trimmed.slice(0, idx).trim().toLowerCase();
		const val = trimmed.slice(idx + 1).trim();
		out[prop] = val;
	}
	return out;
}

test("sanitizeStyle keeps layout/spacing props", () => {
	const input = [
		"display: flex",
		"flex-direction: column",
		"flex-wrap: wrap",
		"flex-grow: 1",
		"flex-shrink: 0",
		"flex-basis: 50%",
		"gap: 8px",
		"row-gap: 4px",
		"column-gap: 6px",
		"grid-template-columns: 1fr 1fr",
		"grid-template-rows: auto",
		"align-items: center",
		"align-content: center",
		"justify-content: space-between",
		"justify-items: start",
		"padding: 4px",
		"padding-left: 2px",
		"padding-right: 2px",
		"padding-top: 1px",
		"padding-bottom: 1px",
		"margin: 4px",
		"margin-left: 2px",
		"margin-top: 1px",
		"width: 100px",
		"min-width: 10px",
		"max-width: 200px",
		"height: 50px",
		"min-height: 5px",
		"max-height: 80px",
		"text-align: center",
		"overflow: hidden",
		"text-overflow: ellipsis",
		"white-space: nowrap",
		"line-height: 1.5",
	].join("; ");

	const out = styleMap(sanitizeStyle(input));
	assert.equal(out["display"], "flex");
	assert.equal(out["flex-direction"], "column");
	assert.equal(out["gap"], "8px");
	assert.equal(out["grid-template-columns"], "1fr 1fr");
	assert.equal(out["justify-content"], "space-between");
	assert.equal(out["padding-left"], "2px");
	assert.equal(out["margin"], "4px");
	assert.equal(out["max-width"], "200px");
	assert.equal(out["text-align"], "center");
	assert.equal(out["overflow"], "hidden");
	assert.equal(out["text-overflow"], "ellipsis");
	assert.equal(out["white-space"], "nowrap");
	assert.equal(out["line-height"], "1.5");
});

test("sanitizeStyle drops positioning, color, background, border and other non-layout props", () => {
	const dropped = [
		"position: fixed",
		"position: absolute",
		"top: 0",
		"left: 0",
		"right: 0",
		"bottom: 0",
		"z-index: 9999",
		"color: red",
		"background: black",
		"background-color: #fff",
		"background-image: url(x)",
		"border: 1px solid red",
		"border-color: blue",
		"box-shadow: 0 0 10px red",
		"opacity: 0",
		"transform: scale(2)",
		"transition: all 1s",
		"animation: spin 1s",
		"cursor: pointer",
		"pointer-events: none",
		"content: 'x'",
		"font-family: monospace",
		"visibility: hidden",
		"filter: blur(2px)",
		"-webkit-box-shadow: 0 0 1px red",
	];
	for (const decl of dropped) {
		const out = sanitizeStyle(decl);
		assert.equal(out, "", `"${decl}" must be dropped entirely, got "${out}"`);
	}
});

test("sanitizeStyle keeps allowed props while dropping disallowed ones in the same string", () => {
	const out = styleMap(
		sanitizeStyle("display: flex; position: fixed; color: red; gap: 8px; z-index: 5"),
	);
	assert.equal(out["display"], "flex");
	assert.equal(out["gap"], "8px");
	assert.equal(out["position"], undefined);
	assert.equal(out["color"], undefined);
	assert.equal(out["z-index"], undefined);
});

test("sanitizeStyle drops unknown props entirely", () => {
	assert.equal(sanitizeStyle("totally-made-up: 1"), "");
	assert.equal(sanitizeStyle("--custom-var: red"), "");
	assert.equal(sanitizeStyle("behavior: url(x.htc)"), "");
});

test("sanitizeStyle matches prop names case-insensitively (allow- and deny-side)", () => {
	// CSS property names are case-insensitive; the allowlist must treat them so.
	// Allowed props are recognized regardless of case (over-strict case-sensitive
	// matching would silently drop "Display: flex"). The output prop name is also
	// normalized to lowercase so downstream DOM application is deterministic.
	const out = styleMap(sanitizeStyle("DISPLAY: flex; Gap: 8px; Flex-Direction: column"));
	assert.equal(out["display"], "flex");
	assert.equal(out["gap"], "8px");
	assert.equal(out["flex-direction"], "column");
	// And a dangerous prop cannot be SMUGGLED past the allowlist via case.
	assert.equal(sanitizeStyle("POSITION: fixed; Z-Index: 9"), "");
	assert.equal(sanitizeStyle("Background: black"), "");
});

test("sanitizeStyle treats a prototype-chain prop name as an unknown prop and drops it", () => {
	// A style declaration whose prop name is __proto__/constructor/prototype is just
	// an off-list (unknown) prop under the default-deny allowlist — it must drop, and
	// iterating the parsed declarations must never touch the prototype chain.
	assert.equal(sanitizeStyle("__proto__: 1"), "");
	assert.equal(sanitizeStyle("constructor: x"), "");
	assert.equal(sanitizeStyle("prototype: y"), "");
	// Mixed in with a legit decl, only the legit one survives; no pollution occurs.
	const out = styleMap(sanitizeStyle("__proto__: 1; gap: 8px"));
	assert.equal(out["gap"], "8px");
	// The __proto__ declaration never becomes a surviving property (own-key check,
	// not a prototype read).
	assert.ok(!Object.prototype.hasOwnProperty.call(out, "__proto__"));
	assert.equal({}.polluted, undefined, "prototype was polluted");
});

test("sanitizeStyle rejects dangerous VALUES even on an allowed prop", () => {
	// url(...) — image/data/external exfil vector — banned even on width/etc.
	assert.equal(sanitizeStyle("width: url(javascript:alert(1))"), "");
	assert.equal(sanitizeStyle("width: url('http://evil')"), "");
	assert.equal(sanitizeStyle("background-position: url(x)"), ""); // prop also not allowed, doubly dead
	// expression() — legacy IE script execution.
	assert.equal(sanitizeStyle("width: expression(alert(1))"), "");
	// javascript: scheme anywhere in the value.
	assert.equal(sanitizeStyle("width: javascript:alert(1)"), "");
	// @import — pulls in remote stylesheet.
	assert.equal(sanitizeStyle("gap: 1px; @import url(evil.css)"), "");
});

test("sanitizeStyle rejects dangerous VALUE tokens regardless of case", () => {
	// CSS keywords and url() are case-insensitive in real CSS, so a naive
	// value.includes("javascript:") check is bypassed by "JavaScript:", "URL(", etc.
	// Every dangerous-value class must match case-insensitively.
	assert.equal(sanitizeStyle("width: URL(javascript:x)"), "");
	assert.equal(sanitizeStyle("width: JavaScript:alert(1)"), "");
	assert.equal(sanitizeStyle("width: jAvAsCrIpT:alert(1)"), "");
	assert.equal(sanitizeStyle("width: EXPRESSION(alert(1))"), "");
	assert.equal(sanitizeStyle("width: Expression(alert(1))"), "");
	assert.equal(sanitizeStyle("gap: 1px; @IMPORT url(x)"), "");
});

test("sanitizeStyle rejects values containing angle brackets, braces, backslash, or comments", () => {
	assert.equal(sanitizeStyle("width: 100px}</style><script>alert(1)"), "");
	assert.equal(sanitizeStyle("width: 1px<"), "");
	assert.equal(sanitizeStyle("gap: 1px>"), "");
	assert.equal(sanitizeStyle("gap: 1px{"), "");
	assert.equal(sanitizeStyle("gap: 1px}"), "");
	assert.equal(sanitizeStyle("width: 1\\32 px"), ""); // CSS backslash escape
	assert.equal(sanitizeStyle("width: 1px/* comment */"), ""); // CSS comment sequence
	assert.equal(sanitizeStyle("gap: */ 1px"), "");
});

test("sanitizeStyle caps value length to bound untrusted input", () => {
	const huge = "a".repeat(5000);
	assert.equal(sanitizeStyle(`width: ${huge}`), "");
	// A long-but-otherwise-allowed declaration on a layout prop is rejected by length.
	assert.equal(sanitizeStyle(`padding: ${"1px ".repeat(2000)}`), "");
});

test("sanitizeStyle is robust to malformed input and never throws", () => {
	assert.equal(sanitizeStyle(""), "");
	assert.equal(sanitizeStyle(";;;"), "");
	assert.equal(sanitizeStyle("display"), ""); // no colon, no value
	assert.equal(sanitizeStyle("display:"), ""); // empty value drops
	assert.equal(sanitizeStyle(":flex"), ""); // empty prop drops
	assert.equal(sanitizeStyle(undefined), "");
	assert.equal(sanitizeStyle(null), "");
	assert.equal(sanitizeStyle(42), "");
	assert.equal(sanitizeStyle({}), "");
});

test("sanitizeStyle output re-sanitizes to itself (idempotent, clean form)", () => {
	const once = sanitizeStyle("display: flex; position: absolute; gap: 8px");
	const twice = sanitizeStyle(once);
	assert.equal(styleMap(twice)["display"], "flex");
	assert.equal(styleMap(twice)["gap"], "8px");
	assert.equal(styleMap(twice)["position"], undefined);
	// Re-running yields an equivalent declaration set (no surviving prop is lost or added).
	assert.deepEqual(styleMap(twice), styleMap(once));
});

// ==========================================================================
// 3. sanitizeAttributes(tag, attrs) -> object
//    Keeps only: class, style, data-icon, data-intent, data-tone, title,
//    aria-label, role. class -> safe tokens. style -> sanitizeStyle.
//    Drops everything else (on*, href, src, id, ...). Case-insensitive names.
//
//    NOTE on the `tag` parameter: the v1 attribute allowlist is GLOBAL — the same
//    set is permitted on every allowed tag, so no test exercises a tag-dependent
//    decision. `tag` is currently advisory (it lets the contract grow per-tag
//    rules later without a signature change); it is intentionally not tested as
//    behavior. Callers still pass the real tag so that surface stays honest.
// ==========================================================================

test("sanitizeAttributes keeps the allowlisted attributes", () => {
	const out = sanitizeAttributes("div", {
		class: "card row",
		style: "display: flex; gap: 8px",
		"data-icon": "rocket",
		"data-intent": "merge-pr",
		"data-tone": "positive",
		title: "A tooltip",
		"aria-label": "Merge",
		role: "group",
	});
	assert.equal(out["data-icon"], "rocket");
	assert.equal(out["data-intent"], "merge-pr");
	assert.equal(out["data-tone"], "positive");
	assert.equal(out["title"], "A tooltip");
	assert.equal(out["aria-label"], "Merge");
	assert.equal(out["role"], "group");
	assert.ok("class" in out);
	assert.ok("style" in out);
});

test("sanitizeAttributes drops on* event handlers entirely", () => {
	const out = sanitizeAttributes("button", {
		onclick: "alert(1)",
		onerror: "alert(1)",
		onload: "steal()",
		onmouseover: "x()",
		onfocus: "x()",
		ONCLICK: "alert(1)",
		OnError: "alert(1)",
		"data-intent": "ok",
	});
	for (const k of Object.keys(out)) {
		assert.ok(!/^on/i.test(k), `event handler "${k}" leaked through`);
	}
	// The one legitimate attribute survives.
	assert.equal(out["data-intent"], "ok");
});

test("sanitizeAttributes drops navigation/resource/identity and unknown attributes", () => {
	const out = sanitizeAttributes("div", {
		href: "javascript:alert(1)",
		src: "http://evil/x.js",
		srcset: "http://evil/x 1x",
		id: "anchor",
		formaction: "http://evil",
		"xlink:href": "javascript:alert(1)",
		action: "http://evil",
		name: "field",
		target: "_blank",
		rel: "noopener",
		tabindex: "0",
		contenteditable: "true",
		// Off-list data-* attributes: the data-* allowlist is EXACT (data-icon /
		// data-intent / data-tone), never a "starts-with data-" prefix match.
		"data-foo": "x",
		"data-bind": "y",
		"data-action": "steal()",
		style: "display: flex", // a legit one mixed in
	});
	assert.equal(out["href"], undefined);
	assert.equal(out["src"], undefined);
	assert.equal(out["srcset"], undefined);
	assert.equal(out["id"], undefined);
	assert.equal(out["formaction"], undefined);
	assert.equal(out["xlink:href"], undefined);
	assert.equal(out["action"], undefined);
	assert.equal(out["name"], undefined);
	assert.equal(out["target"], undefined);
	assert.equal(out["rel"], undefined);
	assert.equal(out["tabindex"], undefined);
	assert.equal(out["contenteditable"], undefined);
	// Off-list data-* attributes are dropped (allowlist is exact, not a prefix).
	assert.equal(out["data-foo"], undefined);
	assert.equal(out["data-bind"], undefined);
	assert.equal(out["data-action"], undefined);
	// Only the allowlisted style survived.
	assert.deepEqual(Object.keys(out), ["style"]);
});

test("sanitizeAttributes is case-insensitive on names and normalizes survivors to lowercase", () => {
	const out = sanitizeAttributes("div", {
		CLASS: "row",
		Style: "display: flex",
		"DATA-INTENT": "go",
		"Aria-Label": "Go",
		HREF: "javascript:alert(1)", // dangerous, must still drop
		ID: "x", // dropped
	});
	// Allowed attrs recognized regardless of input case AND emitted under their
	// canonical lowercase name, so the DOM layer can set them by a known key.
	assert.equal(out["class"], "row");
	assert.equal(styleMap(out["style"])["display"], "flex");
	assert.equal(out["data-intent"], "go");
	assert.equal(out["aria-label"], "Go");
	// No upper/mixed-case survivor names leak through.
	for (const k of Object.keys(out)) {
		assert.equal(k, k.toLowerCase(), `survivor key "${k}" must be lowercased`);
	}
	// Dangerous ones dropped regardless of case.
	assert.equal(out["href"], undefined);
	assert.equal(out["id"], undefined);
});

test("sanitizeAttributes runs style through sanitizeStyle (strips dangerous declarations)", () => {
	const out = sanitizeAttributes("div", {
		style: "display: flex; position: fixed; color: red; gap: 8px; width: url(javascript:x)",
	});
	const m = styleMap(out["style"]);
	assert.equal(m["display"], "flex");
	assert.equal(m["gap"], "8px");
	assert.equal(m["position"], undefined);
	assert.equal(m["color"], undefined);
	assert.equal(m["width"], undefined); // url(...) value rejected
});

test("sanitizeAttributes drops style entirely when nothing survives sanitization", () => {
	const out = sanitizeAttributes("div", { style: "position: fixed; color: red" });
	// Either the key is absent or it is an empty/whitespace-only string — never a
	// dangerous declaration. Pin the behavior: an all-dropped style is not emitted.
	assert.ok(!("style" in out) || String(out["style"]).trim() === "");
});

test("sanitizeAttributes sanitizes class to safe whitespace-separated tokens", () => {
	// Class values become DOM class tokens; anything that could break out of the
	// attribute or carry markup must not survive as a token.
	const out = sanitizeAttributes("div", {
		class: 'card "><script>alert(1)</script> row',
	});
	const tokens = String(out["class"] ?? "").split(/\s+/).filter(Boolean);
	for (const t of tokens) {
		assert.ok(/^[A-Za-z0-9_-]+$/.test(t), `unsafe class token survived: "${t}"`);
	}
	// The benign tokens are preserved.
	assert.ok(tokens.includes("card"));
	assert.ok(tokens.includes("row"));
	// No markup-bearing token survived.
	assert.ok(!tokens.some((t) => /[<>"'/]/.test(t)));
});

test("sanitizeAttributes never throws and returns a plain object for hostile/empty input", () => {
	for (const bad of [null, undefined, 42, "str", []]) {
		const out = sanitizeAttributes("div", bad);
		assert.equal(typeof out, "object");
		assert.ok(out !== null);
		assert.deepEqual(Object.keys(out), []);
	}
	// Empty attribute map yields an empty object.
	assert.deepEqual(sanitizeAttributes("div", {}), {});
});

test("sanitizeAttributes does not reach the prototype chain (no inherited keys leak)", () => {
	const hostile = Object.create({ onclick: "alert(1)", id: "x" });
	hostile["data-intent"] = "ok";
	const out = sanitizeAttributes("div", hostile);
	assert.equal(out["data-intent"], "ok");
	assert.equal(out["onclick"], undefined);
	assert.equal(out["id"], undefined);
	// A literal __proto__ key in the input must never mutate the output's prototype.
	const polluting = JSON.parse('{ "__proto__": { "polluted": true }, "data-tone": "x" }');
	const out2 = sanitizeAttributes("div", polluting);
	assert.equal(out2["data-tone"], "x");
	assert.equal({}.polluted, undefined, "prototype was polluted");
});

// ==========================================================================
// 4. bindText(text, data) -> string
//    {dot.path} -> resolvePath(data, path) coerced to string. Missing/undefined
//    or UNSAFE path -> "". Literal (non-{}) text preserved. Never throws; never
//    reaches the prototype chain.
// ==========================================================================

test("bindText resolves a {path} token against data", () => {
	assert.equal(bindText("{a.b.c}", { a: { b: { c: 42 } } }), "42");
	assert.equal(bindText("{name}", { name: "Ada" }), "Ada");
});

test("bindText substitutes tokens inside surrounding literal text", () => {
	assert.equal(
		bindText("PR #{pr.number} by {pr.author}", { pr: { number: 7, author: "ada" } }),
		"PR #7 by ada",
	);
});

test("bindText preserves non-{} literal text verbatim", () => {
	assert.equal(bindText("just plain text", {}), "just plain text");
	assert.equal(bindText("", {}), "");
	assert.equal(bindText("100% done — no braces here", { x: 1 }), "100% done — no braces here");
});

test("bindText coerces resolved values to strings", () => {
	assert.equal(bindText("{n}", { n: 0 }), "0");
	assert.equal(bindText("{flag}", { flag: false }), "false");
	assert.equal(bindText("{ratio}", { ratio: 1.5 }), "1.5");
});

test("bindText yields '' for a missing or undefined value", () => {
	assert.equal(bindText("{missing}", {}), "");
	assert.equal(bindText("{a.nope}", { a: { b: 1 } }), "");
	assert.equal(bindText("before-{missing}-after", {}), "before--after");
	// null/undefined data root resolves every token to "".
	assert.equal(bindText("{anything}", null), "");
	assert.equal(bindText("{anything}", undefined), "");
});

test("bindText yields '' for UNSAFE paths and never walks the prototype chain", () => {
	// resolvePath already rejects these; bindText must surface "" and never throw.
	const data = { a: { b: 1 } };
	assert.equal(bindText("{__proto__.x}", data), "");
	assert.equal(bindText("{a.constructor}", data), "");
	assert.equal(bindText("{constructor.constructor}", data), "");
	assert.equal(bindText("{a.__proto__.polluted}", data), "");
	assert.equal(bindText("{prototype}", data), "");
	// Even when the prototype genuinely carries a value, it must not surface.
	const withProtoVal = Object.create({ secret: "leaked" });
	withProtoVal.ok = "fine";
	assert.equal(bindText("{secret}", withProtoVal), "");
	assert.equal(bindText("{ok}", withProtoVal), "fine");
});

test("bindText yields '' for malformed/empty token bodies and never throws", () => {
	// Empty or whitespace-only braces are not a SAFE path -> "".
	assert.equal(bindText("{}", { "": "x" }), "");
	assert.equal(bindText("{ }", {}), "");
	// A token with brackets/dashes is not a SAFE path -> "".
	assert.equal(bindText("{a[0]}", { a: ["x"] }), "");
	assert.equal(bindText("{a-b}", { "a-b": "x" }), "");
});

test("bindText does not recursively re-bind resolved values (no second pass)", () => {
	// A value that itself contains brace syntax must be inserted literally, not
	// re-interpreted as another token — otherwise data could smuggle a binding.
	assert.equal(bindText("{x}", { x: "{y}", y: "secret" }), "{y}");
});

test("bindText is robust to non-string text input and never throws", () => {
	// A non-string template coerces predictably (to "") rather than throwing.
	for (const bad of [undefined, null, 42, {}, []]) {
		const out = bindText(bad, {});
		assert.equal(typeof out, "string");
	}
});

// ==========================================================================
// 5. ADVERSARIAL audit probes (reviewer-added).
//    Reinforce the default-deny posture against the specific bypass tricks an
//    attacker reaches for: prop-prefix sneaking, contiguous-token reconstruction,
//    case folding on the deny side, control/zero-width chars in tag names, and
//    inert-text attributes that must NOT be treated as a parsing channel.
// ==========================================================================

test("ADVERSARIAL: a longer prop never sneaks past a shorter allowed prop", () => {
	// "background-image" must not ride in on any "background"-family allowance, and
	// the allowed "width" prefix must not whitelist "min-width-foo" etc. Exact-name
	// allowlist membership, never prefix/substring.
	assert.equal(sanitizeStyle("background-image: red"), "");
	assert.equal(sanitizeStyle("background: red"), "");
	assert.equal(sanitizeStyle("background-color: red"), "");
	assert.equal(sanitizeStyle("widthx: 1px"), "");
	assert.equal(sanitizeStyle("xwidth: 1px"), "");
	assert.equal(sanitizeStyle("padding-leftish: 1px"), "");
	assert.equal(sanitizeStyle("displayed: flex"), "");
});

test("ADVERSARIAL: the exploitable contiguous forms of url()/expression() are rejected, any case", () => {
	// The ONLY forms that are valid CSS functional notation (and thus actually
	// load a resource or run legacy script) require the function name immediately
	// followed by "(" — those must all reject regardless of case.
	for (const v of [
		"url(x)", "URL(x)", "uRl(x)", "url(javascript:alert(1))",
		"url(data:text/html,x)", "url(//evil)",
		"expression(alert(1))", "EXPRESSION(1)", "ExPrEsSiOn(1)",
	]) {
		assert.equal(sanitizeStyle(`width: ${v}`), "", `dangerous value "${v}" must drop`);
	}
	// A CSS comment used to split a banned token poisons the whole string.
	assert.equal(sanitizeStyle("width: url/* */(x)"), "");
	assert.equal(sanitizeStyle("width: expr/* */ession(1)"), "");
});

test("ADVERSARIAL: url() with whitespace before the paren is also rejected, any case", () => {
	// Defense-in-depth: real CSS requires "url(" contiguous, but "url (x)" / "url\t(x)"
	// are confusing-yet-inert. The denylist bans the whole `url` ... `(` shape so the
	// intent is self-evident and a contiguous-token-only check can never be the gap.
	for (const v of ["url (x)", "url\t(x)", "URL (x)", "uRl  (data:text/html,x)"]) {
		assert.equal(sanitizeStyle(`width: ${v}`), "", `spaced url value "${v}" must drop`);
	}
	// A surviving declaration never carries any url(...) shape, spaced or not.
	assert.ok(!/url\s*\(/i.test(sanitizeStyle("width: 100px; gap: 8px")));
});

test("ADVERSARIAL: data:/vbscript: scheme-like bare values are rejected on allowed props", () => {
	// These schemes are only dangerous inside url(...) — which is already banned —
	// so a bare scheme value is inert CSS. Banned anyway as defense-in-depth so no
	// future url( reassembly can lean on a surviving scheme token.
	assert.equal(sanitizeStyle("width: data:text/html,x"), "");
	assert.equal(sanitizeStyle("width: DATA:text/html,x"), "");
	assert.equal(sanitizeStyle("width: vbscript:msgbox(1)"), "");
	assert.equal(sanitizeStyle("width: VBScript:x"), "");
	// Legitimate layout values that merely resemble the schemes still pass.
	assert.equal(styleMap(sanitizeStyle("width: 100px"))["width"], "100px");
});

test("ADVERSARIAL: tag names with control/zero-width/non-breaking whitespace are rejected", () => {
	// trim() only strips ASCII whitespace; smuggled control or unicode-space chars
	// must never let a banned name through, and must not match an allowed name.
	assert.equal(isAllowedTag("div "), false); // NBSP
	assert.equal(isAllowedTag(" div"), false);
	assert.equal(isAllowedTag("div​"), false); // zero-width space
	assert.equal(isAllowedTag("di v"), false); // embedded NUL
	assert.equal(isAllowedTag("div"), false); // form feed
	assert.equal(isAllowedTag("script "), false);
	assert.equal(isAllowedTag("<div>"), false);
	assert.equal(isAllowedTag("div/script"), false);
});

test("ADVERSARIAL: kept text-bearing attributes are stored verbatim (inert), not a parse channel", () => {
	// data-icon/title/aria-label survive as plain attribute TEXT. The contract is
	// that the DOM layer sets them via setAttribute/textContent (never innerHTML),
	// so markup inside them is inert. We pin that the sanitizer neither executes nor
	// mutates them into something dangerous — it just carries the literal string.
	const out = sanitizeAttributes("div", {
		"data-icon": "<svg onload=alert(1)>",
		title: '"><script>alert(1)</script>',
		"aria-label": "x' onmouseover='y",
		role: "img",
	});
	// Present and unchanged (the safety is in HOW the DOM layer applies them).
	assert.equal(out["data-icon"], "<svg onload=alert(1)>");
	assert.equal(out["title"], '"><script>alert(1)</script>');
	assert.equal(out["aria-label"], "x' onmouseover='y");
	assert.equal(out["role"], "img");
	// No event-handler or url-bearing attribute was ever admitted alongside them.
	assert.equal(out["onload"], undefined);
});

test("ADVERSARIAL: scheme-like bare style values cannot reconstruct a url() load", () => {
	// javascript:/vbscript:/data: schemes are only dangerous as a URL scheme INSIDE
	// url(...) (itself banned), but the denylist drops them as bare values too as
	// defense-in-depth — confirm no url( token can be assembled around a survivor.
	assert.equal(sanitizeStyle("width: javascript:alert(1)"), "");   // banned scheme literal
	assert.equal(sanitizeStyle("background-image: vbscript:x"), ""); // prop not allowed anyway
	// Nothing that survives may contain the contiguous "url(" token.
	const survivor = sanitizeStyle("width: 100px; gap: 8px");
	assert.ok(!/url\(/i.test(survivor));
});

test("ADVERSARIAL: style assembled from sanitizeAttributes carries no breakout/url token", () => {
	// End-to-end: feed a hostile style through the attribute gate and assert the
	// emitted style attribute (if any) is breakout-free and url()-free.
	const out = sanitizeAttributes("div", {
		style: "display: flex; background-image: url(javascript:alert(1)); width: 100px}</style><script>x",
	});
	const style = String(out["style"] ?? "");
	assert.ok(!/url\(/i.test(style), "url() token leaked into emitted style");
	assert.ok(!/[<>{}\\]/.test(style), "breakout char leaked into emitted style");
	assert.ok(!/javascript:|expression|@import/i.test(style), "dangerous token leaked");
});
