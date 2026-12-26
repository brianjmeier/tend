import "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import type { Client } from "../../../../../../packages/client/src/index";
import {
  answered,
  failed,
  fakeClient,
  type Frame,
  type Script,
} from "../../../../../../packages/client/src/fake";
import {
  TendyId,
  type ArchivedLine,
} from "../../../../../../packages/protocol/src/index";
import { NOT_KEPT } from "../../../../../../packages/view/src/archive";
import {
  archivedFixture,
  FIXTURE_NOW,
  fixture,
  linkDownFixture,
} from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { homeOf } from "../../../../../../packages/view/src/index";
import { seqIds } from "../../../../../../packages/world/src/fake";
import { frame, openMenu } from "../../../../test-support/dom";
import { drawnShipped } from "../../../../test-support/descriptions/seen-live";
import {
  boxHeightPx,
  DESKTOP_LIGHT,
  PHONE_LIGHT,
} from "../../../../test-support/drawn-style";
import { portsFor } from "../../../../test-support/descriptions/ports";
import { answersOn } from "../../../answers";
import { ARCHIVE } from "../../../shipped/archive";
import { pressesOf } from "../../acts";
import { Surface } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";
import { clearedOf } from "./use-archive";
import { ArchiveSearchKept, keptSearch } from "../../../shell/archive-search";

afterEach(cleanup);

const CLOVER = TendyId.spelled("t-clover");
const BRACKEN = TendyId.spelled("t-bracken");

function Harness({
  client,
  data,
  opened,
}: {
  readonly client: Client;
  readonly data: Data;
  readonly opened: TendyId[];
}) {
  const presses = pressesOf(
    (act) => {
      if (act.kind === "readEnded") opened.push(act.tendy);
    },
    answersOn(client.call),
    seqIds(),
  );
  return (
    <Surface
      text={ARCHIVE}
      ports={{
        ...portsFor(
          {
            data,
            now: FIXTURE_NOW,
            here: homeOf(data)!.id,
            inView: GARDEN_IN_VIEW,
          },
          presses,
          () => {},
        ),
        writer: "tend",
      }}
    />
  );
}

const done = (field: string): Frame =>
  answered({ kind: "done", done: { [field]: true } });

const refused = (why: string): Frame =>
  answered({ kind: "refused", refusal: { kind: { kind: "gone" }, why } });

const page = async (lines: readonly ArchivedLine[], script: Script) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: { "tendies.archived": () => answered(lines), ...script },
  });
  const opened: TendyId[] = [];
  const view = render(
    <Harness client={client} data={fixture()} opened={opened} />,
  );
  await waitFor(() => expect(client.calls.length).toBeGreaterThan(0));
  await act(async () => {});
  const calls = (name: string) =>
    client.calls.filter((call) => call.name === name).map((call) => call.input);
  return { view, client, opened, calls };
};

const order = (): (string | null)[] =>
  [...document.querySelectorAll("[data-archive-row]")].map((row) =>
    row.getAttribute("data-archive-row"),
  );

const row = (tendy: TendyId): HTMLElement =>
  document.querySelector(`[data-archive-row="${tendy}"]`) as HTMLElement;

const search = (query: string) =>
  fireEvent.change(
    within(document.body).getByRole("searchbox", {
      name: "Search the archive",
    }),
    { target: { value: query } },
  );

describe("the archive page", () => {
  test("the row's own actions retain Enter and composing in the search opens nothing", async () => {
    const { view, opened } = await page(archivedFixture(), {});
    const buttons = within(row(CLOVER)).getAllByRole("button");
    expect(
      buttons.map((button) => fireEvent.keyDown(button, { key: "Enter" })),
    ).toEqual([true, true, true]);
    const box = view.getByRole("searchbox");
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 });
    expect(opened).toEqual([]);
  });

  test("the search narrows the rows: a word of the name, of why it ended, or the exact name alone", async () => {
    const tawny = (
      id: string,
      name: string,
      why: string | null,
    ): ArchivedLine => ({
      ...archivedFixture()[0]!,
      id: TendyId.spelled(id),
      name,
      why,
    });
    await page(
      [
        tawny("t-a", "tawny-puma", null),
        tawny("t-b", "tawny-pumas", "Waiting on the roles matrix"),
        ...archivedFixture(),
      ],
      {},
    );
    search("tawny-puma");
    expect(order()).toEqual(["t-a"]);
    search("matrix");
    expect(order()).toEqual(["t-b"]);
    search("rounding");
    expect(order()).toEqual(["t-clover"]);
    search("zebra");
    expect(order()).toEqual([]);
  });

  test("a search says how many it found out of everything archived", async () => {
    const { view } = await page(archivedFixture(), {});
    expect(view.getByText("4 archived")).toBeDefined();
    search("rounding");
    expect(view.getByText("1 of 4 archived")).toBeDefined();
  });

  test("a search that finds nothing says so, and Clear search brings every row back with the search box in focus", async () => {
    const { view } = await page(archivedFixture(), {});
    search("zebra");
    expect([
      view.getByRole("status").textContent,
      view.getByText("0 of 4 archived") !== null,
    ]).toEqual(["No archived Tendy matches “zebra”.", true]);
    expect(view.queryByText("Nothing archived")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Clear search" }));
    const box = view.getByRole("searchbox", {
      name: "Search the archive",
    }) as HTMLInputElement;
    expect([
      box.value,
      document.activeElement === box,
      order().length,
      view.queryByRole("button", { name: "Clear search" }),
    ]).toEqual(["", true, 4, null]);
  });

  test("a search over an archive that holds nothing still says Nothing archived", async () => {
    const { view } = await page([], {});
    search("zebra");
    expect([
      view.getByRole("status").textContent,
      view.queryByRole("button", { name: "Clear search" }),
    ]).toEqual(["Nothing archived", null]);
  });

  test("the search and the chosen row are kept when the page is drawn again, as when coming back from reading a Tendy", async () => {
    const kept = keptSearch();
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: { "tendies.archived": () => answered(archivedFixture()) },
    });
    const drawn = () => (
      <ArchiveSearchKept.Provider value={kept}>
        <Harness client={client} data={fixture()} opened={[]} />
      </ArchiveSearchKept.Provider>
    );
    const first = render(drawn());
    await waitFor(() => expect(order().length).toBe(4));
    search("l");
    fireEvent.keyDown(first.getByRole("listbox", { name: "Archived" }), {
      key: "ArrowDown",
    });
    const chosen = document
      .querySelector('[aria-selected="true"]')!
      .getAttribute("data-archive-row");
    const shown = order();
    first.unmount();
    const again = render(drawn());
    await waitFor(() => expect(order()).toEqual(shown));
    expect([
      (
        again.getByRole("searchbox", {
          name: "Search the archive",
        }) as HTMLInputElement
      ).value,
      document
        .querySelector('[aria-selected="true"]')!
        .getAttribute("data-archive-row"),
    ]).toEqual(["l", chosen]);
  });

  test("with nothing archived it says so", async () => {
    const { view } = await page([], {});
    expect(view.getByRole("status").textContent).toBe("Nothing archived");
    expect(view.getByText("0 archived")).toBeDefined();
  });

  test("a read that fails shows the trouble, and Retry reads again", async () => {
    let reads = 0;
    const { view } = await page([], {
      "tendies.archived": () => {
        reads += 1;
        return reads === 1
          ? failed(503, "unreachable", "the daemon did not answer")
          : answered(archivedFixture());
      },
    });
    expect(view.getByRole("alert").textContent).toContain(
      "the daemon did not answer",
    );
    expect(order()).toEqual([]);
    await act(async () =>
      fireEvent.click(view.getByRole("button", { name: "Retry" })),
    );
    expect(view.queryByRole("alert")).toBeNull();
    expect(order().length).toBe(4);
  });

  test("Restore sends one tendies.restore and opens the Tendy's tab on done", async () => {
    const { calls, opened } = await page(archivedFixture(), {
      "tendies.restore": () => done("restored"),
    });
    await act(async () =>
      fireEvent.click(
        within(row(CLOVER)).getByRole("button", { name: "Restore" }),
      ),
    );
    expect(calls("tendies.restore")).toEqual([{ tendy: CLOVER }]);
    expect(opened).toEqual([CLOVER]);
    expect(calls("tendies.archived").length).toBe(2);
  });

  test("a refused restore shows the daemon's words and opens nothing", async () => {
    const { view, calls, opened } = await page(archivedFixture(), {});
    await act(async () =>
      fireEvent.click(
        within(row(CLOVER)).getByRole("button", { name: "Restore" }),
      ),
    );
    expect(calls("tendies.restore")).toEqual([{ tendy: CLOVER }]);
    expect(view.getByRole("alert").textContent).toContain(
      "no procedure tendies.restore",
    );
    expect(opened).toEqual([]);
    expect(order().length).toBe(4);
  });

  test("a refusal stays on screen when the daemon's data changes under it, and the rows are read again", async () => {
    const { view, client, opened, calls } = await page(archivedFixture(), {
      "tendies.restore": () => refused("Moss has ended: restore Moss first"),
    });
    await act(async () =>
      fireEvent.click(
        within(row(CLOVER)).getByRole("button", { name: "Restore" }),
      ),
    );
    await act(async () =>
      view.rerender(
        <Harness client={client} data={fixture()} opened={opened} />,
      ),
    );
    expect(calls("tendies.archived").length).toBe(2);
    expect(view.getByRole("alert").textContent).toContain("restore Moss first");
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
    expect(view.queryByRole("alert")).toBeNull();
    expect(calls("tendies.archived").length).toBe(2);
  });

  test("while a restore is on its way a change in the daemon's data leaves every press held", async () => {
    const inner = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "tendies.archived": () => answered(archivedFixture()),
        "tendies.restore": () => done("restored"),
      },
    });
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const call = (async (name: string, input: unknown) => {
      if (name === "tendies.restore") await gate;
      return (inner.call as (name: string, input: unknown) => Promise<unknown>)(
        name,
        input,
      );
    }) as Client["call"];
    const client: Client = { ...inner, call };
    const opened: TendyId[] = [];
    const view = render(
      <Harness client={client} data={fixture()} opened={opened} />,
    );
    await waitFor(() => expect(order().length).toBe(4));
    await act(async () =>
      fireEvent.click(
        within(row(CLOVER)).getByRole("button", { name: "Restore" }),
      ),
    );
    await act(async () =>
      view.rerender(
        <Harness client={client} data={fixture()} opened={opened} />,
      ),
    );
    expect(
      (
        within(row(CLOVER)).getByRole("button", {
          name: "Restoring…",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (
        within(row(BRACKEN)).getByRole("button", {
          name: "Delete",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await act(async () => release());
    await waitFor(() => expect(opened).toEqual([CLOVER]));
    expect(
      (
        within(row(BRACKEN)).getByRole("button", {
          name: "Delete",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  test("a line whose earlier life was not kept offers no Restore and says why", async () => {
    await page(archivedFixture(), {});
    expect(
      within(row(BRACKEN)).queryByRole("button", { name: "Restore" }),
    ).toBeNull();
    expect(
      row(BRACKEN).querySelector("[data-archive-not-kept]")!.textContent,
    ).toBe(NOT_KEPT);
    expect(
      within(row(BRACKEN)).getByRole("button", { name: "Delete" }),
    ).toBeDefined();
  });

  test("Delete asks first and says what becomes of commits never pushed; Cancel sends nothing, Delete forever sends one tendies.forget", async () => {
    const unpushed = archivedFixture().map((line) =>
      line.id === CLOVER
        ? {
            ...line,
            leaves: {
              kind: "commits" as const,
              ref: "refs/tend/commits/t-clover/4f1",
            },
          }
        : line,
    );
    const { view, calls } = await page(unpushed, {
      "tendies.forget": () => done("forgotten"),
    });
    fireEvent.click(
      within(row(CLOVER)).getByRole("button", { name: "Delete" }),
    );
    fireEvent.click(
      within(view.getByRole("alertdialog", { name: "Clover" })).getByRole(
        "button",
        { name: "Cancel" },
      ),
    );
    expect(view.queryByRole("alertdialog")).toBeNull();
    expect(calls("tendies.forget")).toEqual([]);
    fireEvent.click(
      within(row(CLOVER)).getByRole("button", { name: "Delete" }),
    );
    const confirm = view.getByRole("alertdialog", { name: "Clover" });
    expect(confirm.textContent).toContain(
      "This deletes the archived Tendy's record and its conversation for good. Its commits that were never pushed can no longer be restored: they stay only at refs/tend/commits/t-clover/4f1 in this machine's clone. This cannot be undone.",
    );
    await act(async () =>
      fireEvent.click(
        within(confirm).getByRole("button", { name: "Delete forever" }),
      ),
    );
    expect(calls("tendies.forget")).toEqual([{ tendy: CLOVER }]);
  });

  test("a refused delete shows the daemon's words", async () => {
    const { view } = await page(archivedFixture(), {
      "tendies.forget": () => refused("Clover is still being restored"),
    });
    fireEvent.click(
      within(row(CLOVER)).getByRole("button", { name: "Delete" }),
    );
    await act(async () =>
      fireEvent.click(
        within(view.getByRole("alertdialog")).getByRole("button", {
          name: "Delete forever",
        }),
      ),
    );
    expect(view.getByRole("alert").textContent).toContain(
      "Clover is still being restored",
    );
  });

  test("arrows move the selection, Enter reads the selected row without restoring it, and ⌘⌫ asks to delete it", async () => {
    const { view, calls, opened } = await page(archivedFixture(), {
      "tendies.restore": () => done("restored"),
    });
    const list = view.getByRole("listbox", { name: "Archived" });
    expect(
      document
        .querySelector('[aria-selected="true"]')!
        .getAttribute("data-archive-row"),
    ).toBe("t-yarrow");
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(
      document
        .querySelector('[aria-selected="true"]')!
        .getAttribute("data-archive-row"),
    ).toBe("t-clover");
    fireEvent.keyDown(list, { key: "Backspace", metaKey: true });
    fireEvent.click(
      within(view.getByRole("alertdialog", { name: "Clover" })).getByRole(
        "button",
        { name: "Cancel" },
      ),
    );
    await act(async () => fireEvent.keyDown(list, { key: "Enter" }));
    expect([calls("tendies.restore"), opened]).toEqual([[], [CLOVER]]);
  });

  test("opening the archive does not scroll a row into view until selection moves", async () => {
    const scrolled: string[] = [];
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.getAttribute("data-archive-row") ?? "");
    };
    try {
      const { view } = await page(archivedFixture(), {});
      expect(scrolled).toEqual([]);
      fireEvent.keyDown(view.getByRole("listbox", { name: "Archived" }), {
        key: "ArrowDown",
      });
      expect(scrolled).toEqual(["t-clover"]);
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });

  test("Enter in the search box reads the first match and restores nothing", async () => {
    const { view, calls, opened } = await page(archivedFixture(), {
      "tendies.restore": () => done("restored"),
    });
    search("rounding");
    await act(async () =>
      fireEvent.keyDown(
        view.getByRole("searchbox", { name: "Search the archive" }),
        { key: "Enter" },
      ),
    );
    expect([calls("tendies.restore"), opened]).toEqual([[], [CLOVER]]);
  });
});

const YARROW = TendyId.spelled("t-yarrow");
const SORREL = TendyId.spelled("t-sorrel");

const moreMenu = async () => {
  await act(async () => {
    openMenu(
      within(document.body).getByRole("button", {
        name: "More archive actions",
      }),
    );
    await frame();
  });
};

const clearAll = async () => {
  await moreMenu();
  await act(async () => {
    fireEvent.click(
      within(document.body).getByRole("menuitem", { name: "Clear all" }),
    );
    await frame();
  });
};

const cleared = (): string[] =>
  [...document.querySelectorAll("[data-archive-cleared] p")].map(
    (line) => line.textContent ?? "",
  );

describe("clearing the whole archive", () => {
  test("the header's More press shows the word More with its glyph and holds Clear all, there only when there are rows", async () => {
    await page([], {});
    expect(within(document.body).queryByText("More")).toBeNull();
    expect(
      within(document.body).queryByRole("button", {
        name: "More archive actions",
      }),
    ).toBeNull();
    cleanup();
    await page(archivedFixture(), {});
    const more = within(document.body)
      .getByText("More")
      .closest("button") as HTMLButtonElement;
    expect(more.querySelector('[data-glyph="dots"]')).not.toBeNull();
    await act(async () => {
      openMenu(more);
      await frame();
    });
    expect(
      within(document.body).getByRole("menuitem", { name: "Clear all" })
        .className,
    ).toContain("text-red");
  });

  test("Clear all asks first with the count and what a delete removes; Cancel sends nothing, and Delete N forever forgets each row one at a time in the order shown", async () => {
    const { view, calls } = await page(archivedFixture(), {
      "tendies.forget": () => done("forgotten"),
    });
    await clearAll();
    const confirm = view.getByRole("alertdialog", {
      name: "Delete everything in the archive",
    });
    expect(confirm.textContent).toContain(
      "This deletes the 4 archived Tendies' records and their conversations for good. Work that was never pushed can no longer be restored: it stays only in the clone Tend kept it in. Commits an earlier version of Tend pushed stay on the remote. This cannot be undone.",
    );
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(calls("tendies.forget")).toEqual([]);
    await clearAll();
    await act(async () =>
      fireEvent.click(
        within(view.getByRole("alertdialog")).getByRole("button", {
          name: "Delete 4 forever",
        }),
      ),
    );
    await waitFor(() => expect(cleared()).toEqual(["Deleted 4."]));
    expect(calls("tendies.forget")).toEqual([
      { tendy: YARROW },
      { tendy: CLOVER },
      { tendy: SORREL },
      { tendy: BRACKEN },
    ]);
  });

  test("what could not be deleted is named with why, after how many were", async () => {
    const refusing: Record<string, string> = {
      [CLOVER]: "devbox is not linked",
      [BRACKEN]: "its record could not be removed",
    };
    const { view } = await page(archivedFixture(), {
      "tendies.forget": (input) => {
        const why = refusing[(input as { readonly tendy: string }).tendy];
        return why === undefined ? done("forgotten") : refused(why);
      },
    });
    await clearAll();
    await act(async () =>
      fireEvent.click(
        within(view.getByRole("alertdialog")).getByRole("button", {
          name: "Delete 4 forever",
        }),
      ),
    );
    await waitFor(() =>
      expect(cleared()).toEqual([
        "Deleted 2; 2 could not be deleted:",
        "Clover: devbox is not linked",
        "Bracken: its record could not be removed",
      ]),
    );
  });

  test("when every forget is refused nothing was deleted, and the status stays when the daemon's data changes", async () => {
    const { view, client, opened } = await page(archivedFixture(), {
      "tendies.forget": () => refused("no"),
    });
    await clearAll();
    await act(async () =>
      fireEvent.click(
        within(view.getByRole("alertdialog")).getByRole("button", {
          name: "Delete 4 forever",
        }),
      ),
    );
    await waitFor(() => expect(cleared()[0]).toBe("4 could not be deleted:"));
    await act(async () =>
      view.rerender(
        <Harness client={client} data={fixture()} opened={opened} />,
      ),
    );
    expect(cleared()[0]).toBe("4 could not be deleted:");
    expect(clearedOf(0, []).summary).toBe("Nothing was deleted.");
  });

  test("while the clear runs every press and the menu are held, and a failure of the whole clear says so", async () => {
    const inner = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "tendies.archived": () => answered(archivedFixture()),
        "tendies.forget": () => done("forgotten"),
      },
    });
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const call = (async (name: string, input: unknown) => {
      if (name === "tendies.forget") {
        await gate;
        throw new Error("the socket closed");
      }
      return (inner.call as (name: string, input: unknown) => Promise<unknown>)(
        name,
        input,
      );
    }) as Client["call"];
    const client: Client = { ...inner, call };
    const view = render(
      <Harness client={client} data={fixture()} opened={[]} />,
    );
    await waitFor(() => expect(order().length).toBe(4));
    await clearAll();
    await act(async () =>
      fireEvent.click(
        within(view.getByRole("alertdialog")).getByRole("button", {
          name: "Delete 4 forever",
        }),
      ),
    );
    expect(
      (
        view.getByRole("button", {
          name: "More archive actions",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (
        within(row(CLOVER)).getByRole("button", {
          name: "Delete",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await act(async () => release());
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain(
        "Tend could not clear the archive.",
      ),
    );
  });
});

describe("what the archive says of other machines", () => {
  test("a machine that is not connected is said over the rows, one line each", async () => {
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: { "tendies.archived": () => answered(archivedFixture()) },
    });
    render(<Harness client={client} data={linkDownFixture()} opened={[]} />);
    await waitFor(() => expect(order().length).toBe(4));
    expect(
      [
        ...document.querySelectorAll('[data-archive-away][aria-live="polite"]'),
      ].map((line) => line.textContent),
    ).toEqual([
      "devbox is not connected, so its archived Tendies may be missing or out of date.",
    ]);
  });
});

describe("the archive's head", () => {
  test("a long title the description gives wraps whole, and the head grows to hold it", () => {
    const title =
      "Tendies this garden ended and might want back, with the reasons each one gave";
    const { view } = drawnShipped(
      `root = Stack("stack", [Archived("${title}")])`,
      fixture(),
    );
    const shown = view.container.querySelector("[data-page-title]")!;
    const head = view.container.querySelector("[data-page-header]")!;
    expect([
      shown.textContent,
      shown.className.split(" ").includes("truncate"),
      shown.className.split(" ").includes("break-words"),
      head.className.split(" ").includes("h-[50px]"),
    ]).toEqual([title, false, true, false]);
  });
});

describe("the archive in a narrow window", () => {
  const classesOf = (element: Element | null): readonly string[] =>
    element === null ? [] : element.className.split(" ");

  test("a row's words keep their room beside its glyph, the presses of a row not chosen leave the room when the list is narrow, and the chosen row's presses wrap under the words inside the row", async () => {
    await page(archivedFixture(), {});
    const [chosen, other] = [
      ...document.querySelectorAll("[data-archive-row]"),
    ] as HTMLElement[];
    const words = (one: HTMLElement) =>
      one.querySelector("[data-archive-meta]")!.parentElement!;
    const presses = (one: HTMLElement) =>
      one.querySelector("[data-archive-actions]");
    expect([
      classesOf(chosen!).includes("flex-wrap"),
      classesOf(words(chosen!)).includes("min-w-0"),
      classesOf(words(chosen!)).includes("min-w-[min(10rem,100%)]"),
    ]).toEqual([true, false, true]);
    expect([
      classesOf(presses(chosen!)).includes("flex-wrap"),
      classesOf(presses(chosen!)).some((one) => one.endsWith(":hidden")),
      classesOf(presses(other!)).includes("@max-[560px]/archive:hidden"),
    ]).toEqual([true, false, true]);
    expect(
      classesOf(
        document.querySelector('[role="listbox"][aria-label="Archived"]'),
      ),
    ).toContain("@container/archive");
  });

  test("a row never cuts its name, its reason, who ended it or why it is not kept: each wraps whole", async () => {
    await page(archivedFixture(), {});
    const row = document.querySelector("[data-archive-row]") as HTMLElement;
    const words = row.querySelector("[data-archive-meta]")!.parentElement!;
    const lines = [words, ...words.querySelectorAll("span")];
    expect(
      lines.map((line) => [
        classesOf(line).includes("truncate"),
        classesOf(line).includes("break-words"),
      ]),
    ).toEqual(lines.map(() => [false, true]));
  });

  test("the head never breaks its title inside a word: the title keeps the room of its longest word and what stands beside it wraps under", () => {
    const { view } = drawnShipped(
      'root = Stack("stack", [Archived("Archive")])',
      fixture(),
    );
    const shown = view.container.querySelector("[data-page-title]")!;
    const head = view.container.querySelector("[data-page-header]")!;
    expect([
      classesOf(head).includes("flex-wrap"),
      classesOf(shown).includes("break-words"),
      classesOf(shown).includes("[overflow-wrap:anywhere]"),
      classesOf(shown.parentElement).includes("min-w-0"),
      classesOf(shown.nextElementSibling).includes("whitespace-nowrap"),
    ]).toEqual([true, true, false, false, true]);
  });

  test("the archive search field grows to at least 40px on touch while keeping its 28px desktop box", () => {
    const { view } = drawnShipped(
      'root = Stack("stack", [Archived("Archive")])',
      fixture(),
    );
    const input = view.getByRole("searchbox", { name: "Search the archive" });
    const box = input.parentElement!;
    expect(boxHeightPx(box, DESKTOP_LIGHT)).toBe(28);
    expect([
      boxHeightPx(box, PHONE_LIGHT) >= 40,
      boxHeightPx(input, PHONE_LIGHT) >= 40,
    ]).toEqual([true, true]);
  });
});
