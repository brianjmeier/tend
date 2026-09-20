import { expect, test } from "bun:test";

import { DELIVERIES, DELIVERY_DESCRIPTION, DELIVERY_REFUSAL, deliverMessage, deliveryInput, deliveryOf, HOW_OF_DELIVERY } from "./message-delivery";
import { addressableOf, recipientOf } from "./worker-messaging";
import type { RosterEntry } from "../lib/worker-roster";

const sessions = () => {
	const calls: { verb: string; input: unknown }[] = [];
	return {
		calls,
		send: async (input: unknown) => { calls.push({ verb: "send", input }); },
		prompt: async (input: unknown) => { calls.push({ verb: "prompt", input }); },
		revive: async (id: string) => { calls.push({ verb: "revive", input: id }); },
	};
};

test("the two deliveries and no third: the tool's description names both with when to use each and says there is no default; an absent or unknown choice is refused with both repeated", () => {
	expect(DELIVERIES).toEqual(["queue", "steer"]);
	expect(deliveryInput).toMatchObject({ type: "string", enum: ["queue", "steer"], description: DELIVERY_DESCRIPTION });
	for (const phrase of ["no default", '"queue"', "next turn boundary", "woken if resting", "reports, answers, findings", '"steer"', "interrupts the recipient's running turn after its current tool call", "revived and takes it as its next turn", "only to stop or redirect work in flight"]) expect(DELIVERY_DESCRIPTION).toContain(phrase);
	expect(DELIVERY_DESCRIPTION).not.toContain("follow-up");
	for (const value of [undefined, null, "", "mail", "prompt", "followUp", "QUEUE"]) expect(() => deliveryOf(value)).toThrow(DELIVERY_REFUSAL);
	for (const phrase of ['"queue"', '"steer"', "no default"]) expect(DELIVERY_REFUSAL).toContain(phrase);
	expect(deliveryOf("queue")).toBe("queue");
	expect(deliveryOf("steer")).toBe("steer");
	expect(HOW_OF_DELIVERY).toEqual({ queue: "mail", steer: "steer" });
});

test("queue is mail and steer the daemon's interrupting prompt — mode steer, never followUp; a resting recipient is revived — after the mail, before the prompt — and a live one only delivered to", async () => {
	const live = sessions();
	await deliverMessage(live, { to: "s1", body: "Findings.", delivery: "queue", isAlive: true });
	await deliverMessage(live, { to: "s1", body: "Stop.", delivery: "steer", isAlive: true });
	expect(live.calls).toEqual([
		{ verb: "send", input: { id: "s1", body: "Findings." } },
		{ verb: "prompt", input: { id: "s1", message: "Stop.", mode: "steer" } },
	]);
	const resting = sessions();
	await deliverMessage(resting, { to: "s2", body: "Findings.", delivery: "queue", isAlive: false });
	await deliverMessage(resting, { to: "s2", body: "Stop.", delivery: "steer", isAlive: false });
	expect(resting.calls).toEqual([
		{ verb: "send", input: { id: "s2", body: "Findings." } },
		{ verb: "revive", input: "s2" },
		{ verb: "revive", input: "s2" },
		{ verb: "prompt", input: { id: "s2", message: "Stop.", mode: "steer" } },
	]);
	const refused = sessions();
	await expect(deliverMessage(refused, { to: "s3", body: "x", delivery: "mail" as never, isAlive: true })).rejects.toThrow(DELIVERY_REFUSAL);
	expect(refused.calls).toEqual([]);
});

const entry = (slot: string, over: Partial<RosterEntry>): RosterEntry => ({ slot, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: slot, sessionId: `sess-${slot}`, ...over });

test("who a Worker may address: its direct background children, its supervisor and the sessions standing in the workflow it owns — once each, never itself, never an archived or departed one, never a frontline peer it delegated", () => {
	const entries: RosterEntry[] = [
		entry("me", { supervisor: "sess-boss" }),
		entry("boss", {}),
		entry("child", { role: "background", supervisor: "sess-me" }),
		entry("gone", { role: "background", supervisor: "sess-me", archived: true }),
		entry("left", { role: "background", supervisor: "sess-me", departed: true }),
		entry("peer", { origin: { kind: "session", sessionId: "sess-me" } }),
		entry("grandchild", { role: "background", supervisor: "sess-child" }),
		entry("pending", { role: "background", supervisor: "sess-me", sessionId: undefined }),
	];
	expect(addressableOf("sess-me", entries, ["sess-me", "sess-child", "sess-node"])).toEqual([
		{ sessionId: "sess-boss", relation: "your supervisor" },
		{ sessionId: "sess-child", relation: "your sub-Worker" },
		{ sessionId: "sess-node", relation: "standing in your workflow" },
	]);
	expect(addressableOf("sess-peer", entries, [])).toEqual([]);
	const board = [{ id: "sess-me", alive: true }, { id: "sess-child", alive: false }, { id: "sess-boss", alive: true }];
	const me = { kind: "agent", sessionId: "sess-me" } as const;
	/* By slot or by id; the board says whether it rests, and a session off the board — standing in a node — is taken as live. */
	expect(recipientOf({ to: "child", caller: me, entries, standing: [], sessions: board })).toEqual({ sessionId: "sess-child", isAlive: false });
	expect(recipientOf({ to: "sess-boss", caller: me, entries, standing: [], sessions: board })).toEqual({ sessionId: "sess-boss", isAlive: true });
	expect(recipientOf({ to: "sess-node", caller: me, entries, standing: ["sess-node"], sessions: board })).toEqual({ sessionId: "sess-node", isAlive: true });
	expect(() => recipientOf({ to: "me", caller: me, entries, standing: [], sessions: board })).toThrow("you are its sender");
	expect(() => recipientOf({ to: "sess-peer", caller: me, entries, standing: [], sessions: board })).toThrow('"sess-peer" is not one of the sessions you may address — your sub-Workers, your supervisor and the sessions standing in the workflow you own: sess-boss (your supervisor), sess-child (your sub-Worker).');
	expect(() => recipientOf({ to: "sess-me", caller: { kind: "agent", sessionId: "sess-nobody" }, entries, standing: [], sessions: board })).toThrow("none stand right now");
	expect(recipientOf({ to: "child", caller: { kind: "user" }, entries, standing: [], sessions: board })).toEqual({ sessionId: "sess-child", isAlive: false });
	expect(() => recipientOf({ to: "sess-node", caller: { kind: "user" }, entries, standing: ["sess-node"], sessions: board })).toThrow('No session "sess-node" is on this board.');
});
