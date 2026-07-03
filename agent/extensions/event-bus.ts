import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { Type } from "@sinclair/typebox";

interface BusRecord {
	ts: string;
	channel: string;
	payload: unknown;
}

const MAX_RECORDS = 100;

export default function (pi: ExtensionAPI) {
	let currentCtx: ExtensionContext | undefined;
	const records: BusRecord[] = [];

	function addRecord(channel: string, payload: unknown) {
		records.push({ ts: new Date().toISOString(), channel, payload });
		if (records.length > MAX_RECORDS) records.splice(0, records.length - MAX_RECORDS);
		if (currentCtx?.hasUI) {
			const recent = records.slice(-5).map((record) => `${record.ts.slice(11, 19)} ${record.channel}`);
			currentCtx.ui.setWidget("event-bus", recent.length > 0 ? recent : undefined);
		}
	}

	pi.on("session_start", async (_event, ctx) => {
		currentCtx = ctx;
	});

	pi.events.on("bus:record", (payload) => {
		const channel = typeof payload === "object" && payload && "channel" in payload ? String((payload as any).channel) : "unknown";
		addRecord(channel, payload);
	});

	pi.registerCommand("events", {
		description: "Show recent event-bus activity",
		handler: async (_args, ctx) => {
			if (records.length === 0) {
				ctx.ui.notify("No event-bus activity yet", "info");
				return;
			}
			const text = records.slice(-10).map((record) => `${record.ts} ${record.channel} ${JSON.stringify(record.payload)}`).join("\n");
			ctx.ui.setEditorText(text);
			ctx.ui.notify("Loaded recent event-bus activity into the editor", "info");
		},
	});

	pi.registerTool({
		name: "event_bus_recent",
		label: "Event Bus Recent",
		description: "Get recent event-bus activity recorded by extensions",
		parameters: Type.Object({
			limit: Type.Optional(Type.Number({ minimum: 1, maximum: 50, default: 10 })),
		}),
		async execute(_toolCallId, params) {
			const limit = params.limit ?? 10;
			return {
				content: [{ type: "text", text: JSON.stringify(records.slice(-limit), null, 2) }],
				details: { records: records.slice(-limit) },
			};
		},
	});
}
