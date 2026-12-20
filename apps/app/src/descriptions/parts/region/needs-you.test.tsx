import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import {
  answersOf,
  waitOf,
  CallId,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { drawnLiveAt } from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");
const REED = TendyId.spelled("t-reed");
const OTTER = TendyId.spelled("t-dusk-otter");
const TIDAL_WREN = TendyId.spelled("t-tidal-wren");
const CAP = CallId.spelled("ask-cap");

const ASKS = 'root = Stack("stack", [Region("asks")])';

const drawnIn = (data: Data, here: TendyId) => drawnLiveAt(ASKS, data, here);

const heading = (shown: HTMLElement): string | null =>
  shown.querySelector("header")!.textContent;

const card = (shown: HTMLElement, key: string): HTMLElement =>
  shown.querySelector(`[data-ask="${key}"]`) as HTMLElement;

describe("Region of a garden's Needs you", () => {
  test("draws a card for each open ask with who asks, how long ago, the question and its lettered options, under a heading that counts them", () => {
    const { view } = drawnIn(fixture(), MOSS);
    const cap = within(card(view.container, CAP));
    expect(heading(view.container)).toBe("Needs you21 went ahead");
    expect(
      [
        cap.getByText("Linden"),
        cap.getByText("Fixer"),
        cap.getByText("Moss"),
        cap.getByText("41m"),
        cap.getByText("Cap per endpoint, or per plan?"),
      ].every(Boolean),
    ).toBe(true);
    const choices = within(
      cap.getByRole("radiogroup", { name: "Cap per endpoint, or per plan?" }),
    );
    expect(
      choices
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("aria-keyshortcuts")),
    ).toEqual(["A", "B"]);
    const alternatives = within(
      cap.getByRole("radiogroup", {
        name: "Instead of an option: Cap per endpoint, or per plan?",
      }),
    );
    expect(
      alternatives
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("aria-keyshortcuts")),
    ).toEqual(["S", "W"]);
    expect(
      cap.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Clear", "Open"]);
    expect(view.container.querySelectorAll("[data-ask]").length).toBe(2);
  });

  test("a Tendy's Safety asks are cleared together by one press naming whose they are, with the group they went ahead in and never on a card; its own question stays", async () => {
    const data = fixture();
    const cap = data.asks.find((one) => one.id === CAP)!;
    const SAFETY_WAIT =
      "Safety stopped this call and it did not run, so make it again exactly as made only if this answer allows it";
    const safety = (id: string) => ({
      ...cap,
      id: CallId.spelled(id),
      key: id,
      askedBy: "safety" as const,
      wants: {
        ...answersOf(cap.wants)!,
        wait: { kind: "assumption" as const, assumption: SAFETY_WAIT },
      },
    });
    const [jam, fig] = [safety("ask-jam"), safety("ask-fig")];
    const { view, seen } = drawnIn(
      { ...data, asks: [...data.asks, jam, fig] },
      MOSS,
    );
    const group = within(
      view.getByRole("region", { name: `Went ahead on: ${SAFETY_WAIT}` }),
    );
    const all = group.getByRole("button", {
      name: "Clear Linden's 2 Safety asks",
    });
    const onCards = [...view.container.querySelectorAll("[data-ask]")].filter(
      (one) =>
        within(one as HTMLElement).queryByRole("button", {
          name: /Safety asks/,
        }) !== null,
    );
    fireEvent.click(all);
    const confirm = within(
      view.getByRole("alertdialog", { name: "Clear these 2 Safety asks?" }),
    );
    await act(async () =>
      fireEvent.click(
        confirm.getByRole("button", { name: "Clear Linden's 2 Safety asks" }),
      ),
    );
    expect([onCards, all.querySelectorAll("svg").length, seen.acts]).toEqual([
      [],
      1,
      [
        { kind: "dismiss", ask: jam.id },
        { kind: "dismiss", ask: fig.id },
      ],
    ]);
  });

  test("a Tendy's proposals card stands with the asks waiting on the person, under no went-ahead heading", () => {
    const data = fixture();
    const cap = data.asks.find((one) => one.id === CAP)!;
    const proposals = {
      ...cap,
      id: CallId.spelled("ask-proposals"),
      key: "proposals",
      askedBy: "proposal" as const,
      wants: { ...answersOf(cap.wants)!, wait: { kind: "nothing" as const } },
    };
    const { view } = drawnIn(
      { ...data, asks: [...data.asks, proposals] },
      MOSS,
    );
    expect([
      heading(view.container),
      card(view.container, proposals.id).closest("[aria-labelledby]"),
    ]).toEqual(["Needs you31 went ahead", null]);
  });

  test("a lettered option pressed sends one answer with its ask and label", async () => {
    const { view, seen } = drawnIn(fixture(), MOSS);
    await act(async () =>
      fireEvent.click(
        within(card(view.container, CAP)).getByRole("radio", {
          name: "Per plan",
        }),
      ),
    );
    expect(seen.acts).toEqual([
      {
        kind: "answer",
        ask: CAP,
        version: 2,
        replies: [{ kind: "picked", labels: ["Per plan"], words: "" }],
      },
    ]);
  });

  test("an option's letter picks, and Enter sends the answer with that ask and label", async () => {
    const { view, seen } = drawnIn(fixture(), MOSS);
    card(view.container, CAP).focus();
    await act(async () => {
      fireEvent.keyDown(card(view.container, CAP), { key: "a" });
      fireEvent.keyDown(card(view.container, CAP), { key: "z" });
    });
    expect(seen.acts).toEqual([]);
    await act(
      async () =>
        void fireEvent.keyDown(document.activeElement!, { key: "Enter" }),
    );
    expect(seen.acts).toEqual([
      {
        kind: "answer",
        ask: CAP,
        version: 2,
        replies: [{ kind: "picked", labels: ["Per endpoint"], words: "" }],
      },
    ]);
  });

  test("who asks, pressed, opens the asker", async () => {
    const { view, seen } = drawnIn(fixture(), MOSS);
    await act(async () =>
      fireEvent.click(
        within(card(view.container, CAP)).getByRole("button", {
          name: "Open Linden",
        }),
      ),
    );
    expect(seen.acts).toEqual([
      { kind: "open", subject: { kind: "tendy", tendy: TIDAL_WREN } },
    ]);
  });

  test("with no ask and no trouble, the quiet line", () => {
    const { view } = drawnIn(fixture(), OTTER);
    expect([
      view.container.textContent,
      view.container.querySelector("[data-ask]"),
    ]).toEqual(["Needs you0Nothing waits on you.", null]);
  });
});

describe("Region of a garden's Needs you, an ask a Tendy went ahead on", () => {
  const GATE = CallId.spelled("ask-gate");
  const reversed = (data: Data): Data => ({
    ...data,
    asks: [...data.asks].reverse(),
  });

  test("draws after the ones that block, under the assumption it went ahead on, and the heading counts the two apart", () => {
    const { view } = drawnIn(reversed(fixture()), MOSS);
    const keys = [
      ...view.container.querySelectorAll<HTMLElement>("[data-ask]"),
    ].map((one) => one.dataset.ask);
    const went = view.getByRole("region", {
      name: "Went ahead on: The install stays refused.",
    });
    expect([keys, heading(view.container)]).toEqual([
      [CAP, GATE],
      "Needs you21 went ahead",
    ]);
    expect([
      card(view.container, CAP).compareDocumentPosition(went) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      went.contains(card(view.container, GATE)),
      went.contains(card(view.container, CAP)),
    ]).toEqual([Node.DOCUMENT_POSITION_FOLLOWING, true, false]);
  });

  test("answered, it sends one answer as an ask that blocks does", async () => {
    const { view, seen } = drawnIn(fixture(), MOSS);
    await act(async () =>
      fireEvent.click(
        within(card(view.container, GATE)).getByRole("radio", {
          name: "Refuse",
        }),
      ),
    );
    expect(seen.acts).toEqual([
      {
        kind: "answer",
        ask: GATE,
        version: 1,
        replies: [{ kind: "picked", labels: ["Refuse"], words: "" }],
      },
    ]);
  });

  test("its heading is said once, in words: what waits on you, then what went ahead, and the assumption's section is named by its own line", () => {
    const { view } = drawnIn(fixture(), MOSS);
    const header = view.container.querySelector("header")!;
    const spokenCounts = [...header.querySelectorAll("span")].filter(
      (one) => one.textContent !== "" && one.closest("[aria-hidden]") === null,
    );
    const went = view.getByRole("region", {
      name: "Went ahead on: The install stays refused.",
    });
    expect([
      within(header).getByRole("heading").getAttribute("aria-label"),
      spokenCounts.map((one) => one.textContent),
      went.getAttribute("aria-label"),
    ]).toEqual(["Needs you: 2 questions, 1 went ahead", [], null]);
  });

  test("with only asks that block, its heading says only what waits on you", () => {
    const { view } = drawnIn(
      {
        ...fixture(),
        asks: fixture().asks.filter((one) => waitOf(one).kind === "blocks"),
      },
      MOSS,
    );
    expect(
      view.getByRole("heading", { name: "Needs you: 1 question" }),
    ).toBeDefined();
  });

  test("with only asks that block, no went-ahead count and no assumption heading", () => {
    const { view } = drawnIn(
      {
        ...fixture(),
        asks: fixture().asks.filter((one) => waitOf(one).kind === "blocks"),
      },
      MOSS,
    );
    expect([
      heading(view.container),
      view.queryByRole("region", { name: /^Went ahead on/ }),
    ]).toEqual(["Needs you1", null]);
  });
});

describe("Region of a garden's Needs you, calls that wait for a link", () => {
  const callLine = (shown: HTMLElement, key: string): HTMLElement =>
    shown.querySelector(`[data-waiting-call="${key}"]`) as HTMLElement;

  test("a waiting call reads as pending with no alert and is not counted; a call refused when it landed says why and is counted", () => {
    const { view } = drawnIn(fixture(), REED);
    const pending = callLine(view.container, "call-1");
    const refused = callLine(view.container, "call-2");
    expect([
      pending.textContent,
      pending.getAttribute("data-refused"),
      within(pending).queryByRole("alert"),
    ]).toEqual([
      "Words to ThistleWaits for the link to devbox5mDrop",
      null,
      null,
    ]);
    expect([
      refused.getAttribute("data-refused"),
      within(refused).getByRole("alert").textContent,
    ]).toEqual(["", "Refused on devbox: Thistle has ended on devbox"]);
    expect(heading(view.container)).toBe("Needs you1");
  });

  test("each line has one press with a glyph that drops it", async () => {
    const { view, seen } = drawnIn(fixture(), REED);
    const drop = within(callLine(view.container, "call-1")).getByRole(
      "button",
      { name: "Drop Words to Thistle" },
    );
    expect([
      within(callLine(view.container, "call-1")).getAllByRole("button").length,
      drop.querySelector("svg") !== null,
    ]).toEqual([1, true]);
    await act(async () => fireEvent.click(drop));
    expect(seen.acts).toEqual([{ kind: "dropWaiting", waiting: "call-1" }]);
  });
});
