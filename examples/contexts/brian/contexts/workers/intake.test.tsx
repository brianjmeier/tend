import "../../testing/test-dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import { TendViewProvider, type TendBoardStation, type TendViewRuntime } from "tend/kit"
import type { ConversationProgram } from "../../../../../packages/tend/src/handle"

import { NewWorker } from "./intake"

afterEach(cleanup)

const programs: readonly ConversationProgram[] = [
	{ id: "pi", label: "Pi", state: "ready", available: true },
	{ id: "opencode", label: "OpenCode", state: "installed", available: true },
]

const newWorkerIntake = () => {
	const titleActions = document.createElement("div")
	document.body.append(titleActions)
	let pickedProgram: string | null = null
	const calls: Array<{ action: string; input: object; program: string | null }> = []
	const context: TendBoardStation = {
		id: "workers",
		title: "Workers",
		updatedRevision: 0,
		draw: { repositories: ["brian/tend"], defaultRepository: "brian/tend" },
		view: null,
		pendingVersion: null,
		sessions: [],
		frame: null,
		/* Even with a station model set for Pi, the intake leaves the chosen
		   alternate program on its own default unless the person names a route. */
		defaults: { model: { provider: "openai", modelId: "gpt-5.6-terra" } },
		agent: "pi",
		agentLabel: "Pi",
	}
	const runtime: TendViewRuntime = {
		context,
		titleId: "workers-title",
		titleActions,
		addsSessions: true,
		start: {
			agent: { program: "pi", label: "Pi" },
			programs: async () => ({ currentProgram: "pi", programs }),
			run: (program, submit) => {
				pickedProgram = program
				return submit()
			},
		},
	}
	const view = render(
		<TendViewProvider runtime={runtime}>
			<NewWorker
				dispatch={async (action, input) => {
					calls.push({ action, input, program: pickedProgram })
					return {}
				}}
				onSent={() => {}}
				openRequest={0}
			/>
		</TendViewProvider>,
	)
	return { view, calls, titleActions }
}

const pickOpenCode = async (view: ReturnType<typeof newWorkerIntake>["view"]) => {
	fireEvent.click(view.getByRole("button", { name: "New worker" }))
	fireEvent.click(view.getByRole("button", { name: "Provider: Pi" }))
	fireEvent.click(await view.findByRole("menuitemradio", { name: "OpenCode" }))
}

test("OpenCode intake leaves Model blank so its own default is used", async () => {
	const { view, calls, titleActions } = newWorkerIntake()
	await pickOpenCode(view)
	const model = view.getByRole("textbox", { name: "Model" }) as HTMLInputElement
	expect(model.value).toBe("")
	expect(model.placeholder).toBe("provider/model · blank uses selected program default")
	fireEvent.input(view.getByRole("textbox", { name: "Goal" }), { target: { value: "Use OpenCode default" } })
	fireEvent.click(view.getByRole("button", { name: "Start worker" }))

	await waitFor(() => expect(calls).toHaveLength(1))
	expect(calls[0]).toEqual({
		action: "delegate",
		program: "opencode",
		input: {
			role: "frontline",
			goal: "Use OpenCode default",
			workspace: { mode: "isolated", repository: "brian/tend", branch: "main" },
		},
	})
	titleActions.remove()
})

test("New worker sends an editable explicit model route through the picked OpenCode start", async () => {
	const { view, calls, titleActions } = newWorkerIntake()
	await pickOpenCode(view)
	fireEvent.input(view.getByRole("textbox", { name: "Goal" }), { target: { value: "Check the new route" } })
	const model = view.getByRole("textbox", { name: "Model" }) as HTMLInputElement
	fireEvent.input(model, { target: { value: "opencode-go/gpt-5.6-luna" } })
	fireEvent.click(view.getByRole("button", { name: "Start worker" }))

	await waitFor(() => expect(calls).toHaveLength(1))
	expect(calls[0]).toEqual({
		action: "delegate",
		program: "opencode",
		input: {
			role: "frontline",
			goal: "Check the new route",
			workspace: { mode: "isolated", repository: "brian/tend", branch: "main" },
			model: "opencode-go/gpt-5.6-luna",
		},
	})
	titleActions.remove()
})
