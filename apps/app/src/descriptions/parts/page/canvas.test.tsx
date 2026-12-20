import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";

import { fakeClient } from "../../../../../../packages/client/src/fake";
import {
  PageId,
  TendyId,
  type View,
} from "../../../../../../packages/protocol/src/index";
import {
  fixture,
  fixtureBodies,
  FIXTURE_NOW,
  type FixtureBody,
} from "../../../../../../packages/view/src/fake";
import type { Act, Data } from "../../../../../../packages/view/src/index";
import { seqIds } from "../../../../../../packages/world/src/fake";
import { drawnWith } from "../../../../test-support/boards";
import { WindowOf } from "../../../../test-support/comments";
import { answersBodies, namedBy } from "../../../../test-support/pages";
import {
  portsFor,
  pressPort,
  UNSCRIPTED,
} from "../../../../test-support/descriptions/ports";
import { Surface } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";

afterEach(cleanup);

const OTTER = TendyId.spelled("t-dusk-otter");
const REED = TendyId.spelled("t-reed");

const CANVAS = 'root = Stack("stack", [Page("canvas")])';

const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`;

const canvasOf = async (
  here: TendyId,
  data: Data,
  bodies: readonly FixtureBody[],
  acts: Act[],
): Promise<HTMLElement> => {
  const client = fakeClient({
    live: [],
    reachable: true,
    script: { "boards.page": answersBodies(bodies) },
    stream: [],
  });
  const { view } = drawnWith(
    <WindowOf
      call={client.call}
      ids={seqIds()}
      threads={[]}
      waiting={[]}
      named={namedBy(fixtureBodies())}
      now={FIXTURE_NOW}
    >
      {(window) => (
        <Surface
          text={CANVAS}
          ports={{
            ...portsFor(
              { data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW },
              pressPort({
                sent: (act) => void acts.push(act),
                answers: UNSCRIPTED,
              }),
              () => {},
            ),
            window,
          }}
        />
      )}
    </WindowOf>,
  );
  await waitFor(() =>
    expect(view.container.querySelector("[data-page-fetching]")).toBeNull(),
  );
  return view.container;
};

const viewOnCanvas = (view: View): Data => {
  const data = fixture();
  return {
    ...data,
    drawn: data.drawn.map((one) =>
      one.by === OTTER && one.region === "canvas" ? { ...one, view } : one,
    ),
  };
};

const unheld = (): Data => {
  const data = fixture();
  return { ...data, pages: data.pages.filter((one) => one.tendy !== OTTER) };
};

describe("Page of a garden's canvas", () => {
  test("with a markdown page shows its list and code as elements in a card whose head is its first heading and who drew it, with no Comment press until the card is selected, and lets no html through", async () => {
    const shownOn = await canvasOf(OTTER, fixture(), fixtureBodies(), []);
    expect(shownOn.querySelector("[data-page] h4")).toBeNull();
    expect(
      [...shownOn.querySelectorAll("li")].map((item) => item.textContent),
    ).toEqual([
      "Line totals round once, at the end.",
      "Credits use the same rule.",
      "A <script> in a line name is shown as text.",
    ]);
    expect(shownOn.querySelector("script")).toBeNull();
    expect(
      shownOn.querySelector("[data-drawing-card] header")!.textContent,
    ).toBe("Rounding handed to review · Willow drew this · 1h ago");
    expect(shownOn.textContent).not.toContain(
      "Nothing is drawn on this board yet.",
    );
  });

  test("with a markdown page that names a Tendy's id shows that garden in the sentence, and pressing it opens the garden", async () => {
    const acts: Act[] = [];
    const linked = fixtureBodies().map((one) =>
      one.page === PageId.spelled("handoff")
        ? {
            ...one,
            body: {
              kind: "markdown" as const,
              markdown: "This PR is on t-reed.",
            },
          }
        : one,
    );
    const shownOn = await canvasOf(OTTER, fixture(), linked, acts);
    fireEvent.click(
      within(shownOn).getByRole("button", { name: "Open Thistle's garden" }),
    );
    expect(acts).toEqual([
      { kind: "open", subject: { kind: "tendy", tendy: REED } },
    ]);
  });

  test("with an html page shows it in a frame that runs nothing and reaches nothing, filling its card's room until it is measured, in a card at least as wide as the room gives up to 720 px and as wide as the page past that, which Fit reaches", async () => {
    const frame = (
      await canvasOf(REED, fixture(), fixtureBodies(), [])
    ).querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    expect(frame.getAttribute("srcdoc")!.startsWith(POLICY)).toBe(true);
    const card = frame.closest<HTMLElement>("[data-drawing-card]")!;
    expect([
      frame.style.width,
      frame.style.height,
      frame.className.split(" ").includes("min-w-full"),
      card.hasAttribute("data-wide"),
      card.className.split(" ").filter((one) => /^(min-|max-)?w-/.test(one)),
    ]).toEqual([
      "0px",
      "160px",
      true,
      true,
      ["w-min", "min-w-[min(var(--container-reading),calc(100%-26px))]"],
    ]);
  });

  test("with a page whose body is not here says so in words", async () => {
    const shownOn = await canvasOf(OTTER, unheld(), fixtureBodies(), []);
    expect(shownOn.textContent).toBe(
      "Handoff · Willow drew this · 1h agoThe page's words have not arrived.",
    );
    expect(shownOn.querySelector("iframe")).toBeNull();
  });

  test("with a view shows its words under a head naming the canvas in words and who drew it, and lets no html through", async () => {
    const shownOn = await canvasOf(
      OTTER,
      viewOnCanvas({
        kind: "stack",
        items: [
          { kind: "heading", text: "Retries", level: 2 },
          {
            kind: "prose",
            markdown:
              "Retries back off. A <script>alert(1)</script> stays words.",
          },
        ],
      }),
      fixtureBodies(),
      [],
    );
    expect([
      shownOn.querySelector("[data-drawn] h4")!.textContent,
      shownOn.querySelector("[data-drawn] [data-prose]")!.textContent,
    ]).toEqual([
      "Retries",
      "Retries back off. A <script>alert(1)</script> stays words.",
    ]);
    expect([
      shownOn.querySelector("script"),
      shownOn.querySelector("[data-drawing-card] header")!.textContent,
    ]).toEqual([null, "Canvas · Willow drew this · 1h ago"]);
  });

  test("a page's head is the page's own title, else a markdown page's first heading, else its id in words", async () => {
    const titled = fixtureBodies().map((one) =>
      one.tendy === REED && one.body.kind === "html"
        ? {
            ...one,
            body: {
              kind: "html" as const,
              html: one.body.html.replace(
                "<head>",
                "<head><title>Invoice 1042, for the plan</title>",
              ),
            },
          }
        : one,
    );
    const headOf = async (here: TendyId, bodies: readonly FixtureBody[]) => {
      const head = (await canvasOf(here, fixture(), bodies, [])).querySelector(
        "[data-drawing-card] header h3",
      )!.textContent;
      cleanup();
      return head;
    };
    expect([
      await headOf(REED, titled),
      await headOf(OTTER, fixtureBodies()),
      await headOf(REED, fixtureBodies()),
    ]).toEqual([
      "Invoice 1042, for the plan",
      "Rounding handed to review",
      "Invoice preview",
    ]);
  });
});
