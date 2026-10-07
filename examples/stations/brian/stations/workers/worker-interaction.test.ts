import { describe, expect, test } from "bun:test"
import type { ActionProps, Tend } from "tend"

import type { WorkerCard, WorkerRegion } from "./controller"
import { workerInteractionFor } from "./worker-interaction"

describe("Workers reply interaction", () => {
	const file = { type: "file" as const, machine: "machine-one", id: "upload-one", name: "notes.txt", mimeType: "text/plain", sizeBytes: 12 }
	const station = (caller: ActionProps["caller"]): ActionProps => ({
		caller,
		sessions: [{ id: "worker-one", alive: true }],
	} as ActionProps)
	const ports = { openAsks: () => [], isRostered: async () => true }

	test("the person forwards composer attachments and its chosen delivery through replyToWorker", async () => {
		const sent: unknown[] = []
		const tend = { sessions: { prompt: async (input: unknown) => { sent.push(input) } } } as unknown as Tend<WorkerRegion, WorkerCard>
		const interaction = workerInteractionFor(station({ kind: "user" }), ports)
		await interaction.reply(tend, { workerId: "worker-one", text: "", attachments: [file], delivery: "queue" } as never)
		expect(sent).toEqual([{ id: "worker-one", message: "", attachments: [file], delivery: "queue", recall: "" }])
	})

	test("the person's reply does not impose a shorter limit than the conversation prompt", async () => {
		const sent: unknown[] = []
		const tend = { sessions: { prompt: async (input: unknown) => { sent.push(input) } } } as unknown as Tend<WorkerRegion, WorkerCard>
		const interaction = workerInteractionFor(station({ kind: "user" }), ports)
		const words = "A".repeat(4_001)
		await interaction.reply(tend, { workerId: "worker-one", text: words } as never)
		expect(sent).toEqual([{ id: "worker-one", message: words, delivery: "queue", recall: words }])
		await expect(interaction.reply(tend, { workerId: "worker-one", text: " " } as never)).rejects.toThrow("A reply needs words or an attachment.")
	})

	test("a double cannot attach a file or select the person's delivery", async () => {
		const sent: unknown[] = []
		const tend = { sessions: { send: async (input: unknown) => { sent.push(input) } } } as unknown as Tend<WorkerRegion, WorkerCard>
		const interaction = workerInteractionFor(station({ kind: "agent", sessionId: "double-one" }), ports)
		const claimId = `double-claim-${"a".repeat(64)}`
		await expect(interaction.reply(tend, { workerId: "worker-one", claimId, text: "answer", attachments: [file] } as never)).rejects.toThrow("cannot include attachments")
		await expect(interaction.reply(tend, { workerId: "worker-one", claimId, text: "answer", delivery: "steer" } as never)).rejects.toThrow("cannot include attachments")
		expect(sent).toEqual([])
	})
})
