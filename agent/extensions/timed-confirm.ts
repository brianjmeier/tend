import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

function parseArgs(args: string): { timeoutMs: number; message: string } {
	const trimmed = args.trim();
	const match = trimmed.match(/^(\d+)\s*(.*)$/);
	if (!match) {
		return { timeoutMs: 15_000, message: "Proceed?" };
	}

	const seconds = Number(match[1]);
	const message = match[2]?.trim() || "Proceed?";
	return { timeoutMs: seconds * 1000, message };
}

export default function (pi: ExtensionAPI) {
	pi.registerCommand("timed-confirm", {
		description: "Show a confirmation dialog that auto-cancels after N seconds",
		handler: async (args, ctx) => {
			const { timeoutMs, message } = parseArgs(args);
			const ok = await ctx.ui.confirm("Timed confirmation", message, { timeout: timeoutMs });
			ctx.ui.notify(ok ? "Confirmed" : "Cancelled or timed out", ok ? "success" : "warning");
		},
	});
}
