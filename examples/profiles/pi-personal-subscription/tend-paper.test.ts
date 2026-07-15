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

test.each([
	["light", lightTheme],
	["dark", darkTheme],
])("Tend's %s Pi theme resets every background-producing role", (_appearance, theme) => {
	for (const role of backgroundRoles) {
		expect(theme.colors[role], `${theme.name} ${role}`).toBe("");
	}
});
