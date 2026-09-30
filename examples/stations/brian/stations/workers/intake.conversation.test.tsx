import "../../testing/test-dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";

import { TendViewProvider, type TendViewRuntime } from "tend/kit";

import { NewWorker } from "./intake";

afterEach(() => {
	cleanup();
});

const fixture = (repositories: string[]) => {
	const station = {
		id: "workers", title: "Workers", updatedRevision: 0,
		draw: { repositories, defaultRepository: repositories[0] ?? "" }, view: null,
		pendingVersion: null, sessions: [], frame: null,
	} as unknown as TendViewRuntime["station"];
	const calls: unknown[] = [];
	const dispatch = async (_action: string, input: object) => { calls.push(input); return { slot: "slot-1" }; };
	const view = render(<TendViewProvider runtime={{ station, titleId: "workers-title" }}>
		<NewWorker dispatch={dispatch} open onClose={() => {}} onHandedOff={() => {}} />
	</TendViewProvider>);
	fireEvent.change(view.getByRole("textbox", { name: "Message" }), { target: { value: "Discuss the plan" } });
	return { view, calls };
};

test("with no repositories the draft starts as a conversation-only Worker", async () => {
	const { view, calls } = fixture([]);
	await waitFor(() => expect(calls).toMatchObject([{ workspace: { mode: "conversation" } }]));
	expect(view.getByText("This Worker starts with no checkout.")).toBeDefined();
	expect(view.queryByText("Repository")).toBeNull();
});

test("with several repositories the draft starts on an isolated clone of the default", async () => {
	const { view, calls } = fixture(["app", "other"]);
	await waitFor(() => expect(calls).toMatchObject([{ workspace: { mode: "isolated", repository: "app", branch: "main" } }]));
	expect(view.getByRole("button", { name: "app" })).toBeDefined();
});
