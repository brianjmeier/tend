import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

function deriveSessionName(text: string): string {
	const cleaned = text
		.replace(/^\s+|\s+$/g, "")
		.replace(/[`*_>#-]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();

	const words = cleaned.split(" ").filter(Boolean).slice(0, 7);
	const base = words.join(" ").replace(/[.:;,!?]+$/g, "");
	return base.length > 60 ? `${base.slice(0, 57).trimEnd()}...` : base;
}

export default function (pi: ExtensionAPI) {
	pi.registerCommand("session-name", {
		description: "Set or show session name (usage: /session-name [new name])",
		handler: async (args, ctx) => {
			const name = args.trim();
			if (name) {
				pi.setSessionName(name);
				ctx.ui.notify(`Session named: ${name}`, "success");
				return;
			}

			const current = pi.getSessionName();
			ctx.ui.notify(current ? `Session: ${current}` : "No session name set", "info");
		},
	});

	pi.on("input", async (event) => {
		if (event.source !== "interactive") return { action: "continue" };
		if (pi.getSessionName()) return { action: "continue" };

		const text = event.text.trim();
		if (!text || text.startsWith("/") || text.startsWith("!")) {
			return { action: "continue" };
		}

		const derived = deriveSessionName(text);
		if (derived) {
			pi.setSessionName(derived);
		}
		return { action: "continue" };
	});
}
