import { defineContext, ssh, type ActionProps, type InferActionInput, type Tend } from "tend";
import { zellij } from "tend/terminals";

import { createTunnelRequestsController, PORT_MAX, PORT_MIN, tunnelPort, type TunnelRequestsDraw } from "./controller";
import { createManagedCommandRunner } from "./lib/managed-command";

/* Hosted by the devbox daemon, so a Work Worker's `tend` catalogue carries
 * these actions; each appends one line to the mailbox the Mac's tunnels
 * context serves. No agent program: nothing here spawns a conversation. */
const controller = createTunnelRequestsController();

const portInput = {
	port: { type: "number", description: `The devbox port to forward to Brian's Mac (${PORT_MIN}-${PORT_MAX}).` },
} as const;

export default defineContext<TunnelRequestsDraw>({
	id: "tunnel-requests",
	title: "Tunnel requests",
	icon: "send",
	machine: ssh({ host: "dev-example", terminal: zellij() }),
	/* Count what the Mac has not taken yet. */
	loop: { every: "5m", run: async (tend) => { await tend.draw(await controller.draw(createManagedCommandRunner(tend))); } },
	actions: {
		open: {
			description: "Ask Brian's Mac to forward a devbox port so http://localhost:<port> opens there.",
			input: portInput,
			access: "all",
			run: async (tend: Tend<TunnelRequestsDraw>, input: InferActionInput<typeof portInput>, _ctx: ActionProps) => {
				const runner = createManagedCommandRunner(tend);
				const requested = await controller.open(runner, tunnelPort(input.port));
				await tend.draw(await controller.draw(runner));
				return requested;
			},
		},
		close: {
			description: "Ask Brian's Mac to stop forwarding a devbox port.",
			input: portInput,
			access: "all",
			run: async (tend: Tend<TunnelRequestsDraw>, input: InferActionInput<typeof portInput>) => {
				const runner = createManagedCommandRunner(tend);
				const requested = await controller.close(runner, tunnelPort(input.port));
				await tend.draw(await controller.draw(runner));
				return requested;
			},
		},
	},
});
