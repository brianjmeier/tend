import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import { KIT } from "../../../../packages/kit/src/kit";
import { WindowGiven, windowOf } from "../descriptions/window";
import {
  portsFor,
  pressPort,
  UNSCRIPTED,
  windowFactsOn,
} from "../../test-support/descriptions/ports";
import { fakeScroll } from "../../test-support/scroll";
import type { Stored } from "../stored/stored";
import { Surface } from "../descriptions/description";
import { GARDEN_IN_VIEW } from "../descriptions/live";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import { IN_THE_BOX } from "./box";
import {
  KIT_HERE,
  KIT_SEATS,
  KitPage as Page,
  kitDataOf,
  kitHere,
} from "./kit-page";

const showing = (...parts: readonly string[]) => {
  const scroll = fakeScroll();
  scroll.isNearView = (element) =>
    parts.includes((element as HTMLElement).dataset.kitPart ?? "");
  return render(
    <WindowGiven
      window={windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll })}
    >
      <Page />
    </WindowGiven>,
  );
};

const BRAND =
  /\b(mac|macos|macbook|imac|iphone|ipad|ios|microsoft|linux|ubuntu|debian|android|chromebook|chromeos|thinkpad|lenovo|samsung)\b/gi;

const FALLBACKS = "[data-unread], [data-settings-elsewhere], [data-problems]";

const NOTHING_HERE = "Nothing here.";

const seenIn = (box: Element): string => {
  const kept = box.cloneNode(true) as Element;
  kept.querySelectorAll(FALLBACKS).forEach((line) => line.remove());
  const words = (kept.textContent ?? "").replaceAll(NOTHING_HERE, "").trim();
  return JSON.stringify([
    words,
    kept.querySelectorAll("button, input, textarea, select, svg, canvas, img")
      .length,
  ]);
};

const kitPortsOf = (name: string) => ({
  ...portsFor(
    {
      data: kitDataOf(name)(),
      now: FIXTURE_NOW,
      here: kitHere(name),
      inView: GARDEN_IN_VIEW,
    },
    pressPort({ sent: () => {}, answers: UNSCRIPTED }),
    () => {},
  ),
  seats: KIT_SEATS,
  place: IN_THE_BOX,
});

const unmade = (name: string, text: string) =>
  text.replaceAll(new RegExp(`\\b${name}\\(`, "g"), "Unmade(");

const helpersOf = (
  parts: readonly { readonly name: string; readonly text: string }[],
): ReadonlyMap<string, string> => {
  const without = render(
    <>
      {parts.map((part) => (
        <div key={part.name} data-helpers={part.name}>
          <Surface
            text={unmade(part.name, part.text)}
            ports={kitPortsOf(part.name)}
          />
        </div>
      ))}
    </>,
  );
  const seen = new Map(
    parts.map((part) => [
      part.name,
      seenIn(without.container.querySelector(`[data-helpers="${part.name}"]`)!),
    ]),
  );
  without.unmount();
  return seen;
};

const partDrew = (
  name: string,
  text: string,
  boxes: readonly Element[],
): boolean => {
  const helpers = helpersOf([{ name, text }]).get(name);
  return boxes.every((box) => seenIn(box) !== helpers);
};

type Exempt = { readonly name: string; readonly reason: string };

const OPENS_IN_SETTINGS = [
  "SettingsPage",
  "SignInsSection",
  "SecretsSection",
  "SafetySection",
  "GardensSection",
  "MachinesSection",
  "PhoneSection",
  "LookSection",
  "UpdatesSection",
  "JobSection",
  "ToolkitJobs",
];

const FRAME_ONLY: readonly Exempt[] = OPENS_IN_SETTINGS.map((name) => ({
  name,
  reason:
    "Tend's settings draw only where they open, and the kit page is not one, so the sample says once where they open.",
}));

const DRAWS_NOTHING: Exempt = {
  name: "Details",
  reason:
    "Details draws nothing; it is kept so a description that names it still draws.",
};

const IN_A_MENU: Exempt = {
  name: "More",
  reason:
    "Put in a Head, More is an item of the Head's menu and is seen only once that menu opens.",
};

const EXEMPT: readonly Exempt[] = [...FRAME_ONLY, DRAWS_NOTHING, IN_A_MENU];

const quartersOf = <T,>(all: readonly T[]): readonly (readonly T[])[] =>
  [0, 1, 2, 3].map((quarter) => all.filter((_, at) => at % 4 === quarter));

const QUARTERS = quartersOf(
  KIT.filter((part) => !EXEMPT.some((one) => one.name === part.name)),
);

const QUARTERS_OF_KIT = quartersOf(KIT);

const boxesIn = (page: HTMLElement, name: string): readonly Element[] =>
  [
    ...within(page)
      .getByRole("region", { name })
      .querySelectorAll('[role="group"]'),
  ].filter((box) => box.parentElement?.closest('[role="group"]') === null);

const pressedLine = (page: HTMLElement): HTMLElement =>
  within(page.querySelector<HTMLElement>("header")!).getByRole("status");

afterEach(cleanup);

describe("the kit page", () => {
  test("it shows every part of the kit under its name and its line, drawn from a description it also shows", () => {
    const view = showing();
    for (const part of KIT) {
      const shown = view.getByRole("region", { name: part.name });
      expect(within(shown).getByText(part.description)).toBeTruthy();
      expect(shown.querySelector("pre")?.textContent).toContain(
        `${part.name}(`,
      );
    }
    expect(document.querySelector("[data-problems]")).toBeNull();
  });

  test("the Holds sample draws a Tendy that holds more than its role, so the part is seen at work", () => {
    const view = showing("Holds");
    const holds = within(view.getAllByRole("region", { name: "Holds" })[0]!);
    expect(
      holds.getAllByRole("region", { name: "Held here" }).length,
    ).toBeGreaterThan(0);
  });

  test("a part whose sample asks for a narrow box is drawn a second time in 360px, and only such a part", () => {
    const view = showing();
    for (const part of KIT) {
      const shown = within(view.getByRole("region", { name: part.name }));
      expect(shown.queryByText(`The same ${part.name} in 360px`) !== null).toBe(
        part.sample.narrow,
      );
    }
  });

  test("each sample and its 360px copy is drawn in a box of its own, apart from its code, and the Tendy stands inside its box", () => {
    const view = showing("Conversation");
    const boxesOf = (part: (typeof KIT)[number]): readonly Element[] => {
      const shown = view.getByRole("region", { name: part.name });
      return [...shown.querySelectorAll('[role="group"]')].filter(
        (box) => box.parentElement?.closest('[role="group"]') === null,
      );
    };
    const named = (box: Element): string =>
      box.getAttribute("aria-label") ??
      document.getElementById(box.getAttribute("aria-labelledby") ?? "")
        ?.textContent ??
      "";
    const drawn = KIT.map((part) => [
      part.name,
      boxesOf(part).map(named),
      boxesOf(part).some((box) =>
        box.contains(
          view.getByRole("region", { name: part.name }).querySelector("pre"),
        ),
      ),
    ]);
    expect(drawn).toEqual(
      KIT.map((part) => [
        part.name,
        [
          `${part.name}, drawn`,
          ...(part.sample.narrow ? [`The same ${part.name} in 360px`] : []),
        ],
        false,
      ]),
    );
    const tendy = KIT.find((part) => part.name === "Conversation")!;
    const standing = [
      ...view
        .getByRole("region", { name: "Conversation" })
        .querySelectorAll("[data-tendy-corner]"),
    ];
    expect(
      standing.map((one) =>
        boxesOf(tendy).findIndex((box) => box.contains(one)),
      ),
    ).toEqual([0, 1]);
  });

  test("no sample covers the window or takes focus when the page opens, and one in its box still reports closing", () => {
    const view = showing("Sheet");
    expect(
      document.querySelector('[data-dimmed="window"], [data-toast="window"]'),
    ).toBeNull();
    expect(document.activeElement).toBe(document.body);
    const sheet = within(view.getByRole("region", { name: "Sheet" }));
    fireEvent.click(sheet.getAllByRole("button", { name: "Close" })[0]!);
    expect(pressedLine(view.container).textContent).toBe(
      'Its Tendy is told: The person pressed "Close" in your garden: Close the question about the ledger, and ask it again later.',
    );
  });

  test("pressing a Press on the page says what the description named", () => {
    const view = showing("Press");
    const press = within(view.getByRole("region", { name: "Press" }));
    fireEvent.click(press.getAllByRole("button")[0]!);
    expect(pressedLine(view.container).textContent).toBe(
      'Its Tendy is told: The person pressed "Open" in your garden: Open a new garden beside this one.',
    );
  });

  test("setting a field says what its Tendy is told, with the value set", () => {
    const view = showing("Switch");
    const flips = within(view.getByRole("region", { name: "Switch" }));
    fireEvent.click(
      flips.getAllByRole("switch", { name: "Starts work by itself" })[0]!,
    );
    expect(pressedLine(view.container).textContent).toBe(
      'Its Tendy is told: The person turned "Starts work by itself" off in your garden: Start work by yourself, or wait to be asked, as the person set.',
    );
  });

  test("a part that reads live data reads the page's sample data, and its press says what it did", () => {
    const view = showing("Plot");
    const plot = within(view.getByRole("region", { name: "Plot" }));
    fireEvent.click(plot.getAllByRole("button", { name: "Moss" })[0]!);
    expect(pressedLine(view.container).textContent).toContain('"open t-moss"');
  });

  test("opening a repository's folder picker reads folders and leaves the line a person reads as it was, and taking a folder says what that press does", async () => {
    const view = showing("Strips");
    fireEvent.click(
      view
        .getByRole("region", { name: "Strips" })
        .querySelector<HTMLElement>(
          '[data-head-cluster] [data-repository-line] button[title^="Repository: "]',
        )!,
    );
    await waitFor(() =>
      expect(view.getAllByRole("dialog").length).toBeGreaterThan(0),
    );
    await act(async () => {});
    expect(pressedLine(view.container).textContent).toBe(
      "Nothing pressed yet.",
    );
    const picker = within(
      view.getByRole("dialog", {
        name: "The repository Home's Tendies work in",
      }),
    );
    fireEvent.change(picker.getByRole("searchbox"), {
      target: { value: "/Users/reed/notes" },
    });
    fireEvent.click(
      await waitFor(() => picker.getByRole("button", { name: "Choose notes" })),
    );
    await waitFor(() =>
      expect(pressedLine(view.container).textContent).toBe(
        'The last press did "set the repository for t-juniper to /Users/reed/notes".',
      ),
    );
  });

  test("a part that reaches the page's folders browses the kit page's stand-in folders", () => {
    const view = showing("FolderPick");
    const pick = within(view.getByRole("region", { name: "FolderPick" }));
    expect(
      pick.getAllByRole("button", { name: "Browse" }).length,
    ).toBeGreaterThan(0);
  });

  test("a part that reaches the page's routes chooses from the kit page's stand-in picks", () => {
    const view = showing("RouteField");
    const route = within(view.getByRole("region", { name: "RouteField" }));
    fireEvent.click(route.getAllByRole("button", { name: "Choose" })[0]!);
    fireEvent.click(
      within(view.getByRole("dialog", { name: "Runs on" })).getByRole(
        "option",
        { name: "strong" },
      ),
    );
    expect(pressedLine(view.container).textContent).toBe(
      'Its Tendy is told: The person set "Runs on" to "strong" in your garden: Run this Tendy on what the person chose from now on.',
    );
  });

  test("the Outlet sample draws the seat's line on the page's own ground, with no frame's chrome around it", () => {
    const view = showing("Outlet");
    const outlet = view.getByRole("region", { name: "Outlet" });
    const line = within(outlet).getByText(
      "In the app, the gardens in their tabs and panes, and Tend's own pages, sit here.",
    );
    expect([
      line.closest('[data-ground="chrome"]'),
      outlet.querySelectorAll("[data-ground]").length,
    ]).toEqual([null, 0]);
  });

  test("Out, Path, Page, Proposals and Conversation draw what the fixture holds, and SettingsPage says once in each of its two samples that it opens from the frame", async () => {
    const view = showing(
      "Out",
      "Path",
      "Page",
      "Proposals",
      "Conversation",
      "SettingsPage",
    );
    const region = (name: string) => within(view.getByRole("region", { name }));
    await waitFor(() =>
      expect(
        region("Page").getAllByRole("heading", {
          name: "Rounding handed to review",
        }).length,
      ).toBe(2),
    );
    expect([
      region("Out").getAllByRole("button", { name: "Out" }).length,
      region("Path").getAllByRole("button", { name: "Home" }).length,
      region("Path").getAllByRole("button", { name: "Moss" }).length,
      region("Proposals").getAllByText("Words to Thistle").length,
      region("Conversation").getAllByRole("heading", {
        name: "Rounding handed to review",
      }).length,
      view
        .getByRole("region", { name: "SettingsPage" })
        .querySelectorAll("[data-settings-elsewhere]").length,
    ]).toEqual([1, 2, 2, 2, 2, 2]);
  });

  test("the Garden sample draws each garden its row, its sentence and its table cell name as that garden's press, never as a raw id", () => {
    const view = showing("Garden");
    const garden = view.getAllByRole("region", { name: "Garden" })[0]!;
    const presses = [...garden.querySelectorAll("[data-tendy-ref]")].map(
      (press) => press.getAttribute("aria-label"),
    );
    const drawn = [...garden.querySelectorAll('[role="group"]')]
      .map((box) => box.textContent)
      .join(" ");
    expect([
      presses,
      drawn.includes("Its review is on Moss."),
      /\bt-(reed|moss)\b/.test(drawn),
    ]).toEqual([
      [
        "Open Thistle's garden",
        "Open Moss's garden",
        "Open Thistle's garden",
        "Open Thistle's garden",
        "Open Moss's garden",
        "Open Thistle's garden",
      ],
      true,
      false,
    ]);
  });

  test("the Conversation sample draws the canvas page once in each of its boxes, not twice", async () => {
    const view = showing("Conversation");
    const boxes = [
      ...view
        .getByRole("region", { name: "Conversation" })
        .querySelectorAll('[role="group"]'),
    ].filter((box) => box.parentElement?.closest('[role="group"]') === null);
    await waitFor(() =>
      expect(
        boxes.map(
          (box) =>
            within(box as HTMLElement).queryAllByRole("heading", {
              name: "Rounding handed to review",
            }).length,
        ),
      ).toEqual([1, 1]),
    );
  });

  test("Decision and Need draw the ask the fixture has, and Need shows one ask that is gone on purpose", () => {
    const view = showing("Decision", "Need");
    const decision = view.getByRole("region", { name: "Decision" });
    const need = view.getByRole("region", { name: "Need" });
    expect([
      within(decision).getAllByRole("heading", {
        name: "Cap per endpoint, or per plan?",
      }).length,
      decision.querySelectorAll("[data-unread]").length,
      within(need).getAllByText("Linden asks: Cap per endpoint, or per plan?")
        .length,
      need.querySelectorAll("[data-unread]").length,
    ]).toEqual([2, 0, 1, 1]);
  });

  test.each(QUARTERS.map((parts, at) => [at + 1, parts] as const))(
    "every part's sample draws something of its own beyond its helpers' lines and a line saying what is not here: quarter %d of the guarded parts",
    (_, parts) => {
      const view = showing(...parts.map((part) => part.name));
      const helpers = helpersOf(
        parts.map((part) => ({ name: part.name, text: part.sample.text })),
      );
      expect(
        parts
          .filter((part) =>
            boxesIn(view.container, part.name).some(
              (box) => seenIn(box) === helpers.get(part.name),
            ),
          )
          .map((part) => part.name),
      ).toEqual([]);
    },
  );

  test("each exempt part shows why: a part that opens in settings says once in each box where it opens, and Details draws only what is above and below it", () => {
    const view = showing(...EXEMPT.map((one) => one.name));
    const frameOnly = FRAME_ONLY.flatMap((one) =>
      boxesIn(view.container, one.name).map(
        (box) => box.querySelectorAll(FALLBACKS).length,
      ),
    );
    const details = within(
      view.getByRole("region", { name: DRAWS_NOTHING.name }),
    );
    const below = details.getAllByText("Below");
    const between = details
      .getAllByText("Above")
      .map((one, at) => one.nextElementSibling === below[at]);
    expect([
      frameOnly,
      between,
      EXEMPT.every((one) => one.reason.length > 0),
    ]).toEqual([[1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], [true, true], true]);
  });

  test("a lone ask that is gone draws only its not-here line, which the guard does not count", () => {
    const text = 'root = Stack("stack", [Need("ask-gone")])';
    const gone = render(<Surface text={text} ports={kitPortsOf("Need")} />);
    expect(partDrew("Need", text, [gone.container])).toBe(false);
  });

  test("a made-up part that draws nothing beside a helper's line is refused by the guard, because the guard counts what the part drew", () => {
    const text = 'root = Stack("stack", [Text("x"), ThePart()])';
    const drawn = render(
      <Surface
        text={text}
        ports={portsFor(
          {
            data: fixture(),
            now: FIXTURE_NOW,
            here: KIT_HERE,
            inView: GARDEN_IN_VIEW,
          },
          pressPort({ sent: () => {}, answers: UNSCRIPTED }),
          () => {},
        )}
      />,
    );
    expect(partDrew("ThePart", text, [drawn.container])).toBe(false);
  });

  test("a sample saying it opens in its own windows names no brand", () => {
    expect(
      "It opens in its own windows, with an apple, a pixel, a galaxy and a dell.".match(
        BRAND,
      ),
    ).toBeNull();
  });

  test.each(QUARTERS_OF_KIT.map((parts, at) => [at + 1, parts] as const))(
    "no sample names a brand of computer, phone or system, in its description or in what it draws: quarter %d of the kit",
    (_, parts) => {
      const view = showing(...parts.map((part) => part.name));
      const branded = parts.flatMap((part) => {
        const drawn =
          view.getByRole("region", { name: part.name }).textContent ?? "";
        return [part.sample.text, drawn]
          .flatMap((words) => words.match(BRAND) ?? [])
          .map((brand) => `${part.name}: ${brand}`);
      });
      expect(branded).toEqual([]);
    },
  );

  test("only parts near the viewport draw their samples, and leaving view unmounts them while keeping their measured height", () => {
    const scroll = fakeScroll();
    const visible = new Set(["Stack", "Press"]);
    scroll.isNearView = (element) =>
      visible.has((element as HTMLElement).dataset.kitPart ?? "");
    const boxSizes: Readonly<
      Record<string, { readonly width: number; readonly height: number }>
    > = {
      wide: { width: 640, height: 260 },
      narrow: { width: 360, height: 190 },
    };
    scroll.placeOf = (element) =>
      boxSizes[element.getAttribute("data-kit-box") ?? ""] ?? null;
    const facts = { ...windowFactsOn(UNSCRIPTED, []), scroll };
    const view = render(
      <WindowGiven window={windowOf(facts)}>
        <Page />
      </WindowGiven>,
    );

    const boxOf = (name: string, kind: "wide" | "narrow"): HTMLElement =>
      view
        .getByRole("region", { name })
        .querySelector<HTMLElement>(`[data-kit-box="${kind}"]`)!;

    expect(boxOf("Press", "wide").childElementCount).toBeGreaterThan(0);
    expect(boxOf("Board", "wide").childElementCount).toBe(0);
    expect(boxOf("Archived", "wide").childElementCount).toBe(0);

    visible.delete("Press");
    visible.add("Board");
    act(() => scroll.moveView());

    expect(boxOf("Press", "wide").childElementCount).toBe(0);
    expect(boxOf("Press", "wide").style.minHeight).toBe("260px");
    expect(boxOf("Board", "wide").childElementCount).toBeGreaterThan(0);
    expect(boxOf("Board", "narrow").childElementCount).toBeGreaterThan(0);

    visible.delete("Board");
    act(() => scroll.moveView());

    expect(boxOf("Board", "wide").childElementCount).toBe(0);
    expect(boxOf("Board", "wide").style.minHeight).toBe("260px");
    expect(boxOf("Board", "narrow").style.minHeight).toBe("190px");
  });

  test("the kit page isolates its samples from host storage writes and live window churn", () => {
    const scroll = fakeScroll();
    const visible = new Set(["Press", "Conversation", "Tendy"]);
    scroll.isNearView = (element) =>
      visible.has((element as HTMLElement).dataset.kitPart ?? "");
    const touched: string[] = [];
    const hostStored: Stored = {
      read: async (key) => (
        touched.push(`read:${key}`),
        { kind: "read", value: null }
      ),
      change: async (key) => (touched.push(`change:${key}`), null),
      follow: (key) => {
        touched.push(`follow:${key}`);
        return () => {};
      },
    };
    const base = windowFactsOn(UNSCRIPTED, []);
    const hostStashes = (key: string) => ({
      read: () => base.stashes(key).read(),
      write: () => void touched.push(`stash:${key}`),
    });
    const facts = (now: number) => ({
      ...base,
      scroll,
      stored: hostStored,
      stashes: hostStashes,
      comments: { ...base.comments, now },
    });

    const view = render(
      <WindowGiven window={windowOf(facts(FIXTURE_NOW))}>
        <Page />
      </WindowGiven>,
    );
    const press = within(view.getByRole("region", { name: "Press" }));
    fireEvent.click(press.getAllByRole("button")[0]!);
    view.rerender(
      <WindowGiven window={windowOf(facts(FIXTURE_NOW + 60_000))}>
        <Page />
      </WindowGiven>,
    );

    expect(touched).toEqual([]);
    expect(view.getByRole("status").textContent).toContain(
      'The person pressed "Open"',
    );
  });
});
