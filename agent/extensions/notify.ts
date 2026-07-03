import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { alert } from "./lib/alerts";

export default function (pi: ExtensionAPI) {
	const isWorker = process.env.PI_AGENT_TEAM_ROLE === "worker";

	pi.on("agent_end", async () => {
		if (isWorker) return;
		alert("Pi", "Ready for input", "done");
	});
}
