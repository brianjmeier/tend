import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react";

import { manualClock } from "../../../../packages/world/src/fake";
import { contrastOfElement } from "../../test-support/drawn-style";
import { Banner } from "./banner";
import { Confirm } from "./confirm";
import { Icon } from "./icons";
import { Loader } from "./loader";
import { Kbd } from "./primitives";
import { RefusalStrip, TOAST_MS } from "./refusal";
import { Suggestion } from "./suggestion";
import { TimersContext } from "./tip";

afterEach(cleanup);

describe("the kit pieces the conversation draws with", () => {
  test("each glyph the transcript and the composer press with draws", () => {
    const view = render(
      <>
        {(["paperclip", "send", "square", "inbox", "pin", "copy"] as const).map(
          (name) => (
            <Icon key={name} name={name} size={13} />
          ),
        )}
      </>,
    );
    expect(
      view.container.querySelectorAll("svg[aria-hidden=true]").length,
    ).toBe(6);
  });

  test("the sprout is the design's stem and two leaves in a 16 box, a 1.5 round stroke in the text colour, drawn at each size asked", () => {
    const view = render(
      <>
        {[14, 16, 18].map((size) => (
          <Icon key={size} name="sprout" size={size} />
        ))}
      </>,
    );
    const drawn = [...view.container.querySelectorAll("svg")].map((svg) => {
      const path = svg.querySelector("path")!;
      return [
        svg.getAttribute("width"),
        svg.getAttribute("viewBox"),
        svg.getAttribute("aria-hidden"),
        svg.dataset.glyph,
        svg.getAttribute("fill"),
        svg.getAttribute("stroke"),
        svg.getAttribute("stroke-width"),
        svg.getAttribute("stroke-linecap"),
        svg.getAttribute("stroke-linejoin"),
        path.getAttribute("d"),
      ];
    });
    const sprout = [
      "0 0 16 16",
      "true",
      "sprout",
      "none",
      "currentColor",
      "1.5",
      "round",
      "round",
      "M8 13.5V8M8 8c0-2.5-1.8-4-4.5-4C3.5 6.7 5.3 8 8 8zM8 9.5c0-2 1.6-3.5 4.5-3.5 0 2.4-1.8 3.5-4.5 3.5z",
    ];
    expect(drawn).toEqual([
      ["14", ...sprout],
      ["16", ...sprout],
      ["18", ...sprout],
    ]);
  });

  test("the leaf still draws, for a stored description that names it", () => {
    const view = render(<Icon name="leaf" size={16} />);
    expect(view.container.querySelector("svg")!.dataset.glyph).toBe("leaf");
  });

  test("the loader is a 20px box where Tendy's sprout and scarf take turns in the wind, hidden from a reader", () => {
    const view = render(<Loader />);
    const loader = view.container.querySelector<HTMLElement>("[data-loader]")!;
    const turns = [...loader.querySelectorAll<HTMLElement>("[data-blows]")].map(
      (blown) => [
        blown.dataset.blows,
        blown.className.match(/animate-\w+-turn/)?.[0],
        blown.firstElementChild!.className.includes("motion-safe:blowing"),
      ],
    );
    expect([
      loader.getAttribute("aria-hidden"),
      loader.style.width,
      turns,
    ]).toEqual([
      "true",
      "20px",
      [
        ["sprout", "animate-sprout-turn", true],
        ["scarf", "animate-scarf-turn", true],
      ],
    ]);
  });

  test("the strip under the board says a refusal in red and a plain notice faint", () => {
    const clock = manualClock(0);
    const view = render(
      <TimersContext.Provider value={clock}>
        <RefusalStrip
          still={false}
          notice={{ words: "Copied sql", tone: "info" }}
          press={null}
          onGone={() => {}}
        />
      </TimersContext.Provider>,
    );
    expect(view.container.querySelector("[data-tone]")!.className).toContain(
      "text-faint",
    );
    expect(
      view.container.querySelector("[data-toast-words]")!.textContent,
    ).toBe("Copied sql");
    view.rerender(
      <TimersContext.Provider value={clock}>
        <RefusalStrip
          still={false}
          notice={{ words: "The clipboard refused", tone: "error" }}
          press={null}
          onGone={() => {}}
        />
      </TimersContext.Provider>,
    );
    expect(view.container.querySelector("[data-tone]")!.className).toContain(
      "text-red",
    );
  });

  test("reduced motion advances the toast once a second without changing its expiry", () => {
    const clock = manualClock(0);
    const notice = { words: "Started Mint in Home.", tone: "info" } as const;
    let gone = 0;
    const toast = (still: boolean) => (
      <TimersContext.Provider value={clock}>
        <RefusalStrip
          still={still}
          notice={notice}
          press={null}
          onGone={() => gone++}
        />
      </TimersContext.Provider>
    );
    const view = render(toast(false));
    const bar = view.getByRole("progressbar");
    expect(bar.style.animationTimingFunction).toBe("linear");
    act(() => clock.advance(1000));
    view.rerender(toast(true));
    expect(bar.style.animationTimingFunction).toBe("steps(4, end)");
    expect(gone).toBe(0);
    act(() => clock.advance(TOAST_MS - 1000));
    expect(gone).toBe(1);
  });

  test("the visible action and accessible timer pause through overlapping hover and focus, then resume only the remaining time", () => {
    const clock = manualClock(0);
    let gone = 0;
    const view = render(
      <TimersContext.Provider value={clock}>
        <RefusalStrip
          notice={{ words: "Started Mint.", tone: "info" }}
          press={{ word: "Call back", glyph: "archive", onPress: () => {} }}
          still={false}
          onGone={() => gone++}
        />
      </TimersContext.Provider>,
    );
    const action = view.getByRole("button", { name: "Call back" });
    const bar = view.getByRole("progressbar");
    act(() => clock.advance(3500));
    expect(bar.getAttribute("aria-valuetext")).toBe("1 second left");
    act(() => action.focus());
    fireEvent.mouseEnter(view.getByRole("status"));
    act(() => clock.advance(5000));
    expect(document.activeElement).toBe(action);
    expect(bar.getAttribute("aria-valuenow")).toBe("500");
    act(() => action.blur());
    act(() => clock.advance(5000));
    expect(gone).toBe(0);
    fireEvent.mouseLeave(view.getByRole("status"));
    act(() => clock.advance(499));
    expect(gone).toBe(0);
    act(() => clock.advance(1));
    expect(gone).toBe(1);
  });

  test("a toast owns Esc from the moment it is on screen", () => {
    let gone = 0;
    let prevented = false;
    const pressEscape = (drawn: HTMLElement | null) => {
      if (drawn === null) return;
      prevented = !fireEvent.keyDown(window, { key: "Escape" });
    };
    render(
      <TimersContext.Provider value={manualClock(0)}>
        <RefusalStrip
          still={false}
          notice={{ words: "That press is not here any more.", tone: "error" }}
          press={null}
          onGone={() => gone++}
        />
        <span ref={pressEscape} />
      </TimersContext.Provider>,
    );
    expect([prevented, gone]).toEqual([true, 1]);
  });
});

describe("confirm", () => {
  test("the verb confirms, Cancel and the scrim do not", () => {
    let confirmed = 0;
    let cancelled = 0;
    const view = render(
      <Confirm
        icon="trash"
        press="danger"
        title="Delete Clover"
        verb="Delete forever"
        onConfirm={() => confirmed++}
        onCancel={() => cancelled++}
      >
        This cannot be undone.
      </Confirm>,
    );
    fireEvent.click(view.getByRole("button", { name: "Cancel" }));
    fireEvent.click(view.getByRole("alertdialog").parentElement as HTMLElement);
    fireEvent.click(view.getByRole("alertdialog"));
    expect(cancelled).toBe(2);
    expect(confirmed).toBe(0);
    fireEvent.click(view.getByRole("button", { name: "Delete forever" }));
    expect(confirmed).toBe(1);
  });

  test("a confirm lands on Cancel, keeps Tab between its two presses, and returns focus to the invoker", async () => {
    const invoker = document.body.appendChild(document.createElement("button"));
    invoker.focus();
    const view = render(
      <Confirm
        icon="trash"
        press="danger"
        title="Delete Clover"
        verb="Delete forever"
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        This cannot be undone.
      </Confirm>,
    );
    const dialog = view.getByRole("alertdialog", { name: "Delete Clover" });
    const cancel = view.getByRole("button", { name: "Cancel" });
    const verb = view.getByRole("button", { name: "Delete forever" });
    await waitFor(() => expect(document.activeElement).toBe(cancel));
    fireEvent.keyDown(verb, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(verb);
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    view.unmount();
    expect(document.activeElement).toBe(invoker);
    invoker.remove();
  });

  test("Escape cancels", () => {
    let cancelled = 0;
    const view = render(
      <Confirm
        icon="trash"
        press="danger"
        title="Delete Clover"
        verb="Delete forever"
        onConfirm={() => {}}
        onCancel={() => cancelled++}
      >
        This cannot be undone.
      </Confirm>,
    );
    fireEvent.keyDown(view.getByRole("alertdialog"), { key: "Escape" });
    expect(cancelled).toBe(1);
  });
});

describe("the trouble banner", () => {
  test("is an alert with its words and the press it is given, which carries a glyph", () => {
    let retried = 0;
    const view = render(
      <Banner
        press={{ label: "Retry", icon: "retry", onPress: () => retried++ }}
      >
        Tend could not read the archive.
      </Banner>,
    );
    expect(view.getByRole("alert").textContent).toBe(
      "Tend could not read the archive.Retry",
    );
    const retry = view.getByRole("button", { name: "Retry" });
    expect(retry.querySelector("svg")).not.toBeNull();
    fireEvent.click(retry);
    expect(retried).toBe(1);
  });

  test("a toast asked to keep still leaves at once and steps its time-left bar by the second instead of sliding it", () => {
    const clock = manualClock(0);
    let gone = 0;
    const view = render(
      <TimersContext.Provider value={clock}>
        <Suggestion
          ms={3_000}
          dismissLabel="Dismiss"
          still={true}
          action={{ label: "Open", icon: "arrow_ur", onPress: () => {} }}
          onDismiss={() => (gone += 1)}
          head="Fixer"
        >
          {null}
        </Suggestion>
      </TimersContext.Provider>,
    );
    expect(
      view.getByRole("progressbar", { name: "Time left" }).style
        .animationTimingFunction,
    ).toBe("steps(3, end)");
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
    expect([gone, view.getByRole("status").dataset.phase]).toEqual([
      1,
      "standing",
    ]);
  });
});

describe("keyboard chips", () => {
  test("a keyboard chip meets 4.5:1 contrast across light theme surfaces and on the dark page, a card and whatever floats", () => {
    const view = render(<Kbd>Esc</Kbd>);
    const chip = view.getByText("Esc");
    const lightSurfaces = [
      "paper",
      "paper-deep",
      "surface",
      "card",
      "turn",
      "selected",
      "hover",
    ] as const;
    expect(
      lightSurfaces.map((surface) => [
        surface,
        contrastOfElement(chip, surface, "muted", "light").ratio >= 4.5,
      ]),
    ).toEqual(lightSurfaces.map((surface) => [surface, true]));
    expect(
      ["paper", "card", "surface-strong"].filter(
        (surface) =>
          contrastOfElement(chip, surface, "muted", "dark").ratio < 4.5,
      ),
    ).toEqual([]);
  });
});
