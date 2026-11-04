import { defineStation, local, type ActionEffect, type ActionProps, type InferActionInput, type Tend } from "tend";
import { zellij } from "tend/terminals";

import { titled } from "./lib/action-titles";
import { stateRoot } from "./lib/private-state";
import { realStationIo } from "./lib/station-io";
import { createOgidoc, type OgidocDraw } from "./controller";
import { fileBindingStore } from "./store";

const io = realStationIo(process.env);

const ogidoc = createOgidoc({
	fetch: io.fetch,
	hasOgidoc: () => Bun.which("ogidoc", { PATH: process.env.PATH ?? "" }) !== null,
	ogidoc: async (argv, cwd) => {
		const child = io.processes.spawn(["ogidoc", ...argv], { cwd, env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		return { exitCode, output: `${stdout}${stderr}` };
	},
	ogidocArgs: [],
	wait: io.wait,
	retry: { attempts: 5, firstMs: 500 },
	store: fileBindingStore(stateRoot(process.env, "ogidoc", "sessions.json")),
});

const TITLES: Readonly<Record<string, string>> = {
	start: "Start an Ogidoc session",
	list: "List the Ogidoc sessions",
	handToAgent: "Hand to the agent",
	undo: "Undo last turn",
	finish: "Finish",
	startAgain: "Start again",
	stop: "Stop an Ogidoc session",
	choose: "Show another option",
	settle: "Keep the option shown",
};

const EFFECTS: Readonly<Record<string, ActionEffect>> = {
	start: "outside",
	handToAgent: "outside",
	undo: "outside",
	finish: "deletes",
	startAgain: "outside",
	stop: "outside",
	choose: "outside",
	settle: "outside",
};

const nameInput = { name: { type: "string", description: "The Ogidoc session's name." } } as const;
const startInput = {
	repo: { type: "string", description: "The absolute path of the Git repository the plan lives in, on this machine." },
	name: { type: "string", optional: true, description: "The session's name; its plan is <name>.plan in the repository. Defaults to the repository's folder name." },
	agent: { type: "string", optional: true, enum: ["claude", "pi"], description: "The agent Ogidoc runs for its turns. Defaults to Ogidoc's own choice." },
	conversation: { type: "string", optional: true, description: "The conversation whose board shows the plan. Defaults to the calling conversation." },
} as const;
const choiceInput = { ...nameInput, choice: { type: "string", description: "The choice's id, as the plan shows it (c1)." } } as const;
const chooseInput = { ...choiceInput, option: { type: "number", description: "The option to show, counting from 1." } } as const;

const ownerOf = (conversation: string | undefined, ctx: ActionProps): string => {
	if (conversation !== undefined && conversation.trim() !== "") return conversation.trim();
	if (ctx.caller.kind === "agent") return ctx.caller.sessionId;
	throw new Error("Name the conversation whose board shows the plan: your edits and comments there reach Ogidoc.");
};

type Host = Tend<OgidocDraw>;

export default defineStation<OgidocDraw>({
	id: "ogidoc",
	title: "Ogidoc",
	icon: "pencil",
	machine: local({ terminal: zellij() }),
	loop: { every: "3s", run: (tend: Host) => ogidoc.tick(tend) },
	actions: titled(TITLES, EFFECTS, {
		start: {
			description: "Start Ogidoc on a plan in a Git repository and draw the plan on a conversation's board. The person edits and comments on the board; Ogidoc's agent takes its turns in Ogidoc, one commit per turn.",
			input: startInput,
			access: "all",
			run: (tend: Host, input: InferActionInput<typeof startInput>, ctx: ActionProps) =>
				ogidoc.start(tend, { repo: input.repo, name: input.name, agent: input.agent, owner: ownerOf(input.conversation, ctx) }),
		},
		list: {
			description: "Read the Ogidoc sessions this station holds: whose turn it is on each.",
			input: {},
			access: "all",
			readOnly: true,
			run: (tend: Host) => ogidoc.list(tend),
		},
		handToAgent: {
			description: "End the person's turn: Ogidoc's agent takes the next turn and commits it.",
			input: nameInput,
			access: "all",
			run: (_tend: Host, input: InferActionInput<typeof nameInput>) => ogidoc.handToAgent(input.name),
		},
		undo: {
			description: "Undo the agent's last turn: Ogidoc reverts its commit and puts the plan back as it was.",
			input: nameInput,
			access: "all",
			run: (_tend: Host, input: InferActionInput<typeof nameInput>) => ogidoc.undo(input.name),
		},
		finish: {
			description: "Remove a built plan and its files in one commit; the code it built stays. Ogidoc refuses while anything is open or not built.",
			input: nameInput,
			access: "user",
			run: (_tend: Host, input: InferActionInput<typeof nameInput>) => ogidoc.finish(input.name),
		},
		startAgain: {
			description: "Start a stopped Ogidoc session again on the same plan and board.",
			input: nameInput,
			access: "all",
			run: (tend: Host, input: InferActionInput<typeof nameInput>) => ogidoc.startAgain(tend, input.name),
		},
		stop: {
			description: "Stop an Ogidoc session's server. Its plan and board stay; Start again brings it back.",
			input: nameInput,
			access: "all",
			run: (tend: Host, input: InferActionInput<typeof nameInput>) => ogidoc.stop(tend, input.name),
		},
		choose: {
			description: "Show another of the options the agent offered for a choice in the plan.",
			input: chooseInput,
			access: "all",
			run: (_tend: Host, input: InferActionInput<typeof chooseInput>) => ogidoc.choose(input.name, input.choice, input.option - 1),
		},
		settle: {
			description: "Keep the option a choice shows now; the other options go.",
			input: choiceInput,
			access: "all",
			run: (_tend: Host, input: InferActionInput<typeof choiceInput>) => ogidoc.settle(input.name, input.choice),
		},
	}),
});
