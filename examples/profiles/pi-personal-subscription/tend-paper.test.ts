import { expect, test } from "bun:test";

import darkTheme from "./tend-paper-dark.json";
import lightTheme from "./tend-paper.json";

const backgroundRoles = [
	"selectedBg",
	"userMessageBg",
	"customMessageBg",
	"toolPendingBg",
	"toolSuccessBg",
	"toolErrorBg",
] as const;

type ThemeDocument = typeof lightTheme | typeof darkTheme;

// Faithful to Pi 0.65.2's resolveVarRefs + bgAnsi + Theme.bg path. Keeping
// this test-only avoids making Tend's runtime depend on Pi internals.
const resolveBackground = (theme: ThemeDocument, role: (typeof backgroundRoles)[number]) => {
	let value = theme.colors[role] as string;
	const visited = new Set<string>();
	while (value !== "" && !value.startsWith("#")) {
		if (visited.has(value)) throw new Error(`Circular Pi theme variable: ${value}`);
		visited.add(value);
		const resolved = theme.vars[value as keyof typeof theme.vars];
		if (resolved === undefined) throw new Error(`Missing Pi theme variable: ${value}`);
		value = resolved;
	}
	const ansi = value === "" ? "\u001b[49m" : `\u001b[48;2m${value}`;
	return `${ansi}read output\u001b[49m`;
};

test.each([
	["light", lightTheme],
	["dark", darkTheme],
])("Tend's %s Pi theme resets every background-producing role", (_appearance, theme) => {
	for (const role of backgroundRoles) {
		const rendered = resolveBackground(theme, role);
		expect(rendered, `${theme.name} ${role}`).toBe("\u001b[49mread output\u001b[49m");
		expect(rendered).not.toContain("\u001b[48;");
	}
});
