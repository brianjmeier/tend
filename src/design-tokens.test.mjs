import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

// Fractal slice 1 — token foundation. The design of record is
// docs/proposals/fractal.md (v4.1 "de-AI" section); the reference token block
// is tmp/proposals/fractal.html. These tests parse the shared base stylesheet
// as data and enforce a closed world: Radix dark scales + the shadcn semantic
// layer live in the :root token block, and NO color literal exists anywhere
// else. That single structural rule is what kills washes/glows/tints mechanically.

const css = readFileSync("styles/base.css", "utf8");
const html = readFileSync("react-app/index.html", "utf8");
const reactCss = readFileSync("react-app/src/styles.css", "utf8");
const shellState = readFileSync("react-app/src/state/useTendShellState.ts", "utf8");
const uiButton = readFileSync("react-app/src/components/ui/button.tsx", "utf8");

function stripComments(text) {
	return text.replace(/\/\*[\s\S]*?\*\//g, "");
}

// The token blocks are the leading :root rule (shared tokens + the default
// slate values) and the [data-theme="…"] overrides (ticket 024 theme rig).
// Custom-property-only, so no nested braces — flat scans to each closing
// brace are exact. Everything OUTSIDE these blocks stays a closed world.
function splitTokenBlocks(text) {
	const blocks = [];
	let rest = "";
	let cursor = 0;
	const opener = /:root(?:\[data-theme="[a-z]+"\])?\s*\{/g;
	let match;
	while ((match = opener.exec(text))) {
		const open = text.indexOf("{", match.index);
		const close = text.indexOf("}", open);
		rest += text.slice(cursor, match.index);
		blocks.push({ selector: match[0], body: text.slice(open + 1, close) });
		cursor = close + 1;
		opener.lastIndex = cursor;
	}
	rest += text.slice(cursor);
	assert.ok(blocks.length >= 1, "styles.css must open with a :root token block");
	return { blocks, rest };
}

const bare = stripComments(css);
const { blocks, rest } = splitTokenBlocks(bare);
const block = blocks[0].body; // the default (slate) block — the design of record
const themed = Object.fromEntries(
	blocks.slice(1).map((b) => [(b.selector.match(/data-theme="([a-z]+)"/) ?? [])[1], b.body]),
);

// Official Radix dark scale values (copied from the prototype token block,
// which inlined radix-ui/colors dark.css). Steps by the book: 1-2 app bg /
// 3-5 component / 6-8 border / 9-10 solid / 11-12 text.
const RADIX = {
	slate: ["#111113", "#18191b", "#212225", "#272a2d", "#2e3135", "#363a3f", "#43484e", "#5a6169", "#696e77", "#777b84", "#b0b4ba", "#edeef0"],
	red: ["#191111", "#201314", "#3b1219", "#500f1c", "#611623", "#72232d", "#8c333a", "#b54548", "#e5484d", "#ec5d5e", "#ff9592", "#ffd1d9"],
	amber: ["#16120c", "#1d180f", "#302008", "#3f2700", "#4d3000", "#5c3d05", "#714f19", "#8f6424", "#ffc53d", "#ffd60a", "#ffca16", "#ffe7b3"],
	green: ["#0e1512", "#121b17", "#132d21", "#113b29", "#174933", "#20573e", "#28684a", "#2f7c57", "#30a46c", "#33b074", "#3dd68c", "#b1f1cb"],
	blue: ["#0d1520", "#111927", "#0d2847", "#003362", "#004074", "#104d87", "#205d9e", "#2870bd", "#0090ff", "#3b9eff", "#70b8ff", "#c2e6ff"],
};

test("comment delimiters are balanced (a stray */ silently eats the token block)", () => {
	// Regression guard: a comment containing "*/" mid-text (e.g. "--surface*/")
	// closes it early, turns the rest into a garbage rule, and the browser
	// drops :root ENTIRELY — every token resolves empty and the app renders
	// unstyled black-on-black. Text-level regexes can't see it; this can.
	const opens = (css.match(/\/\*/g) ?? []).length;
	const closes = (css.match(/\*\//g) ?? []).length;
	assert.equal(opens, closes, "unbalanced /* */ in styles.css");
});

test("token block carries the five Radix dark scales with official values", () => {
	for (const [scale, steps] of Object.entries(RADIX)) {
		steps.forEach((hex, i) => {
			const wanted = new RegExp(`--${scale}-${i + 1}:\\s*${hex}\\s*;`, "i");
			assert.match(block, wanted, `--${scale}-${i + 1} must be the official Radix value ${hex}`);
		});
	}
});

test("shadcn semantic layer maps onto the scales by the book", () => {
	const SEMANTIC = {
		"--background": "var(--slate-1)",
		"--card": "var(--slate-2)",
		"--muted": "var(--slate-3)",
		"--border": "var(--slate-6)",
		"--border-strong": "var(--slate-7)",
		"--foreground": "var(--slate-12)",
		"--muted-foreground": "var(--slate-11)",
		"--faint": "var(--slate-10)",
		"--primary": "var(--slate-12)",
		"--primary-foreground": "var(--slate-1)",
		"--destructive": "var(--red-9)",
		"--ring": "var(--blue-8)",
		"--radius": "6px",
		"--radius-sm": "4px",
	};
	for (const [name, value] of Object.entries(SEMANTIC)) {
		const wanted = new RegExp(`${name}:\\s*${value.replace(/[()]/g, "\\$&")}\\s*;`);
		assert.match(block, wanted, `${name} must be ${value}`);
	}
	// Whites used on solid fills are tokens too, so no raw hex leaks outside.
	assert.match(block, /--destructive-foreground:\s*#fff(?:fff)?\s*;/i);
	assert.match(block, /--primary-hover:\s*#fff(?:fff)?\s*;/i);
});

test("native macOS type + tabular numerals are set at :root", () => {
	assert.match(block, /font-family:\s*-apple-system/, "UI stack leads with -apple-system");
	assert.match(block, /--mono:[^;]*SF Mono/, "--mono token carries the SF Mono stack");
	assert.match(block, /font-variant-numeric:\s*tabular-nums/);
	assert.doesNotMatch(bare, /\bInter\b/, "Inter is gone — native stack only");
});

test("no color literal exists outside the token block", () => {
	// Hex: negative lookahead keeps id selectors (#exit-session) out of scope.
	const hexes = rest.match(/#[0-9a-fA-F]{3,8}(?![\w-])/g) ?? [];
	assert.deepEqual(hexes, [], "raw hex outside the token block");
	// rgba is allowed ONLY as neutral black (the elevation shadow + modal scrim).
	const tints = (rest.match(/rgba?\([^)]*\)/g) ?? []).filter(
		(c) => !/^rgba?\(\s*0\s*,\s*0\s*,\s*0\s*[,)]/.test(c),
	);
	assert.deepEqual(tints, [], "non-black rgba() wash outside the token block");
	assert.doesNotMatch(rest, /\bhsla?\(/);
});

test("pills, glass, gradients, glows, and legacy wash tokens are tombstoned", () => {
	assert.doesNotMatch(bare, /999px|--pill/);
	assert.doesNotMatch(bare, /backdrop-filter/);
	assert.doesNotMatch(bare, /(radial|linear|conic)-gradient\(/);
	assert.doesNotMatch(bare, /--glass|--hair\b|--hair-2|--accent-rgb|--accent-soft|--state-(ok|warn|bad|blue)-bg/);
	// Shadows: inset edge bars (var colors) or the ONE elevation shadow, now
	// the --shadow-pop token (per-theme depth) reserved for topmost flying
	// layers. The token itself must stay the canonical 0 8px 24px black.
	assert.match(block, /--shadow-pop:\s*0 8px 24px rgba\(0, 0, 0, 0\.4\)\s*;/);
	const shadows = rest.match(/box-shadow:[^;{}]*/g) ?? [];
	for (const decl of shadows) {
		const value = decl.slice("box-shadow:".length).replace(/\s+/g, " ").trim();
		const allowed =
			value === "none" ||
			value.startsWith("inset ") ||
			value === "var(--shadow-pop)";
		assert.ok(allowed, `box-shadow must be none, inset, or var(--shadow-pop): "${value}"`);
	}
});

test("theme rig (024): porcelain + graphite override the same names; terminals stay dark", () => {
	assert.ok(themed.porcelain, "porcelain theme block exists");
	assert.ok(themed.graphite, "graphite theme block exists");
	// Porcelain is Cursor 3's light schema: light color-scheme, the sampled
	// warm canvas, and the Radix LIGHT slate text step.
	assert.match(themed.porcelain, /color-scheme:\s*light\s*;/);
	assert.match(themed.porcelain, /--background:\s*#f3f1f1\s*;/i);
	assert.match(themed.porcelain, /--slate-12:\s*#1c2024\s*;/i);
	// Graphite is the neutral dark editor chrome — #181818 ground, no blue cast.
	assert.match(themed.graphite, /--slate-1:\s*#181818\s*;/i);
	// The terminal well stays dark in EVERY theme (mono on light is a
	// different product): --term-bg is either the dark slate alias or a
	// near-black literal.
	for (const [name, body] of [["slate", block], ["porcelain", themed.porcelain], ["graphite", themed.graphite]]) {
		assert.match(body, /--term-bg:\s*(var\(--slate-1\)|#1[0-9a-f]{5})\s*;/i, `${name} keeps a dark terminal well`);
	}
	// The rig itself: index.html applies the persisted choice before first
	// paint; React shell state persists under the same tend.theme key.
	assert.ok(
		html.indexOf("tend.theme") > -1 && html.indexOf("tend.theme") < html.indexOf('src="/src/main.tsx"'),
		"persisted theme must apply before the React module paints",
	);
	assert.match(shellState, /THEME_STORAGE_KEY/);
	assert.match(shellState, /document\.documentElement\.dataset\.theme = themeName/);
	assert.match(shellState, /localStorage\?\.setItem\(THEME_STORAGE_KEY, themeName\)/);
});

test("mono type flows through the --mono token, not ad-hoc stacks", () => {
	assert.doesNotMatch(rest, /SFMono|Menlo|ui-monospace/, "use var(--mono) outside the token block");
});

test("button variants exist per the v4.1 mapping and are in use", () => {
	// Ticket 026: the `.btn`/`.btn.primary`/`.btn.danger` CSS retired. React's
	// shadcn-style Button primitive owns surface variants directly.
	assert.doesNotMatch(bare, /\.btn\b/, "btn primitive migrated to BTN helper utilities");
	assert.equal(existsSync("react-app/src/components/SurfaceButton.tsx"), false, "surface buttons should not have a second wrapper");
	assert.match(uiButton, /forwardRef<HTMLButtonElement/);
	assert.match(uiButton, /@radix-ui\/react-slot/);
	assert.match(uiButton, /surface: "surface-button"/);
	assert.match(uiButton, /plain: ""/);
	assert.match(uiButton, /type=\{asChild \? undefined : type\}/);
	assert.match(reactCss, /\.surface-button[\s\S]*border-radius: 0;/);
	assert.match(reactCss, /\.sidebar-primary-action[\s\S]*background: var\(--primary\)/);
	assert.match(reactCss, /\.session-stop-button[\s\S]*color: var\(--bad\)/);
});

test("terminal chrome derives from the tokens instead of hardcoded hex", () => {
	assert.match(reactCss, /\.terminal-pane[\s\S]*background: var\(--term-bg\)/);
	assert.match(reactCss, /\.terminal-pane[\s\S]*color: var\(--term-fg\)/);
	assert.match(reactCss, /\.terminal-output[\s\S]*var\(--term-bg\)/);
	assert.doesNotMatch(reactCss, /"#121213"|"#6f92d6"|"#dededd"/);
	assert.doesNotMatch(reactCss, /111,\s*146,\s*214/, "old accent selection wash is gone");
});
