import "../../testing/test-dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";

import { TendViewProvider, type TendViewRuntime } from "tend/kit";

import { NewWorker } from "./intake";

afterEach(() => {
	cleanup();
	window.sessionStorage.removeItem("tend.workers.new-draft.v1:workers");
});

const fixture = (repositories: string[]) => {
	const context = {
		id: "workers", title: "Workers", updatedRevision: 0,
		draw: { repositories, defaultRepository: repositories[0] ?? "" }, view: null,
		pendingVersion: null, sessions: [], frame: null,
	} as unknown as TendViewRuntime["context"];
	const calls: unknown[] = [];
	const dispatch = async (_action: string, input: object) => { calls.push(input); return { slot: "slot-1" }; };
	const view = render(<TendViewProvider runtime={{ context, titleId: "workers-title" }}>
		<NewWorker dispatch={dispatch} open onClose={() => {}} onAccepted={() => {}} />
	</TendViewProvider>);
	fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Discuss the plan" } });
	return { view, calls };
};

test("with no repositories the first message starts a conversation-only Worker", async () => {
	const { view, calls } = fixture([]);
	expect(view.getByText("This Worker starts with no checkout.")).toBeDefined();
	expect(view.queryByText("Repository")).toBeNull();
	fireEvent.click(view.getByRole("button", { name: "Send" }));
	await waitFor(() => expect(calls).toMatchObject([{ goal: "Discuss the plan", workspace: { mode: "conversation" } }]));
});

test("with several repositories the default launches an isolated clone", async () => {
	const { view, calls } = fixture(["app", "other"]);
	expect(view.getByRole("button", { name: "app" })).toBeDefined();
	fireEvent.click(view.getByRole("button", { name: "Send" }));
	await waitFor(() => expect(calls).toMatchObject([{ workspace: { mode: "isolated", repository: "app", branch: "main" } }]));
});
