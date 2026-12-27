import "../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";

import {
  RegionId,
  TendyId,
  type Press,
} from "../../../../../packages/protocol/src/index";
import { presser, type ListView } from "../../../../../packages/view/src/index";
import {
  answered,
  fakeClient,
  type Script,
} from "../../../../../packages/client/src/fake";
import { drawnWith } from "../../../test-support/boards";
import { PressesIn } from "../presses";
import { recordedPresses } from "../../../test-support/descriptions/seen-live";
import { RENDERS } from "./regions";
import { fixture, FIXTURE_NOW } from "../../../../../packages/view/src/fake";
import { GARDEN_IN_VIEW, LiveData } from "../live";
import { windowOf, WindowGiven } from "../window";
import { windowFactsOn } from "../../../test-support/descriptions/ports";

afterEach(cleanup);

const OTTER = TendyId.spelled("t-dusk-otter");

const IN_ROWS = { group: "Rows", tags: [], progress: null };

const opening = (pr: number): Press => ({
  label: `Open #${pr}`,
  tool: "pulls.open",
  input: { pr },
  open: [],
  glyph: "play",
});

const listOf = (
  rows: readonly { readonly id: string; readonly press: Press | null }[],
): ListView => {
  const numbered = presser("open");
  return {
    from: "made up for the example",
    groups: [{ name: "Rows", waits: false }],
    items: rows.map((row) => ({
      id: row.id,
      reference: row.id,
      title: `Pull request ${row.id}`,
      end: "",
      word: null,
      tone: "plain",
      press: row.press === null ? null : numbered(row.press),
      also: null,
      address: null,
      opens: null,
      asks: null,
      ...IN_ROWS,
    })),
    on: {
      board: { kind: "tendy", tendy: OTTER },
      region: RegionId.spelled("waiting"),
    },
    unpressed: null,
    here: true,
    read: {
      source: { name: "pulls.waiting", params: {} },
      at: "2026-11-11T11:30:00.000Z",
      failed: null,
      quiet: null,
    },
  };
};

const listing = (script: Script) => {
  const call = fakeClient({
    live: [],
    reachable: true,
    script,
    stream: [],
  }).call;
  const List = RENDERS["bound-list"];
  const window = windowOf(windowFactsOn(call, []));
  const recorded = recordedPresses(call);
  const draw = (
    view: ListView,
    presses = recorded.presses,
    words = window.words,
  ) => (
    <WindowGiven window={{ ...window, words }}>
      <LiveData
        live={{
          data: fixture(),
          now: FIXTURE_NOW,
          here: OTTER,
          inView: GARDEN_IN_VIEW,
          act: () => {},
        }}
      >
        <PressesIn presses={presses}>
          <List title="Waiting on a review" view={view} />
        </PressesIn>
      </LiveData>
    </WindowGiven>
  );
  return { draw, recorded, words: window.words };
};

const listed = (view: ListView, script: Script) =>
  drawnWith(listing(script).draw(view)).view.container;

const buttonNamed = (shownOn: HTMLElement, label: string): HTMLButtonElement =>
  [...shownOn.querySelectorAll("button")].find(
    (one) => one.textContent === label,
  )!;

describe("a list a toolkit's source reads", () => {
  test("a new reading redraws the changed row and leaves the other row's links alone", () => {
    const { draw, recorded, words } = listing({});
    let reads = 0;
    const links = {
      ...words,
      get open() {
        reads += 1;
        return words.open;
      },
    };
    const reading = (end: string) => {
      const list = listOf([
        { id: "#7", press: opening(7) },
        { id: "#8", press: opening(8) },
      ]);
      return draw(
        {
          ...list,
          items: [
            { ...list.items[0]!, end },
            { ...list.items[1]!, address: "https://shed.example/8" },
          ],
        },
        recorded.presses,
        links,
      );
    };
    const { view } = drawnWith(reading("Waiting"));
    expect(reads).toBeGreaterThan(0);
    reads = 0;
    view.rerender(reading("Ready"));
    expect(view.container.textContent).toContain("Ready");
    expect(reads).toBe(0);
  });

  test("the same row follows changes to its press, board, region and sender", async () => {
    const sent: unknown[] = [];
    const { draw, recorded } = listing({
      "boards.press": (input) => {
        sent.push(input);
        return answered({ kind: "done", done: {} });
      },
    });
    const first = listOf([{ id: "next", press: opening(7) }]);
    const { view } = drawnWith(draw(first));
    const next = listOf([{ id: "next", press: opening(8) }]);
    const row = { ...next.items[0]!, opens: OTTER };
    const changed = { ...next, items: [row] };
    view.rerender(draw(changed));
    expect(view.container.querySelector("[data-runs]")?.textContent).toBe(
      'Runs pulls.open with {"pr":8}',
    );
    const on = {
      board: { kind: "home" as const },
      region: RegionId.spelled("ready"),
    };
    const moved = { ...changed, on };
    view.rerender(draw(moved));
    fireEvent.click(buttonNamed(view.container, "Open #8"));
    await waitFor(() =>
      expect(sent).toEqual([
        {
          ...on,
          at: 0,
          label: "Open #8",
          tool: "pulls.open",
          input: { pr: 8 },
        },
      ]),
    );
    const other = listing({}).recorded;
    view.rerender(draw(moved, other.presses));
    fireEvent.click(buttonNamed(view.container, row.title));
    expect(other.seen).toEqual([
      { kind: "open", subject: { kind: "tendy", tendy: OTTER } },
    ]);
    expect(recorded.seen).toHaveLength(1);
  });

  test("an open field keeps its draft across readings and sends through the current press handler", async () => {
    const { draw, recorded } = listing({
      "boards.fields": () =>
        answered([
          { name: "note", required: true, says: null, takes: { kind: "text" } },
        ]),
    });
    const reading = () =>
      listOf([{ id: "#7", press: { ...opening(7), open: ["note"] } }]);
    const { view } = drawnWith(draw(reading()));
    const note = await view.findByLabelText("note");
    fireEvent.change(note, { target: { value: "after review" } });
    const sent: unknown[] = [];
    const other = listing({
      "boards.press": (input) => {
        sent.push(input);
        return answered({ kind: "done", done: {} });
      },
    });
    view.rerender(
      draw(reading(), {
        ...recorded.presses,
        ask: other.recorded.presses.ask,
      }),
    );
    expect(view.getByLabelText("note")).toBe(note);
    fireEvent.click(buttonNamed(view.container, "Open #7"));
    await waitFor(() =>
      expect(sent).toMatchObject([{ input: { pr: 7, note: "after review" } }]),
    );
  });

  test("a row's web link is a press with a glyph on its title, never the address as text; an address that is no web link stays a fact", () => {
    const base = listOf([
      { id: "#7", press: null },
      { id: "#8", press: null },
    ]);
    const shownOn = listed(
      {
        ...base,
        items: [
          { ...base.items[0]!, address: "https://shed.example/SHD-7" },
          { ...base.items[1]!, address: "127.0.0.1:54322" },
        ],
      },
      {},
    );
    const linked = shownOn.querySelector<HTMLElement>("[data-list-row='#7']")!;
    const press =
      [...linked.querySelectorAll("button")].find(
        (one) => one.textContent === "Pull request #7",
      ) ?? null;
    expect([
      (linked.textContent ?? "").includes("https://"),
      press?.querySelector("svg") !== null && press !== null,
      shownOn
        .querySelector<HTMLElement>("[data-list-row='#8']")!
        .textContent?.includes("127.0.0.1:54322"),
    ]).toEqual([false, true, true]);
  });

  test("a row draws its reference before its title and never its key; with no reference its title comes first with nothing before it, a web link's press too", () => {
    const base = listOf([
      { id: "call:lamp.light:the shelf", press: null },
      { id: "words:the lamp hums", press: null },
      { id: "words:the lamp flickers", press: null },
    ]);
    const [given, none, linked] = base.items;
    const shownOn = listed(
      {
        ...base,
        items: [
          { ...given!, title: "The lamp will not light", reference: "#12" },
          { ...none!, title: "The lamp hums", reference: null },
          {
            ...linked!,
            title: "The lamp flickers",
            reference: null,
            address: "https://shed.example/SHD-7",
          },
        ],
      },
      {},
    );
    const rows = [...shownOn.querySelectorAll<HTMLElement>("[data-list-row]")];
    expect(
      rows.map((row) => [
        row.textContent?.includes(row.getAttribute("data-list-row") ?? "") ??
          true,
        row.firstElementChild?.textContent ?? null,
        row.querySelector("span.font-mono") === null,
      ]),
    ).toEqual([
      [false, "#12", false],
      [false, "The lamp hums", true],
      [false, "The lamp flickers", true],
    ]);
    expect(rows[2]!.firstElementChild?.tagName).toBe("BUTTON");
  });

  test("with no rows draws its heading and one line that nothing is listed yet", () => {
    const shownOn = listed(listOf([]), {});
    expect([
      shownOn.textContent?.includes("Waiting on a review"),
      shownOn.textContent?.includes("Nothing is listed here yet."),
      shownOn.querySelectorAll("[data-list-row]").length,
    ]).toEqual([true, true, 0]);
  });

  test("a list its source says is not here draws nothing at all", () => {
    expect(listed({ ...listOf([]), here: false }, {}).textContent).toBe("");
  });

  test("names its source by the toolkit's name, and not at all when that name is the list's title", () => {
    const named =
      listed(
        { ...listOf([{ id: "#9", press: null }]), from: "Pull requests" },
        {},
      ).textContent ?? "";
    cleanup();
    const titled =
      listed(
        { ...listOf([{ id: "#9", press: null }]), from: "Waiting on a review" },
        {},
      ).textContent ?? "";
    expect([
      named.includes("from Pull requests"),
      titled.split("Waiting on a review").length - 1,
    ]).toEqual([true, 1]);
  });
});

describe("a press on a row of a list a toolkit's source reads", () => {
  test("shows the source's label and under it, in Tend's words, the tool and the input it runs; a row with no press shows none", () => {
    const shownOn = listed(
      listOf([
        { id: "#12", press: opening(12) },
        { id: "#9", press: null },
        { id: "#14", press: opening(14) },
      ]),
      {},
    );
    const rows = [...shownOn.querySelectorAll("[data-list-row]")];
    expect(
      rows.map((row) => [
        row.getAttribute("data-list-row"),
        row.querySelector("[data-press] bdi")?.textContent ?? null,
        row.querySelector("[data-runs]")?.textContent ?? null,
      ]),
    ).toEqual([
      ["#12", "Open #12", 'Runs pulls.open with {"pr":12}'],
      ["#9", null, null],
      ["#14", "Open #14", 'Runs pulls.open with {"pr":14}'],
    ]);
  });

  test("sends boards.press with the board, the list's region, the row's place among the list's presses, its label, its tool and its input", async () => {
    const sent: unknown[] = [];
    const script: Script = {
      "boards.press": (input) => {
        sent.push(input);
        return answered({ kind: "done", done: { opened: 14 } });
      },
    };
    const shownOn = listed(
      listOf([
        { id: "#12", press: opening(12) },
        { id: "#9", press: null },
        { id: "#14", press: opening(14) },
      ]),
      script,
    );
    fireEvent.click(buttonNamed(shownOn, "Open #14"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent).toEqual([
      {
        board: { kind: "tendy", tendy: OTTER },
        region: "waiting",
        at: 1,
        label: "Open #14",
        tool: "pulls.open",
        input: { pr: 14 },
      },
    ]);
  });

  test("a refused press shows the refusal's words under it, in its row", async () => {
    const shownOn = listed(listOf([{ id: "#12", press: opening(12) }]), {
      "boards.press": () =>
        answered({
          kind: "refused",
          refusal: {
            kind: { kind: "invalid" },
            why: "it was drawn again since, so press it again from the board",
          },
        }),
    });
    fireEvent.click(buttonNamed(shownOn, "Open #12"));
    await waitFor(() =>
      expect(
        shownOn.querySelector("[data-list-row='#12'] [data-press-refused]")
          ?.textContent,
      ).toBe("it was drawn again since, so press it again from the board"),
    );
  });

  test("a list whose rows hold no press now says why above its rows, in Tend's words", () => {
    const shownOn = listed(
      {
        ...listOf([{ id: "#12", press: null }]),
        unpressed: "These rows can be pressed once you lock the layout.",
      },
      {},
    );
    expect([
      shownOn.querySelector("[data-unpressed]")?.textContent ?? null,
      shownOn.querySelectorAll("[data-list-row] button").length,
    ]).toEqual(["These rows can be pressed once you lock the layout.", 0]);
  });

  test("a row's press keeps a finger's height on a touch screen and wraps whole", () => {
    const button = listed(
      listOf([{ id: "#12", press: opening(12) }]),
      {},
    ).querySelector("[data-list-row] button")!;
    expect([
      button.className.includes("touch:min-h-11"),
      button.className.includes("whitespace-normal"),
    ]).toEqual([true, true]);
  });

  test("a row's second press is drawn next to its first, and sends its own place among the list's presses", async () => {
    const sent: unknown[] = [];
    const script: Script = {
      "boards.press": (input) => {
        sent.push(input);
        return answered({ kind: "done", done: { kept: true } });
      },
    };
    const numbered = presser("open");
    const keeping: Press = {
      label: "Keep #12",
      tool: "pulls.keep",
      input: { pr: 12 },
      open: [],
      glyph: "on",
    };
    const view: ListView = {
      ...listOf([]),
      items: [
        {
          id: "#12",
          reference: "#12",
          title: "Pull request #12",
          end: "",
          word: null,
          tone: "plain",
          press: numbered(opening(12)),
          also: numbered(keeping),
          address: null,
          opens: null,
          asks: null,
          ...IN_ROWS,
        },
      ],
    };
    const shownOn = listed(view, script);
    const labels = [
      ...shownOn.querySelectorAll("[data-list-row='#12'] [data-press] bdi"),
    ].map((one) => one.textContent);
    fireEvent.click(buttonNamed(shownOn, "Keep #12"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect([labels, sent]).toEqual([
      ["Open #12", "Keep #12"],
      [
        {
          board: { kind: "tendy", tendy: OTTER },
          region: "waiting",
          at: 1,
          label: "Keep #12",
          tool: "pulls.keep",
          input: { pr: 12 },
        },
      ],
    ]);
  });

  test("a row's second press follows its first on the same line, and on a row whose first press asks first neither spells out what it runs", () => {
    const numbered = presser("open");
    const keeping: Press = {
      label: "Keep #12",
      tool: "pulls.keep",
      input: { pr: 12 },
      open: [],
      glyph: "on",
    };
    const asks = { question: "Close #12?", says: "It is closed on GitHub." };
    const view: ListView = {
      ...listOf([]),
      items: [
        {
          id: "#12",
          reference: "#12",
          title: "Pull request #12",
          end: "",
          word: null,
          tone: "plain",
          press: numbered(opening(12)),
          also: numbered(keeping),
          address: null,
          opens: null,
          asks,
          ...IN_ROWS,
        },
      ],
    };
    const row = listed(view, {}).querySelector("[data-list-row='#12']")!;
    const [first, second] = [...row.querySelectorAll("[data-press]")];
    expect([
      first?.parentElement === second?.parentElement,
      first?.parentElement?.className.split(" ").includes("gap-2"),
      row.querySelectorAll("[data-runs]").length,
    ]).toEqual([true, true, 0]);
  });

  test("a row's second press never spells out what it runs, even beside a first press that does", () => {
    const numbered = presser("open");
    const keeping: Press = {
      label: "Keep #12",
      tool: "pulls.keep",
      input: { pr: 12 },
      open: [],
      glyph: "on",
    };
    const view: ListView = {
      ...listOf([]),
      items: [
        {
          id: "#12",
          reference: "#12",
          title: "Pull request #12",
          end: "",
          word: null,
          tone: "plain",
          press: numbered(opening(12)),
          also: numbered(keeping),
          address: null,
          opens: null,
          asks: null,
          ...IN_ROWS,
        },
      ],
    };
    const runs = [
      ...listed(view, {}).querySelectorAll("[data-list-row='#12'] [data-runs]"),
    ].map((one) => one.textContent);
    expect(runs).toEqual(['Runs pulls.open with {"pr":12}']);
  });

  test("a row with only a second press draws it", () => {
    const keeping: Press = {
      label: "Keep #12",
      tool: "pulls.keep",
      input: { pr: 12 },
      open: [],
      glyph: "on",
    };
    const view: ListView = {
      ...listOf([]),
      items: [
        {
          id: "#12",
          reference: "#12",
          title: "Pull request #12",
          end: "",
          word: null,
          tone: "plain",
          press: null,
          also: presser("open")(keeping),
          address: null,
          opens: null,
          asks: null,
          ...IN_ROWS,
        },
      ],
    };
    const labels = [
      ...listed(view, {}).querySelectorAll(
        "[data-list-row='#12'] [data-press] bdi",
      ),
    ].map((one) => one.textContent);
    expect(labels).toEqual(["Keep #12"]);
  });

  test("Keep draws a pin, not a tick, and Stop keeping a crossed pin", () => {
    const numbered = presser("open");
    const keeping: Press = {
      label: "Keep #12",
      tool: "pulls.keep",
      input: { pr: 12 },
      open: [],
      glyph: "on",
    };
    const unkeeping: Press = {
      label: "Stop keeping #13",
      tool: "pulls.keep",
      input: { pr: 13 },
      open: [],
      glyph: "off",
    };
    const item = (id: string, also: Press) => ({
      id,
      reference: id,
      title: id,
      end: "",
      word: null,
      tone: "plain" as const,
      press: null,
      also: numbered(also),
      address: null,
      opens: null,
      asks: null,
      ...IN_ROWS,
    });
    const shownOn = listed(
      { ...listOf([]), items: [item("#12", keeping), item("#13", unkeeping)] },
      {},
    );
    const drawn = (id: string) =>
      shownOn
        .querySelector(`[data-list-row='${id}'] [data-press] svg`)
        ?.getAttribute("class") ?? "";
    expect([
      drawn("#12").includes("lucide-pin "),
      drawn("#12").includes("check"),
      drawn("#13").includes("lucide-pin-off"),
    ]).toEqual([true, false, true]);
  });
});

describe("how old a board's list is", () => {
  const read = (
    at: string | null,
    failed: {
      readonly why: string;
      readonly since: string;
      readonly pressesWait: boolean;
    } | null,
    quiet: { readonly machine: string; readonly since: string | null } | null,
  ) => ({
    ...listOf([{ id: "#9", press: null }]),
    read: { source: { name: "pulls.waiting", params: {} }, at, failed, quiet },
  });
  const ageIn = (shownOn: HTMLElement): string | null =>
    shownOn.querySelector("[data-rows-age]")?.textContent ?? null;

  test("a list whose machine is heard says nothing of its age; one whose machine has gone quiet says which and since when; a failed one keeps its rows and says why and since when, in the person's clock", () => {
    const fresh = ageIn(
      listed(read("2026-11-11T11:02:00.000Z", null, null), {}),
    );
    cleanup();
    const quiet = ageIn(
      listed(
        read("2026-11-11T11:02:00.000Z", null, {
          machine: "devbox",
          since: "2026-11-11T11:16:00.000Z",
        }),
        {},
      ),
    );
    cleanup();
    const failedOn = listed(
      read(
        "2026-11-11T11:02:00.000Z",
        {
          why: "the Shed's key was turned away",
          since: "2026-11-11T11:20:00.000Z",
          pressesWait: false,
        },
        null,
      ),
      {},
    );
    expect([
      fresh,
      quiet,
      ageIn(failedOn),
      failedOn.querySelectorAll("[data-list-row]").length,
    ]).toEqual([
      null,
      "devbox has not answered since 11:16 AM.",
      "Read 11:02 AM. Could not read since 11:20 AM: the Shed's key was turned away",
      1,
    ]);
  });

  test("a failed list whose kept rows would carry presses ends its one line saying they wait, and says nothing of presses when its rows carry none", () => {
    const waiting = ageIn(
      listed(
        read(
          "2026-11-11T11:02:00.000Z",
          {
            why: "the Shed's key was turned away",
            since: "2026-11-11T11:20:00.000Z",
            pressesWait: true,
          },
          null,
        ),
        {},
      ),
    );
    expect([
      waiting,
      document.querySelectorAll("[data-rows-age]").length,
    ]).toEqual([
      "Read 11:02 AM. Could not read since 11:20 AM: the Shed's key was turned away. Its presses wait until it reads again.",
      1,
    ]);
  });

  test("Again on its head under a rest says until when and reads nothing", async () => {
    const shownOn = listed(
      {
        ...read("2026-11-11T11:30:00.000Z", null, null),
        from: "Pulls · Team Shed",
      },
      {
        "boards.again": () =>
          answered({ kind: "resting", until: "2026-11-11T11:40:00.000Z" }),
      },
    );
    fireEvent.click(buttonNamed(shownOn, "Again"));
    await waitFor(() =>
      expect(shownOn.querySelector("[data-again-said]")?.textContent).toBe(
        "Pulls asked to rest until 11:40 AM; it reads again by itself then.",
      ),
    );
  });
});
