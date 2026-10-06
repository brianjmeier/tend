import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "../../../../../packages/renderer/test-support/render";
import { TendViewProvider, type TendViewRuntime } from "tend/kit";
import TunnelsView from "./tend.view";

afterEach(() => { cleanup(); document.querySelectorAll("[data-tunnel-test-slot]").forEach((slot) => slot.remove()); });

const mount = (refusal?: string, pending?: Promise<object>) => {
	const slot = document.createElement("span");
	slot.setAttribute("data-tunnel-test-slot", "");
	document.body.appendChild(slot);
	const calls: { action: string; input: object }[] = [];
	const draw = { tunnels: [], outcomes: [], remote: { kind: "polling" as const }, checkedAt: "" };
	const runtime: TendViewRuntime = {
		station: { id: "tunnels", title: "Tunnels", updatedRevision: 0, draw, view: null, pendingVersion: null, sessions: [], frame: null } as TendViewRuntime["station"],
		titleId: "tunnels-title", now: 0, titleActions: slot,
	};
	const view = render(<TendViewProvider runtime={runtime}><TunnelsView draw={draw} sessions={[]} frame={null} stage={{ key: null, open: () => {}, close: () => {} }} dispatch={async (action, input) => { calls.push({ action, input }); if (refusal !== undefined) throw new Error(refusal); return pending ?? {}; }} /></TendViewProvider>);
	fireEvent.click(within(slot).getByRole("button", { name: "Open tunnel" }));
	return { view, calls };
};

test("invalid ports explain the accepted range at the field, retain input, and never dispatch", () => {
	const { view, calls } = mount();
	const field = view.getByRole("textbox", { name: "Devbox port" }) as HTMLInputElement;
	expect(field.getAttribute("aria-invalid")).toBeNull();
	for (const value of ["0", "1", "1023", "-1", "words", "65536", "1.5"]) {
		fireEvent.input(field, { target: { value } });
		expect(field.value).toBe(value);
		expect(field.getAttribute("aria-invalid")).toBe("true");
		const reason = document.getElementById(field.getAttribute("aria-describedby") ?? "");
		expect(reason?.textContent).toBe("Enter a port from 1024 to 65535.");
		const intake = field.closest("[data-intake]");
		if (!(intake instanceof HTMLElement)) throw new Error("The port field has no HTML intake container.");
		expect((within(intake).getByRole("button", { name: "Open tunnel" }) as HTMLButtonElement).disabled).toBe(true);
		fireEvent.keyDown(field, { key: "Enter", metaKey: true });
		expect(calls).toEqual([]);
	}
	for (const value of ["1024", "3000", "65535"]) {
		fireEvent.input(field, { target: { value } });
		expect(field.getAttribute("aria-invalid")).toBeNull();
		expect(field.getAttribute("aria-describedby")).toBeNull();
		expect((within(field.closest("[data-intake]")!).getByRole("button", { name: "Open tunnel" }) as HTMLButtonElement).disabled).toBe(false);
	}
	fireEvent.input(field, { target: { value: "" } });
	expect(field.getAttribute("aria-invalid")).toBeNull();
	expect(calls).toEqual([]);
});


test("a valid port submits its numeric value and clears only after success", async () => {
	const { view, calls } = mount();
	const field = view.getByRole("textbox", { name: "Devbox port" });
	fireEvent.input(field, { target: { value: "3000" } });
	fireEvent.keyDown(field, { key: "Enter", metaKey: true });
	await waitFor(() => expect(calls).toEqual([{ action: "open", input: { port: 3000 } }]));
	await waitFor(() => expect(view.queryByRole("textbox", { name: "Devbox port" })).toBeNull());
	fireEvent.click(within(document.querySelector("[data-tunnel-test-slot]")!).getByRole("button", { name: "Open tunnel" }));
	expect((view.getByRole("textbox", { name: "Devbox port" }) as HTMLInputElement).value).toBe("");
});

test("a refused valid port stays in the intake with the refusal", async () => {
	const { view, calls } = mount("Port is already in use");
	const field = view.getByRole("textbox", { name: "Devbox port" }) as HTMLInputElement;
	fireEvent.input(field, { target: { value: "3000" } });
	fireEvent.keyDown(field, { key: "Enter", metaKey: true });
	await waitFor(() => expect(within(field.closest("[data-intake]")!).getByText("Port is already in use")).toBeDefined());
	expect(field.value).toBe("3000");
	expect(view.getAllByText("Port is already in use")).toHaveLength(1);
	expect(calls).toEqual([{ action: "open", input: { port: 3000 } }]);
});


test("an older successful open does not erase a newly typed port", async () => {
	let succeed!: (value: object) => void;
	const pending = new Promise<object>((resolve) => { succeed = resolve; });
	const { view, calls } = mount(undefined, pending);
	const field = view.getByRole("textbox", { name: "Devbox port" });
	fireEvent.input(field, { target: { value: "3000" } });
	fireEvent.keyDown(field, { key: "Enter", metaKey: true });
	await waitFor(() => expect(calls).toHaveLength(1));
	fireEvent.input(field, { target: { value: "4000" } });
	succeed({});
	await waitFor(() => expect(view.queryByRole("textbox", { name: "Devbox port" })).toBeNull());
	fireEvent.click(within(document.querySelector("[data-tunnel-test-slot]")!).getByRole("button", { name: "Open tunnel" }));
	expect((view.getByRole("textbox", { name: "Devbox port" }) as HTMLInputElement).value).toBe("4000");
});
