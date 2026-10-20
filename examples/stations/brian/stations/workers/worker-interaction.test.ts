import { describe, expect, test } from "bun:test"
import { agentCaller } from "tend/testing"
import type { ActionProps, Tend } from "tend"

import type { WorkerCard, WorkerRegion } from "./controller"
import { workerInteractionFor } from "./worker-interaction"

describe("Workers reply interaction", () => {
	const file = { type: "file" as const, machine: "machine-one", id: "upload-one", name: "notes.txt", mimeType: "text/plain", sizeBytes: 12 }
	const station = (caller: ActionProps["caller"]): ActionProps => ({
		caller,
		sessions: [{ id: "worker-one", alive: true }],
	} as ActionProps)
	const ports = { openAsks: () => [] }

	test("the person forwards composer attachments and its chosen delivery through replyToWorker, and its reply hands back what became of the words", async () => {
		const sent: unknown[] = []
		const tend = { sessions: { prompt: async (input: unknown) => { sent.push(input); return { turn: "handled" } } } } as unknown as Tend<WorkerRegion, WorkerCard>
		const interaction = workerInteractionFor(station({ kind: "user" }), ports)
		const answer = await interaction.reply(tend, { workerId: "worker-one", text: "", attachments: [file], delivery: "steer" } as never)
		expect(sent).toEqual([{ id: "worker-one", message: "", attachments: [file], delivery: "steer", recall: "" }])
		expect(answer).toEqual({ turn: "handled" })
	})

	test("the person's reply does not impose a shorter limit than the conversation prompt", async () => {
		const sent: unknown[] = []
		const tend = { sessions: { prompt: async (input: unknown) => { sent.push(input) } } } as unknown as Tend<WorkerRegion, WorkerCard>
		const interaction = workerInteractionFor(station({ kind: "user" }), ports)
		const words = "A".repeat(4_001)
		await interaction.reply(tend, { workerId: "worker-one", text: words, delivery: "steer" } as never)
		expect(sent).toEqual([{ id: "worker-one", message: words, delivery: "steer", recall: words }])
		await expect(interaction.reply(tend, { workerId: "worker-one", text: " " } as never)).rejects.toThrow("A reply needs words or an attachment.")
	})

	test("only the person reads a Worker's transcript here: an agent's read is refused", async () => {
		const tend = { sessions: { transcript: async () => ({ items: [] }) } } as unknown as Tend<WorkerRegion, WorkerCard>
		await expect(workerInteractionFor(station(agentCaller("agent-one")), ports).read(tend, { workerId: "worker-one" } as never)).rejects.toThrow("Only the person reads")
		expect(await workerInteractionFor(station({ kind: "user" }), ports).read(tend, { workerId: "worker-one" } as never)).toMatchObject({ items: [] })
	})

	test("only the person replies: an agent's reply is refused, whatever it carries", async () => {
		const sent: unknown[] = []
		const tend = { sessions: { prompt: async (input: unknown) => { sent.push(input) }, send: async (input: unknown) => { sent.push(input) } } } as unknown as Tend<WorkerRegion, WorkerCard>
		const interaction = workerInteractionFor(station(agentCaller("agent-one")), ports)
		await expect(interaction.reply(tend, { workerId: "worker-one", text: "answer" } as never)).rejects.toThrow("Only the person replies")
		expect(sent).toEqual([])
	})
})
