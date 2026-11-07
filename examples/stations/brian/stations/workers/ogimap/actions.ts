import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { ActionCaller, ActionEffect, ActionProps, ActionSection, Tend } from "tend";

import type { StationIo } from "../lib/station-io";
import { turnFiles } from "../ogidoc/turns";
import { createOgimap, type OgimapHost } from "./controller";

export const OGIMAP_ACTIONS = ["ogimapStart", "ogimapReply", "ogimapHand", "ogimapStop"] as const;

export const OGIMAP_TITLES: Readonly<Record<(typeof OGIMAP_ACTIONS)[number], string>> = {
	ogimapStart: "Start Ogimap on a scoped task",
	ogimapReply: "Answer an Ogimap turn",
	ogimapHand: "Hand the map to the Worker",
	ogimapStop: "Stop Ogimap",
};

export const OGIMAP_EFFECTS: Readonly<Record<string, ActionEffect>> = {
	ogimapStart: "outside",
	ogimapReply: "outside",
	ogimapHand: "outside",
	ogimapStop: "outside",
};

export type OgimapWiring = {
	readonly station: string;
	readonly root: string;
	readonly io: Pick<StationIo, "fetch" | "processes" | "environment">;
	readonly checkoutOf: (sessionId: string) => Promise<string | null>;
};

const workerOf = (caller: ActionCaller, named: string | undefined): string => {
	if (caller.kind === "agent" && named !== undefined && named.trim() !== "" && named.trim() !== caller.sessionId) throw new Error("A Worker acts only on its own Ogimap task.");
	if (caller.kind === "agent") return caller.sessionId;
	if (named === undefined || named.trim() === "") throw new Error("Name the Worker whose Ogimap task this is, as sessionId.");
	return named.trim();
};

/** Ogimap for a Worker: the Worker scopes a task in its own conversation (reading, asking
 *  what the code can't tell it), then hands the task to a flow map the person edits.
 *  Workers runs Ogimap in the Worker's checkout, hands its turns to the Worker, and
 *  mirrors the map on the Worker's board. Ogidoc's turn bridge carries the turns. */
export const ogimapActions = <Region, Card>(wiring: OgimapWiring) => {
	const { io } = wiring;
	const ogimap = createOgimap({
		fetch: io.fetch,
		bin: io.environment.TEND_OGIMAP,
		ogimap: async (argv, cwd) => {
			const child = io.processes.spawn(["node", ...argv], { cwd, env: { ...io.environment }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
			const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
			return { exitCode, output: exitCode === 0 ? stdout : `${stdout}${stderr}` };
		},
		writeTask: async (session, task) => {
			const dir = join(wiring.root, "tasks");
			await mkdir(dir, { recursive: true });
			const path = join(dir, `${session}.json`);
			await writeFile(path, JSON.stringify(task));
			return path;
		},
		kill: (pid) => {
			try {
				io.processes.signal(pid, "SIGTERM");
			} catch {
				// Already gone.
			}
		},
		turns: turnFiles(wiring.root),
		bindingsPath: join(wiring.root, "tasks.json"),
		replyAction: `actions.${wiring.station}.ogimapReply`,
	});
	const hostOf = (tend: Tend<Region, Card>): OgimapHost => ({
		board: tend.board,
		send: async (session, body, requestId) => {
			await tend.sessions.send({ id: session, body, delivery: "queue", when: "now", requestId });
		},
	});
	type Section = ActionSection<Region, Card>;
	const actions: Record<(typeof OGIMAP_ACTIONS)[number], Section> = {
		ogimapStart: {
			description:
				"Hand a task you have scoped to Ogimap, where the person changes code by editing a flow map instead of chatting. Use it when the person asks for a change whose shape matters (architecture, a flow, an algorithm): first scope it here, reading only, asking just what the code can't tell you, at most two questions a reply, each with your pick. Change nothing while scoping. When nothing important is open, call this yourself with the task's title, the person's prompt, and a brief: what will change, in a few pseudocode-ish lines. Workers starts Ogimap in your checkout and hands you its turns: first draw the part of the map the task touches with the plan on it, then build what the person settles on the map. Answer each with ogimapReply.",
			access: "all",
			input: {
				title: { type: "string" as const, description: "The task in a few words." },
				prompt: { type: "string" as const, description: "What the person asked for, in their words." },
				brief: { type: "string" as const, description: "What will change, in a few pseudocode-ish lines, one per line." },
			},
			run: async (tend: Tend<Region, Card>, input: { title: string; prompt: string; brief: string }, ctx: ActionProps) => {
				const session = workerOf(ctx.caller, undefined);
				const checkout = await wiring.checkoutOf(session);
				if (checkout === null) throw new Error("Only a Worker of this station with a checkout starts Ogimap.");
				return ogimap.start(hostOf(tend), { session, checkout, title: input.title.trim(), prompt: input.prompt.trim(), brief: input.brief.trim() });
			},
		},
		ogimapReply: {
			description: "Answer the Ogimap turn Workers handed you, once you have taken it in your checkout: reply is the final message Ogimap's prompt asks for (it ends with a JSON block). One reply per turn; end your turn after.",
			access: "all",
			input: { reply: { type: "string" as const, description: "Your reply to Ogimap's prompt, as it asks for it." } },
			run: (_tend: Tend<Region, Card>, input: { reply: string }, ctx: ActionProps) => ogimap.reply(workerOf(ctx.caller, undefined), input.reply),
		},
		ogimapHand: {
			description: "End the person's turn on a Worker's Ogimap map: their edits on the board (rewritten boxes, arrows drawn or deleted, boxes drawn or deleted) go to the Worker, which builds them and redraws the map.",
			access: "all",
			input: { sessionId: { type: "string" as const, optional: true, description: "For the person: the Worker whose Ogimap map it is. A Worker acts on its own." } },
			run: (tend: Tend<Region, Card>, input: { sessionId?: string }, ctx: ActionProps) => ogimap.hand(hostOf(tend), workerOf(ctx.caller, input.sessionId)),
		},
		ogimapStop: {
			description: "Stop a Worker's Ogimap task: a turn waiting on the Worker is withdrawn and the server stops. The map, the code and their commits stay in the checkout.",
			access: "all",
			input: { sessionId: { type: "string" as const, optional: true, description: "For the person: the Worker whose Ogimap task it is. A Worker acts on its own." } },
			run: (tend: Tend<Region, Card>, input: { sessionId?: string }, ctx: ActionProps) => ogimap.stop(hostOf(tend), workerOf(ctx.caller, input.sessionId)),
		},
	};
	return { actions, tick: (tend: Tend<Region, Card>) => ogimap.tick(hostOf(tend)) };
};
