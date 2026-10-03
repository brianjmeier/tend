import { realStationIo } from "./lib/station-io";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { defineStation, local, type InferActionInput, type Tend } from "tend";
import { zellij } from "tend/terminals";

import { createTunnelsController, DEFAULT_REMOTE_HOST, type TunnelsDraw } from "./controller";
import { sshUserOf } from "./ssh-config";
import { type ManagedCommandRunner } from "./lib/managed-command";
import { DEFAULT_MAILBOX, PORT_MAX, PORT_MIN } from "./lib/tunnel-requests";
import type { ActionEffect } from "tend";
import { titled } from "./lib/action-titles";

/** What acts outside Tend or deletes something (DAY-05 answer 3), by this station's own word. */
const TUNNELS_EFFECTS: Readonly<Record<string, ActionEffect>> = {
	open: "outside",
	close: "outside",
};

/** Every agent-callable action's title (DAY-05 answer 5), applied by lib/action-titles. */
const TUNNELS_TITLES: Readonly<Record<string, string>> = {
	open: "Open a tunnel",
	close: "Close a tunnel",
	list: "List the tunnels",
};

/* The tunnel script only runs on this Mac: it holds the IAP ssh -L processes
 * whose local ends Brian opens in a browser. */
const remoteHost = process.env.TEND_TUNNELS_REMOTE_HOST ?? DEFAULT_REMOTE_HOST;
const sshConfig = (): string => {
	try { return readFileSync(join(homedir(), ".ssh", "config"), "utf8"); } catch { return ""; }
};
const io = realStationIo(process.env);
const controller = createTunnelsController({
	script: process.env.TEND_TUNNEL_SCRIPT ?? join(homedir(), ".local", "bin", "tunnel"),
	remoteHost,
	remoteUser: process.env.TEND_TUNNELS_REMOTE_USER ?? process.env.WORK_USER ?? sshUserOf(sshConfig(), remoteHost),
	mailbox: DEFAULT_MAILBOX,
	env: process.env,
	now: io.clock.now,
});

const portInput = {
	port: { type: "number", description: `The devbox port to forward to this Mac (${PORT_MIN}-${PORT_MAX}).` },
} as const;

const redrawn = async (tend: Tend<TunnelsDraw>, runner: ManagedCommandRunner): Promise<TunnelsDraw> => {
	const draw = await controller.draw(runner);
	await tend.draw(draw);
	return draw;
};

export default defineStation<TunnelsDraw>({
	id: "tunnels",
	title: "Tunnels",
	icon: "cable",
	machine: local({ terminal: zellij() }),
	/* Serve the devbox mailbox, then draw what `tunnel ls` reports. */
	loop: { every: "60s", run: async (tend) => { await tend.draw(await controller.reconcile(io.commands(tend))); } },
	actions: titled(TUNNELS_TITLES, TUNNELS_EFFECTS, {
		open: {
			description: "Forward a devbox port to this Mac; answers with the http://localhost:<port> URL.",
			input: portInput,
			access: "user",
			delegable: true,
			run: async (tend, input: InferActionInput<typeof portInput>) => {
				const runner = io.commands(tend);
				const opened = await controller.open(runner, input.port);
				await redrawn(tend, runner);
				return { ...opened, text: `Tunnel up: ${opened.url} reaches the devbox's :${opened.port}. ${opened.detail}` };
			},
		},
		close: {
			description: "Stop the tunnel on a forwarded port.",
			input: portInput,
			access: "user",
			delegable: true,
			run: async (tend, input: InferActionInput<typeof portInput>) => {
				const runner = io.commands(tend);
				const closed = await controller.close(runner, input.port);
				await redrawn(tend, runner);
				return closed;
			},
		},
		list: {
			description: "Read the tunnels that are up on this Mac.",
			input: {},
			access: "user",
			delegable: true,
			run: (tend) => redrawn(tend, io.commands(tend)),
		},
	}),
});
