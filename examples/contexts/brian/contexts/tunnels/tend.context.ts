import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { defineContext, local, type ActionProps, type InferActionInput, type Tend } from "tend";
import { zellij } from "tend/terminals";

import { createTunnelsController, DEFAULT_MAILBOX, DEFAULT_REMOTE_HOST, PORT_MAX, PORT_MIN, sshUserOf, tunnelPort, type TunnelsDraw } from "./controller";
import { createManagedCommandRunner } from "./lib/managed-command";

/* The tunnel script only runs on this Mac: it holds the IAP ssh -L processes
 * whose local ends Brian opens in a browser. */
const remoteHost = process.env.TEND_TUNNELS_REMOTE_HOST ?? DEFAULT_REMOTE_HOST;
const sshConfig = (): string => {
	try { return readFileSync(join(homedir(), ".ssh", "config"), "utf8"); } catch { return ""; }
};
const controller = createTunnelsController({
	script: process.env.TEND_TUNNEL_SCRIPT ?? join(homedir(), ".local", "bin", "tunnel"),
	remoteHost,
	remoteUser: process.env.TEND_TUNNELS_REMOTE_USER ?? process.env.WORK_USER ?? sshUserOf(sshConfig(), remoteHost),
	mailbox: DEFAULT_MAILBOX,
});

const portInput = {
	port: { type: "number", description: `The devbox port to forward to this Mac (${PORT_MIN}-${PORT_MAX}).` },
} as const;

export default defineContext<TunnelsDraw>({
	id: "tunnels",
	title: "Tunnels",
	icon: "cable",
	machine: local({ terminal: zellij() }),
	/* Serve the devbox mailbox, then draw what `tunnel ls` reports. */
	loop: { every: "60s", run: async (tend) => { await tend.draw(await controller.reconcile(createManagedCommandRunner(tend))); } },
	actions: {
		open: {
			description: "Forward a devbox port to this Mac; answers with the http://localhost:<port> URL.",
			input: portInput,
			access: "user",
			run: async (tend: Tend<TunnelsDraw>, input: InferActionInput<typeof portInput>, _ctx: ActionProps) => {
				const runner = createManagedCommandRunner(tend);
				const opened = await controller.open(runner, tunnelPort(input.port));
				await tend.draw(await controller.draw(runner));
				return { ...opened, text: `Tunnel up: ${opened.url} reaches the devbox's :${opened.port}. ${opened.detail}` };
			},
		},
		close: {
			description: "Stop the tunnel on a forwarded port.",
			input: portInput,
			access: "user",
			run: async (tend: Tend<TunnelsDraw>, input: InferActionInput<typeof portInput>) => {
				const runner = createManagedCommandRunner(tend);
				const closed = await controller.close(runner, tunnelPort(input.port));
				await tend.draw(await controller.draw(runner));
				return closed;
			},
		},
		list: {
			description: "Read the tunnels that are up on this Mac.",
			input: {},
			access: "user",
			run: async (tend: Tend<TunnelsDraw>) => {
				const draw = await controller.draw(createManagedCommandRunner(tend));
				await tend.draw(draw);
				return draw;
			},
		},
	},
});
