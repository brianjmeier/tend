import { afterEach, expect, test } from "bun:test";
import { cleanup, render, within } from "../../../../../packages/renderer/test-support/render";
import { TendViewProvider, type TendViewRuntime } from "tend/kit";
import { TicketDesk } from "./desk";
import { drawOf } from "./testing/board";
import { NOW } from "./testing/world";

afterEach(cleanup);

const mountDescription = (body: string) => {
	const draw = drawOf({ now: NOW, tickets: [{ id: "THE-1", title: "Read this ticket", status: "backlog", body }] });
	const runtime: TendViewRuntime = {
		station: { id: "backlog", title: "Backlog", updatedRevision: 0, draw, view: null, pendingVersion: null, sessions: [], frame: null } as TendViewRuntime["station"],
		titleId: "backlog-title", now: Date.parse(NOW),
	};
	const view = render(<TendViewProvider runtime={runtime}><TicketDesk draw={draw} sessions={[]} frame={null} dispatch={async () => ({})} stage={{ key: null, open: () => {}, close: () => {} }} staged="THE-1" Conversation={() => null} /></TendViewProvider>);
	const description = view.container.querySelector("[data-ticket-body]") as HTMLElement;
	return { view, draw, description };
};

test("ticket descriptions expose Markdown reading structure while preserving original body", () => {
	const body = "## Acceptance\n\n- First step\n- Second with `code`\n\n[Reference](https://example.test/guide)\n\n```ts\nconst answer = 42\n```";
	const { draw, description } = mountDescription(body);
	expect(within(description).getByRole("heading", { name: "Acceptance", level: 2 })).toBeDefined();
	expect(within(description).getAllByRole("listitem")).toHaveLength(2);
	expect(description.querySelector("code")?.textContent).toBe("code");
	expect(description.querySelector("pre")?.textContent).toContain("const answer = 42");
	expect(within(description).getByRole("link", { name: "Reference" }).getAttribute("href")).toBe("https://example.test/guide");
	expect(draw.rows.find((row) => row.id === "THE-1")?.body).toBe(body);
});

test("ticket Markdown never mounts HTML, remote images or unsafe links", () => {
	const { description } = mountDescription('<script>alert("unsafe")</script>\n\n![external image](https://example.test/pixel.png)\n\n[Unsafe](javascript:alert(1))\n\nA very long address: https://example.test/' + "a".repeat(350));
	expect(description.querySelector("script, iframe, img")).toBeNull();
	expect(within(description).queryByRole("link", { name: "Unsafe" })).toBeNull();
	expect(description.textContent).toContain('<script>alert("unsafe")</script>');
	expect(description.textContent).toContain("external image");
	expect(description.textContent).toContain("a".repeat(350));
});

test("an empty ticket description keeps its explicit empty state", () => {
	const { description } = mountDescription("");
	expect(within(description).getByText("No description.")).toBeDefined();
});
