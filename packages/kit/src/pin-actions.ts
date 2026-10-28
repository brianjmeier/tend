import type { InferActionInput } from "../../tend/src/action-schema";
import type { ActionProps, Tend } from "../../tend/src/index";

const pinInput = {
	ladder: { type: "string", description: "The named ladder to walk, inside this station's fence." },
} as const;

/** The standard action through which a station lets its agents pin their
 *  own conversation to a named ladder. A station spreads it into its own
 *  `actions` to enable it; the person pins from the conversation itself. */
export const pinActions = {
	pinLadder: {
		access: "station",
		description: "Pin your own conversation to a named ladder inside this station's fence: from your next idle you run only on that ladder's rungs, until the person unpins it. A ladder the fence forbids is refused, naming the fence.",
		input: pinInput,
		run: async (tend: { readonly sessions: Pick<Tend["sessions"], "pin"> }, input: InferActionInput<typeof pinInput>, ctx: ActionProps) => {
			if (ctx.caller.kind !== "agent") throw new Error("pinLadder pins the calling agent's own conversation; the person pins from the conversation's header.");
			await tend.sessions.pin({ id: ctx.caller.sessionId, ladder: input.ladder });
			return { pinned: input.ladder };
		},
	},
} as const;
