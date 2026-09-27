import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";

import { TendViewProvider, type TendViewRuntime } from "tend/kit";

import { NewWorker } from "./intake";

afterEach(() => cleanup());

const fixture = (repositories: string[]) => {
	const titleActions = document.createElement("div");
	document.body.append(titleActions);
	const context = {
		id: "workers", title: "Workers", updatedRevision: 0, draw: { repositories }, view: null,
		pendingVersion: null, sessions: [], frame: null,
	} as unknown as TendViewRuntime["context"];
	const calls: unknown[] = [];
	const dispatch = async (_action: string, input: unknown) => { calls.push(input); return {}; };
	const view = render(<TendViewProvider runtime={{ context, titleActions, titleId: "workers-title" }}>
		<NewWorker dispatch={dispatch as never} openRequest={0} onSent={() => undefined} />
	</TendViewProvider>);
	fireEvent.click(view.getByRole("button", { name: "New worker" }));
	fireEvent.input(view.getByRole("textbox"), { target: { value: "Discuss the plan" } });
	return { view, calls, titleActions };
};

test("with no repositories the intake starts a conversation-only Worker", async () => {
	const { view, calls, titleActions } = fixture([]);
	expect(view.getByText("Conversation · no checkout")).toBeDefined();
	expect(view.queryByText("Choose repository")).toBeNull();
	fireEvent.click(view.getByRole("button", { name: "Start worker" }));
	await waitFor(() => expect(calls).toMatchObject([{ goal: "Discuss the plan", workspace: { mode: "conversation" } }]));
	titleActions.remove();
});

test("with several repositories the intake requires an explicit choice before an isolated launch", async () => {
	const { view, calls, titleActions } = fixture(["app", "other"]);
	expect(view.getByText("Choose repository")).toBeDefined();
	expect(view.getByRole("button", { name: "Start worker" }).hasAttribute("disabled")).toBe(true);
	fireEvent.click(view.getByRole("button", { name: "Choose repository" }));
	fireEvent.click(view.getByText("other"));
	fireEvent.click(view.getByRole("button", { name: "Start worker" }));
	await waitFor(() => expect(calls).toMatchObject([{ workspace: { mode: "isolated", repository: "other", branch: "main" } }]));
	titleActions.remove();
});
