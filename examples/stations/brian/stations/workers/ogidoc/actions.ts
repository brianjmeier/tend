import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { ActionCaller, ActionEffect, ActionProps, ActionSection, Tend } from "tend";

import type { StationIo } from "../lib/station-io";
import { createOgidoc, type OgidocHost } from "./controller";
import { fileBindingStore } from "./store";
import { turnFiles } from "./turns";

export const OGIDOC_ACTIONS = ["ogidocStart", "ogidocStop", "ogidocReply", "ogidocHand", "ogidocUndo", "ogidocFinish", "ogidocChoose", "ogidocSettle"] as const;

export const OGIDOC_TITLES: Readonly<Record<(typeof OGIDOC_ACTIONS)[number], string>> = {
	ogidocStart: "Start Ogidoc on your board",
	ogidocStop: "Stop a Worker's Ogidoc session",
	ogidocReply: "Reply to Ogidoc's turn",
	ogidocHand: "Hand to the agent",
	ogidocUndo: "Undo last turn",
	ogidocFinish: "Finish",
	ogidocChoose: "Show another option",
	ogidocSettle: "Keep the option shown",
};

export const OGIDOC_EFFECTS: Readonly<Record<string, ActionEffect>> = {
	ogidocStart: "outside",
	ogidocStop: "outside",
	ogidocReply: "outside",
	ogidocHand: "outside",
	ogidocUndo: "outside",
	ogidocFinish: "deletes",
	ogidocChoose: "outside",
	ogidocSettle: "outside",
};

export type OgidocWiring = {
	readonly station: string;
	readonly root: string;
	readonly io: Pick<StationIo, "fetch" | "wait" | "processes" | "environment">;
	readonly checkoutOf: (sessionId: string) => Promise<string | null>;
};

const workerInput = { sessionId: { type: "string" as const, optional: true, description: "For the person: the Worker whose Ogidoc session it is. A Worker acts on its own." } };
const choiceInput = { ...workerInput, choice: { type: "string" as const, description: "The choice's id, as the plan shows it (c1)." } };

/** The Worker an action is about: a Worker names itself; the person names one. `what`
 *  is the thing the Worker owns, as the refusals say it. */
export const workerOf = (caller: ActionCaller, named: string | undefined, what = "Ogidoc session"): string => {
	if (caller.kind === "agent" && named !== undefined && named.trim() !== "" && named.trim() !== caller.sessionId) throw new Error(`A Worker acts only on its own ${what}.`);
	if (caller.kind === "agent") return caller.sessionId;
	if (named === undefined || named.trim() === "") throw new Error(`Name the Worker whose ${what} this is, as sessionId.`);
	return named.trim();
};

/** Run a command line to the end in `cwd`, with the station's environment. */
export const runCli = async (io: Pick<StationIo, "processes" | "environment">, argv: readonly string[], cwd: string): Promise<{ exitCode: number; stdout: string; stderr: string }> => {
	const child = io.processes.spawn([...argv], { cwd, env: { ...io.environment }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { exitCode, stdout, stderr };
};

/** Ogidoc on a Worker's own board: Workers runs Ogidoc in the Worker's checkout, draws its plan there for the Worker, and hands Ogidoc's turns to the Worker. */
export const ogidocActions = <Region, Card>(wiring: OgidocWiring) => {
	const { io } = wiring;
	const ogidoc = createOgidoc({
		fetch: io.fetch,
		hasOgidoc: () => Bun.which("ogidoc", { PATH: io.environment.PATH ?? "" }) !== null,
		ogidoc: async (argv, cwd) => {
			const { exitCode, stdout, stderr } = await runCli(io, ["ogidoc", ...argv], cwd);
			return { exitCode, output: `${stdout}${stderr}` };
		},
		writeNewFile: (path, text) => writeFile(path, text, { flag: "wx" }),
		wait: io.wait,
		retry: { attempts: 5, firstMs: 500 },
		store: fileBindingStore(join(wiring.root, "sessions.json")),
		turns: turnFiles(wiring.root),
		replyAction: `actions.${wiring.station}.ogidocReply`,
	});
	const hostOf = (tend: Tend<Region, Card>): OgidocHost => ({
		board: tend.board,
		manage: (start) => tend.manage(start),
		send: async (session, body, requestId) => { await tend.sessions.send({ id: session, body, delivery: "queue", when: "now", requestId }); },
	});
	type Section = ActionSection<Region, Card>;
	const actions: Record<(typeof OGIDOC_ACTIONS)[number], Section> = {
		ogidocStart: {
			description: "Start an Ogidoc session in your checkout and draw its plan on your own board. Workers draws it for you (drawnBy ogidoc) and keeps it in step with Ogidoc; the board stays yours. The person edits and comments there, and when they hand Ogidoc a turn, Workers sends you Ogidoc's prompt: you take the turn yourself and answer with ogidocReply. Ogidoc keeps the plan file and commits each turn. Calling it on a stopped session starts it again.",
			access: "all",
			input: {
				name: { type: "string" as const, optional: true, description: "The session's name; its plan is <name>.plan in your checkout. Defaults to the plan already there, else the checkout's folder name." },
				plan: { type: "string" as const, optional: true, description: "A first plan to write as <name>.plan, in Ogidoc's pseudocode. Leave out to open the plan that is there." },
			},
			run: async (tend: Tend<Region, Card>, input: { name?: string; plan?: string }, ctx: ActionProps) => {
				const session = workerOf(ctx.caller, undefined);
				const checkout = await wiring.checkoutOf(session);
				if (checkout === null) throw new Error("Only a Worker of this station with a checkout starts Ogidoc on its board.");
				return ogidoc.start(hostOf(tend), { session, checkout, ...(input.name === undefined ? {} : { name: input.name }), ...(input.plan === undefined ? {} : { plan: input.plan }) });
			},
		},
		ogidocStop: {
			description: "Stop a Worker's Ogidoc session. A turn waiting on the Worker is withdrawn. The plan and the board stay; ogidocStart brings it back.",
			access: "all",
			input: workerInput,
			run: (tend: Tend<Region, Card>, input: { sessionId?: string }, ctx: ActionProps) => ogidoc.stop(hostOf(tend), workerOf(ctx.caller, input.sessionId)),
		},
		ogidocReply: {
			description: "Answer the Ogidoc turn Workers handed you, once you have taken it in your checkout: reply is the final message Ogidoc's prompt asks for. Ogidoc commits the turn and redraws your board; end your turn after. One reply per turn.",
			access: "all",
			input: { reply: { type: "string" as const, description: "Your reply to Ogidoc's prompt, as it asks for it." } },
			run: (_tend: Tend<Region, Card>, input: { reply: string }, ctx: ActionProps) => ogidoc.reply(workerOf(ctx.caller, undefined), input.reply),
		},
		ogidocHand: {
			description: "End the person's turn on a Worker's Ogidoc session: the Worker takes the next turn.",
			access: "all",
			input: workerInput,
			run: (_tend: Tend<Region, Card>, input: { sessionId?: string }, ctx: ActionProps) => ogidoc.handToAgent(workerOf(ctx.caller, input.sessionId)),
		},
		ogidocUndo: {
			description: "Undo the last turn on a Worker's Ogidoc session: Ogidoc reverts its commit and puts the plan back.",
			access: "all",
			input: workerInput,
			run: (_tend: Tend<Region, Card>, input: { sessionId?: string }, ctx: ActionProps) => ogidoc.undo(workerOf(ctx.caller, input.sessionId)),
		},
		ogidocFinish: {
			description: "Remove a Worker's built Ogidoc plan and its files in one commit; the code it built stays. Ogidoc refuses while anything is open or not built.",
			access: "all",
			input: { sessionId: { type: "string" as const, description: "The Worker whose Ogidoc plan to finish; a Worker names itself." } },
			run: (_tend: Tend<Region, Card>, input: { sessionId: string }, ctx: ActionProps) => ogidoc.finish(workerOf(ctx.caller, input.sessionId)),
		},
		ogidocChoose: {
			description: "Show another of the options offered for a choice in a Worker's Ogidoc plan.",
			access: "all",
			input: { ...choiceInput, option: { type: "number" as const, description: "The option to show, counting from 1." } },
			run: (_tend: Tend<Region, Card>, input: { sessionId?: string; choice: string; option: number }, ctx: ActionProps) => ogidoc.choose(workerOf(ctx.caller, input.sessionId), input.choice, input.option - 1),
		},
		ogidocSettle: {
			description: "Keep the option a choice in a Worker's Ogidoc plan shows now; the other options go.",
			access: "all",
			input: choiceInput,
			run: (_tend: Tend<Region, Card>, input: { sessionId?: string; choice: string }, ctx: ActionProps) => ogidoc.settle(workerOf(ctx.caller, input.sessionId), input.choice),
		},
	};
	return { actions, tick: (tend: Tend<Region, Card>) => ogidoc.tick(hostOf(tend)) };
};
