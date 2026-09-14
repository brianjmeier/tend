import "./lib/test-dom";
import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { TendViewProvider, type RegionProps, type TendViewRuntime } from "tend/kit";
import Profile from "./tend.view";
import type { ProfileDraw } from "./controller";

afterEach(cleanup);
const personal = { mode: "personal", personalRepository: "tend" } as const;
const work = { mode: "work", personalRepository: "tend" } as const;
const base = { selection: personal, appliedSelection: personal };
function mount(draw: ProfileDraw, dispatch: RegionProps<ProfileDraw>["dispatch"], apply?: TendViewRuntime["applyContextConfiguration"]) {
 const props = { draw, dispatch, sessions: [], frame: null, stage: { key: null, open() {}, close() {} } } as unknown as RegionProps<ProfileDraw>;
 const runtime = { context: { id: "profile" }, titleId: "profile-title", ...(apply === undefined ? {} : { applyContextConfiguration: apply }) } as TendViewRuntime;
 return render(<TendViewProvider runtime={runtime}><Profile {...props} /></TendViewProvider>);
}
test("unchanged and unsupported Profile actions explain their disabled state", () => {
 const view = mount(base, async () => ({}));
 const apply = view.getByRole("button", { name: "Profile applied" });
 expect((apply as HTMLButtonElement).disabled).toBe(true);
 expect(document.getElementById(apply.getAttribute("aria-describedby")!)?.textContent).toBe("This Tend version cannot apply profiles.");
 expect(view.getByText("Last confirmed: Personal · This Mac · Tend")).toBeDefined();
});
test("a saved Profile stays pending until activation and its receipt are both confirmed", async () => {
 let activate!: () => void;
 let acknowledge!: () => void;
 const actions: string[] = [];
 const view = mount(base, async (action) => {
  actions.push(action);
  if (action === "select") return { selection: work };
  await new Promise<void>(resolve => { acknowledge = resolve; });
  return {};
 }, () => new Promise<void>(resolve => { activate = resolve; }));
 fireEvent.click(view.getByRole("radio", { name: "Work" }));
 fireEvent.click(view.getByRole("button", { name: "Apply changes" }));
 await waitFor(() => expect(activate).toBeDefined());
 expect(actions).toEqual(["select"]);
 expect(view.getByText("Last confirmed: Personal · This Mac · Tend")).toBeDefined();
 activate();
 await waitFor(() => expect(actions).toEqual(["select", "applied"]));
 expect(view.getByText("Last confirmed: Personal · This Mac · Tend")).toBeDefined();
 acknowledge();
 await waitFor(() => expect(view.getByText("Last confirmed: Work · Devbox")).toBeDefined());
 expect((view.getByRole("button", { name: "Profile applied" }) as HTMLButtonElement).disabled).toBe(true);
});
test("failed Profile activation retains the confirmed configuration and exposes retry", async () => {
 const view = mount({ selection: work, appliedSelection: personal }, async () => ({}), async () => { throw new Error("Example activation refused"); });
 fireEvent.click(view.getByRole("button", { name: "Retry pending profile" }));
 await waitFor(() => expect(view.getByText("Example activation refused")).toBeDefined());
 expect(view.getByText("Last confirmed: Personal · This Mac · Tend")).toBeDefined();
 expect((view.getByRole("button", { name: "Retry pending profile" }) as HTMLButtonElement).disabled).toBe(false);
});
