import "../../../../test-support/dom";

import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, test } from "bun:test";

import { Branches } from "../../../../../../packages/kit/src/parts/branches/branches";
import { Code } from "../../../../../../packages/kit/src/parts/code/code";
import { Compare } from "../../../../../../packages/kit/src/parts/compare/compare";
import { Diagram } from "../../../../../../packages/kit/src/parts/diagram/diagram";
import { Look } from "../../../../../../packages/kit/src/parts/look/look";
import { Split } from "../../../../../../packages/kit/src/parts/split/split";
import { fixture } from "../../../../../../packages/view/src/fake";
import {
  drawnOnCanvas,
  pressingPorts,
  problemsOf,
} from "../../../../test-support/descriptions/seen";
import { drawnLive } from "../../../../test-support/descriptions/seen-live";
import {
  windowFactsOn,
  UNSCRIPTED,
} from "../../../../test-support/descriptions/ports";
import { fakeScroll } from "../../../../test-support/scroll";
import { Surface } from "../../description";
import { windowOf } from "../../window";

afterEach(cleanup);

describe("composable visual kit parts render cleanly", () => {
  test("Diagram renders groups, nodes, entities, edges, diff badges, and pins with zero problems", () => {
    const seen = drawnLive(Diagram.sample.text, fixture());
    expect(problemsOf(seen.view)).toEqual([]);
    expect(
      seen.view.container.querySelector('[data-diagram="flow"]'),
    ).not.toBeNull();
    expect(
      seen.view.container.querySelector('[data-diagram-group="daemon"]'),
    ).not.toBeNull();
    expect(
      seen.view.container.querySelector('[data-diagram-node="queue"]'),
    ).not.toBeNull();
    expect(
      seen.view.container.querySelector('[data-diagram-edge="watch->queue"]'),
    ).not.toBeNull();
    expect(seen.view.queryByText("flow")).toBeNull();
    expect(seen.view.getAllByText("Changed").length).toBeGreaterThan(0);
    expect(seen.view.container.textContent).toContain("Sync pipeline");
    expect(seen.view.container.textContent).toContain(
      "Unbounded memory growth under burst today.",
    );
  });

  test("Diagram renders ERD entities with typed fields and key badges", () => {
    const erd = [
      'root = Stack("stack", [schema])',
      'schema = Diagram("Garden model", "erd", [gardens, asks, Edge("gardens", "asks", "raises", "solid", "1..*", "same")])',
      'gardens = Entity("gardens", "gardens", [["id", "uuid", "PK"], ["parent_id", "uuid", "FK"]], "", "same")',
      'asks = Entity("asks", "asks", [["id", "uuid", "PK"], ["tendy_id", "uuid", "FK"]], ["indexed", "good"], "changed")',
    ].join("\n");
    const seen = drawnLive(erd, fixture());
    expect(problemsOf(seen.view)).toEqual([]);
    expect(
      seen.view.container.querySelector('[data-diagram="erd"]'),
    ).not.toBeNull();
    expect(
      seen.view.container.querySelector('[data-diagram-entity="gardens"]'),
    ).not.toBeNull();
    expect(seen.view.container.textContent).toContain("PK");
    expect(seen.view.container.textContent).toContain("raises · 1..*");
  });

  test("Code renders line numbers, diff styling, and inline line annotations", () => {
    const seen = drawnLive(Code.sample.text, fixture());
    expect(problemsOf(seen.view)).toEqual([]);
    expect(
      seen.view.container.querySelector('[data-code="diff"]'),
    ).not.toBeNull();
    expect(
      seen.view.container.querySelector('[data-code-annotation="4"]')
        ?.textContent,
    ).toContain("Caps memory growth under burst.");
  });

  test("Compare toggles between side-by-side and flip tabs", () => {
    const seen = drawnLive(Compare.sample.text, fixture());
    expect(problemsOf(seen.view)).toEqual([]);
    expect(seen.view.container.querySelectorAll("[data-side]").length).toBe(2);
    fireEvent.click(
      seen.view.getByRole("button", { name: "Switch to Flip view" }),
    );
    expect(seen.view.container.querySelectorAll('[role="tab"]').length).toBe(2);
    expect(seen.view.container.querySelectorAll("[data-side]").length).toBe(1);
    fireEvent.click(seen.view.getByRole("tab", { name: "After" }));
    expect(
      seen.view.container.querySelector('[data-side="After"]'),
    ).not.toBeNull();
  });

  test("Branches switches options, toggles side-by-side compare, and fires @Do presses", () => {
    const seen = drawnLive(Branches.sample.text, fixture());
    expect(problemsOf(seen.view)).toEqual([]);
    expect(
      seen.view.container.querySelector('[data-branches="options"]'),
    ).not.toBeNull();
    fireEvent.click(seen.view.getByRole("button", { name: /Use Option A/ }));
    expect(seen.seen.said).toEqual([
      "Use Option A (bounded coalescing queue) for sync retries.",
    ]);
    fireEvent.click(
      seen.view.getByRole("button", {
        name: "Compare two branches side by side",
      }),
    );
    expect(seen.view.container.querySelectorAll("[data-branch]").length).toBe(
      2,
    );
  });

  test("a Look puts one press on its box, and pressing it tells the Tendy its sentence", () => {
    const seen = drawnLive(Look.sample.text, fixture());
    expect(problemsOf(seen.view)).toEqual([]);
    expect(
      seen.view.queryByRole("button", { name: "Look at Board" }),
    ).toBeNull();
    fireEvent.click(seen.view.getByRole("button", { name: "Look at Roster" }));
    expect(seen.seen.said).toEqual([
      "Show the person apps/daemon/src/roster.ts where the roster is built once per change, and explain why.",
    ]);
  });

  test("Split composes Diagram beside Code with zero problems", () => {
    const seen = drawnLive(Split.sample.text, fixture());
    expect(problemsOf(seen.view)).toEqual([]);
    expect(
      seen.view.container.querySelector('[data-split="wide-left"]'),
    ).not.toBeNull();
    expect(
      seen.view.container.querySelector('[data-diagram="flow"]'),
    ).not.toBeNull();
    expect(
      seen.view.container.querySelector('[data-code="pseudocode"]'),
    ).not.toBeNull();
  });
});

test("on a wide canvas, a Diagram lays out for the room beside the conversation, never for its own room", () => {
  const laidIn = (roomWidth: number) => {
    const view = drawnOnCanvas(
      Diagram.sample.text,
      { width: 1400, height: 800 },
      (element) =>
        element.hasAttribute("data-diagram-room")
          ? { width: roomWidth, height: 0 }
          : { width: 360, height: 80 },
    );
    const room = view.container.querySelector("[data-diagram-room]")!;
    const laid = [
      room.getAttribute("data-direction"),
      room.getAttribute("data-scale"),
    ];
    cleanup();
    return laid;
  };
  expect(laidIn(300)).toEqual(laidIn(1200));
});

const PHONE = { width: 390, height: 700 };
const WIDE = { width: 1400, height: 800 };

test("a diagram on a phone fits the inside of its card, even below the reading scale of a scrolling page", () => {
  const text = Diagram.sample.text.replace("[arch]", "[Card([arch])]");
  const inside = 268;
  const view = drawnOnCanvas(text, PHONE, (element) =>
    element.hasAttribute("data-diagram-room")
      ? { width: inside, height: 0 }
      : { width: 420, height: 96 },
  );
  const room = view.container.querySelector<HTMLElement>(
    "[data-diagram-room]",
  )!;
  const footprint = room.firstElementChild as HTMLElement;
  const drawing = footprint.firstElementChild as HTMLElement;
  const scale = Number(room.dataset.scale);
  expect(room.dataset.direction).toBe("down");
  expect(scale).toBeGreaterThan(0);
  expect(scale).toBeLessThan(0.75);
  expect(parseFloat(footprint.style.width)).toBeCloseTo(inside);
  expect(parseFloat(footprint.style.height)).toBeCloseTo(
    parseFloat(drawing.style.height) * scale,
  );
  expect(drawing.style.transform).toBe(`scale(${scale})`);
  expect(
    room
      .closest("[data-kit-card]")
      ?.classList.contains("has-[[data-wide]]:w-full"),
  ).toBe(true);
});

test.each([PHONE, WIDE])(
  "a small tree wraps its risks and reads its arrows in words at %j",
  (pane) => {
    const view = drawnOnCanvas(
      'root = Stack("stack", [Diagram("Orders", "flow", [Node("a", "Shop", [], "", "changed"), Node("b", "Orders", [], "", "added"), Node("c", "Invoices", [], "", "removed"), Edge("a", "b", "keeps", "solid", "", "same"), Edge("a", "c", "drops", "solid", "", "same"), Pin("b", "!", "Might vanish", "warn")])])',
      pane,
      () => null,
    );
    expect(view.getByRole("img").getAttribute("aria-label")).toBe(
      "Shop keeps Orders. Shop drops Invoices. Changed: Shop. New: Orders. Gone: Invoices. Risk at Orders: Might vanish.",
    );
    for (const word of ["Changed", "New", "Gone", "Might vanish"])
      expect(view.getByText(word)).toBeTruthy();
    expect(view.queryByText("flow")).toBeNull();
  },
);

test("a narrow page still lets a diagram scroll at a readable size", () => {
  const scroll = fakeScroll();
  scroll.placeOf = (element) =>
    element.hasAttribute("data-diagram-room")
      ? { width: 100, height: 0 }
      : null;
  const view = render(
    <Surface
      text={Diagram.sample.text}
      ports={{
        ...pressingPorts(() => {}),
        window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }),
      }}
    />,
  );
  const room = view.container.querySelector<HTMLElement>(
    "[data-diagram-room]",
  )!;
  expect([
    room.dataset.scale,
    room.classList.contains("overflow-x-auto"),
  ]).toEqual(["0.75", true]);
});

test("Compare, Split and Branches respond to their container on narrow boards and retain their intrinsic width on wide boards", () => {
  const containedIn = (text: string, pane: typeof PHONE) => {
    const view = drawnOnCanvas(text, pane, () => null);
    const holder = view.container.querySelector<HTMLElement>(
      "[data-compare], [data-split], [data-branches]",
    )!;
    const contained = [...holder.classList].some((name) =>
      name.startsWith("@container"),
    );
    cleanup();
    return contained;
  };
  for (const part of [Compare, Split, Branches]) {
    expect([
      containedIn(part.sample.text, PHONE),
      containedIn(part.sample.text, WIDE),
    ]).toEqual([true, false]);
  }
});
