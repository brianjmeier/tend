import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import { refusal, type Call } from "../../../../packages/client/src/index";
import {
  TendyId,
  type Download,
} from "../../../../packages/protocol/src/index";
import {
  manualClock,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { Notice } from "../kit/refusal";
import {
  DOWNLOADS_BUSY_POLL_MS,
  DownloadsDialog,
  DownloadsShelf,
  GivenFileCard,
  sizeWords,
  useDownloadsFeed,
  type DownloadsView,
  type Reveal,
  type Revealed,
} from "./downloads";

afterEach(cleanup);

const HERON = TendyId.spelled("t-quiet-heron");
const WREN = TendyId.spelled("t-brisk-wren");
const START = Date.UTC(2026, 10, 19, 10);

const common = {
  machine: "devbox",
  tendy: HERON,
  named: "Rowan",
  label: "The numbers",
  bytes: 2048,
};

const downloading = (
  id: string,
  give: string,
  doneBytes: number,
): Download => ({
  ...common,
  kind: "downloading",
  id,
  give,
  name: `${id}.csv`,
  at: "2026-11-19T10:00:00.000Z",
  doneBytes,
});
const done = (id: string, give: string): Download => ({
  ...common,
  kind: "done",
  id,
  give,
  name: `${id}.csv`,
  at: "2026-11-19T10:00:01.000Z",
  path: `/Users/person/Downloads/Tend/Rowan/${id}.csv`,
});
const failed = (id: string, give: string, cause: string): Download => ({
  ...common,
  kind: "failed",
  id,
  give,
  name: `${id}.csv`,
  at: "2026-11-19T10:00:02.000Z",
  cause,
});

type Pending = {
  readonly name: string;
  readonly input: unknown;
  readonly settle: (answer: unknown) => void;
};

const daemon = () => {
  const asked: Pending[] = [];
  const call = ((name: string, input: unknown) =>
    new Promise((resolve) =>
      asked.push({ name, input, settle: resolve }),
    )) as unknown as Call;
  const answerNext = async (answer: unknown): Promise<void> => {
    const next = asked.shift();
    if (next === undefined) throw new Error("nothing was asked");
    await act(async () => next.settle(answer));
  };
  return { asked, call, answerNext };
};

type Fed = { view: DownloadsView | null };

function Feed({
  call,
  clock,
  changed,
  reveal,
  told,
  fed,
}: {
  readonly call: Call;
  readonly clock: ManualClock;
  readonly changed: number;
  readonly reveal: Reveal;
  readonly told: (notice: Notice) => void;
  readonly fed: Fed;
}) {
  fed.view = useDownloadsFeed({
    call,
    timers: clock,
    changed,
    reveal,
    told,
    reads: true,
  });
  return null;
}

const fed = (reveal: Reveal) => {
  const pipe = daemon();
  const clock = manualClock(START);
  const told: Notice[] = [];
  const held: Fed = { view: null };
  const drawn = render(
    <Feed
      call={pipe.call}
      clock={clock}
      changed={0}
      reveal={reveal}
      told={(notice) => told.push(notice)}
      fed={held}
    />,
  );
  const changed = (n: number) =>
    drawn.rerender(
      <Feed
        call={pipe.call}
        clock={clock}
        changed={n}
        reveal={reveal}
        told={(notice) => told.push(notice)}
        fed={held}
      />,
    );
  return { ...pipe, clock, told, held, changed };
};

const shown: Reveal = async () => ({ kind: "shown" });

describe("the downloads feed", () => {
  test("reads once at the start, again when the data changes, and every 500 ms only while a record downloads", async () => {
    const { asked, answerNext, clock, changed, held } = fed(shown);
    expect(asked.map((one) => one.name)).toEqual(["downloads.list"]);
    await answerNext([downloading("a", "g-a", 0)]);
    expect(clock.pending()).toEqual([DOWNLOADS_BUSY_POLL_MS]);
    act(() => clock.advance(DOWNLOADS_BUSY_POLL_MS));
    await answerNext([done("a", "g-a")]);
    expect(clock.pending()).toEqual([]);
    expect(held.view?.records.map((one) => one.kind)).toEqual(["done"]);
    changed(1);
    expect(asked.map((one) => one.name)).toEqual(["downloads.list"]);
  });

  test("reads never overlap: changes during a read queue one more read, not one each", async () => {
    const { asked, answerNext, changed } = fed(shown);
    changed(1);
    changed(2);
    expect(asked.length).toBe(1);
    await answerNext([]);
    expect(asked.length).toBe(1);
    await answerNext([]);
    expect(asked.length).toBe(0);
  });

  test("a failed read keeps the last list and arms no poll", async () => {
    const { answerNext, changed, held, clock } = fed(shown);
    await answerNext([done("a", "g-a")]);
    changed(1);
    await answerNext(refusal("unreachable", "the daemon is down"));
    expect([held.view?.records.map((one) => one.id), clock.pending()]).toEqual([
      ["a"],
      [],
    ]);
  });

  test("a refused Retry tells the person in words and reads the list again", async () => {
    const { asked, answerNext, held, told } = fed(shown);
    await answerNext([failed("a", "g-a", "The link to devbox closed.")]);
    act(() => held.view!.retry(held.view!.records[0]!));
    expect(asked.map((one) => [one.name, one.input])).toEqual([
      ["downloads.retry", { id: "a" }],
    ]);
    await answerNext(refusal("invalid", "a.csv is still downloading."));
    expect([told, asked.map((one) => one.name)]).toEqual([
      [{ words: "a.csv is still downloading.", tone: "error" }],
      ["downloads.list"],
    ]);
  });

  test("Open reveals the landed path, and a reveal that tells where the file is passes its notice on", async () => {
    const opened: string[] = [];
    const reveal: Reveal = async (path): Promise<Revealed> => {
      opened.push(path);
      return {
        kind: "told",
        notice: { words: `The file is at ${path}.`, tone: "info" },
      };
    };
    const { answerNext, held, told } = fed(reveal);
    await answerNext([done("a", "g-a")]);
    await act(async () => held.view!.open(held.view!.records[0]!));
    expect([opened, told]).toEqual([
      ["/Users/person/Downloads/Tend/Rowan/a.csv"],
      [
        {
          words: "The file is at /Users/person/Downloads/Tend/Rowan/a.csv.",
          tone: "info",
        },
      ],
    ]);
  });
});

const pressed: string[] = [];

const viewOf = (records: readonly Download[]): DownloadsView => ({
  records,
  open: (record) => pressed.push(`open ${record.id}`),
  again: (record) => pressed.push(`again ${record.id}`),
  retry: (record) => pressed.push(`retry ${record.id}`),
});

const card = (records: readonly Download[] | null, give: string) =>
  render(
    <DownloadsShelf.Provider value={records === null ? null : viewOf(records)}>
      <GivenFileCard receipt={{ id: give, name: "sheet.csv", bytes: 2048 }} />
    </DownloadsShelf.Provider>,
  );

const glyphed = (root: HTMLElement): boolean =>
  within(root)
    .queryAllByRole("button")
    .every((press) => press.querySelector("svg") !== null);

describe("the card a give draws in the conversation", () => {
  afterEach(() => {
    pressed.splice(0);
  });

  test("while it downloads: how far, and its progress named for the file", () => {
    const { container, getByRole } = card(
      [downloading("a", "g-a", 1024)],
      "g-a",
    );
    const bar = getByRole("progressbar", { name: "Downloading a.csv" });
    expect([
      container.textContent,
      getByRole("status").textContent,
      bar.getAttribute("aria-valuenow"),
      bar.getAttribute("aria-valuetext"),
    ]).toEqual([
      "a.csvThe numbers1 KB of 2 KBDownloading a.csv",
      "Downloading a.csv",
      "50",
      "1 KB of 2 KB",
    ]);
    expect(within(container).queryAllByRole("button")).toEqual([]);
  });

  test("an empty file counts as whole", () => {
    const { getByRole } = card(
      [{ ...downloading("a", "g-a", 0), bytes: 0 }],
      "g-a",
    );
    expect(getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
  });

  test("done: its size and folder, with Open and Download again", () => {
    const { container, getByRole } = card([done("a", "g-a")], "g-a");
    fireEvent.click(getByRole("button", { name: "Open" }));
    fireEvent.click(getByRole("button", { name: "Download again" }));
    expect([
      container.textContent?.includes("2 KB · in Downloads/Tend/Rowan"),
      pressed,
      glyphed(container),
    ]).toEqual([true, ["open a", "again a"], true]);
  });

  test("failed: the cause, with Retry", () => {
    const { container, getByRole } = card(
      [failed("a", "g-a", "The link to devbox closed.")],
      "g-a",
    );
    fireEvent.click(getByRole("button", { name: "Retry" }));
    expect([
      container.textContent?.includes("Failed: The link to devbox closed."),
      pressed,
      glyphed(container),
    ]).toEqual([true, ["retry a"], true]);
  });

  test("the newest record of the give is the one shown", () => {
    const { container } = card(
      [failed("a", "g-a", "cut"), done("b", "g-a")],
      "g-a",
    );
    expect(
      container.querySelector("[data-download]")?.getAttribute("data-download"),
    ).toBe("done");
  });

  test("no record yet, or no shelf here: a still card with the receipt's name and size, and no press", () => {
    const none = card([done("b", "g-other")], "g-a");
    expect([
      none.container.textContent,
      within(none.container).queryAllByRole("button").length,
    ]).toEqual(["sheet.csv2 KB", 0]);
    cleanup();
    const noShelf = card(null, "g-a");
    expect(
      noShelf.container
        .querySelector("[data-download]")
        ?.getAttribute("data-download"),
    ).toBe("unknown");
  });
});

describe("the Downloads dialog", () => {
  const dialogOf = (records: readonly Download[]) => {
    const closed: string[] = [];
    const view = render(
      <DownloadsDialog
        tendy={HERON}
        name="Rowan"
        view={viewOf(records)}
        onClose={() => closed.push("close")}
      />,
    );
    return {
      view,
      closed,
      dialog: () => view.getByRole("dialog", { name: "Downloads from Rowan" }),
    };
  };

  test("lists that Tendy's files oldest first, in their own states, and every press carries a glyph", () => {
    const { dialog } = dialogOf([
      downloading("a", "g-a", 0),
      { ...done("w", "g-w"), tendy: WREN },
      done("b", "g-b"),
      failed("c", "g-c", "cut"),
    ]);
    const cards = [...dialog().querySelectorAll("[data-download]")].map((one) =>
      one.getAttribute("data-download"),
    );
    expect([cards, glyphed(dialog())]).toEqual([
      ["downloading", "done", "failed"],
      true,
    ]);
  });

  test("says so when the Tendy has given nothing", () => {
    const { dialog } = dialogOf([]);
    expect(dialog().textContent).toContain("Rowan has given you no files.");
  });

  test("Esc, the scrim and Close each close it; a press inside does not", () => {
    const { dialog, closed } = dialogOf([done("b", "g-b")]);
    fireEvent.click(dialog());
    fireEvent.keyDown(dialog(), { key: "Escape" });
    fireEvent.click(dialog().parentElement!);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
    expect(closed).toEqual(["close", "close", "close"]);
  });
});

describe("sizes in words", () => {
  test("bytes, KB, MB and GB, with a decimal only when it says something", () => {
    expect(
      [0, 1023, 1024, 1536 * 1024, 3 * 1024 * 1024 * 1024].map(sizeWords),
    ).toEqual(["0 bytes", "1023 bytes", "1 KB", "1.5 MB", "3 GB"]);
  });
});
