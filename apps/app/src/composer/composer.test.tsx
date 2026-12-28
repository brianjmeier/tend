import { tipSaid } from "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useState, type ReactNode } from "react";

import {
  FileId,
  SENT_AS_FILE,
  UploadId,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/timers";
import { ScrollContext } from "../transcript/scroll";
import { ScreenContext } from "../screen/on-screen";
import { DESKTOP, type Screen } from "../screen/screen";
import { fakeScroll } from "../../test-support/scroll";
import type { Slot } from "./attachments";
import { TEND_COMMANDS, type CommandRow } from "./commands";
import { markBeside, markOf, PLAIN } from "../../test-support/program-marks";
import {
  Composer,
  continueShows,
  FORKS_CLOSED,
  NO_CARRY_ON,
  type BoxCommand,
  type CarryOn,
  type Forks,
  type Route,
  type RouteShown,
  type Stop,
  type TalkPress,
  STOP_LISTENING,
  TALK,
} from "./composer";
import { NOT_FALLEN, type Fallen } from "./fallen";
import type { Mentionable } from "./mentions";
import { NO_PRINT_LINE, type PrintLine } from "./print-line";
import type { VineLayer, VineShown } from "../kit/usage-vine";

afterEach(cleanup);

const Timed = ({ children }: { readonly children: ReactNode }) => (
  <ScrollContext.Provider value={fakeScroll()}>
    <TimersContext.Provider value={manualClock(0)}>
      {children}
    </TimersContext.Provider>
  </ScrollContext.Provider>
);

const NO_ROUTE: RouteShown = { kind: "none" };

const chosen = (route: Route): RouteShown => ({ kind: "chosen", route });

const on = (
  given: Pick<Route, "program" | "model" | "kind"> & Partial<Route>,
): Route => ({
  credential: null,
  modelShown: null,
  effort: null,
  ran: null,
  ...given,
});

const NOT_STOPPING: Stop = { kind: "none" };

const NO_FILES: readonly Slot[] = [];

const composing = (
  working: boolean,
  route: RouteShown = NO_ROUTE,
  stop: Stop = NOT_STOPPING,
  files: readonly Slot[] = NO_FILES,
  printLine: PrintLine = NO_PRINT_LINE,
  fallen: Fallen = NOT_FALLEN,
  routeRefusal: string | null = null,
  talk: TalkPress | null = null,
  screen: Screen = DESKTOP,
) => {
  const sent: string[] = [];
  const attaches: string[] = [];
  const given: string[] = [];
  const removed: string[] = [];
  const stops: string[] = [];
  const picked: string[] = [];
  const Held = () => {
    const [draft, setDraft] = useState("");
    return (
      <Composer
        shared={null}
        platform="other"
        placeholder="Message…"
        to={null}
        draft={draft}
        onDraft={setDraft}
        working={working}
        route={route}
        fallen={fallen}
        routing={{
          open: false,
          drops: (press) => press,
          pick: () => picked.push("pick"),
        }}
        routeRefusal={routeRefusal}
        stop={stop}
        carryOn={NO_CARRY_ON}
        commands={{ tend: [], program: [], foot: null }}
        tendies={[]}
        own="t-own"
        onSend={() => sent.push(draft)}
        onBox={() => false}
        stash={[]}
        onRestore={() => {}}
        onDiscard={() => {}}
        onStop={working ? () => stops.push("stop") : null}
        files={files}
        onAttach={() => attaches.push("attach")}
        onFiles={(chosen) => given.push(...chosen.map((file) => file.name))}
        onRemove={(key) => removed.push(key)}
        cards={[]}
        onPutBack={() => {}}
        printLine={printLine}
        forks={FORKS_CLOSED}
        garden={{ name: "Moss", escStops: true }}
        talk={talk}
      />
    );
  };
  const view = render(
    <ScreenContext.Provider value={screen}>
      <Held />
    </ScreenContext.Provider>,
    { wrapper: Timed },
  );
  return {
    view,
    sent,
    attaches,
    given,
    removed,
    stops,
    picked,
    field: view.getByRole("textbox", {
      name: "Message",
    }) as HTMLTextAreaElement,
  };
};

describe("markdown in the box", () => {
  const looks = (
    view: ReturnType<typeof composing>["view"],
  ): readonly (readonly [string, string])[] =>
    [...view.container.querySelectorAll("[data-highlight] [data-look]")].map(
      (span) =>
        [span.getAttribute("data-look") ?? "", span.textContent ?? ""] as const,
    );

  test("the layer behind the words draws the same text styled: bold, code and a link, with the marks left faint", () => {
    const { view, field } = composing(false);
    const text = "put **jam** on `shelf` see [list](https://tend.dev)";
    fireEvent.change(field, { target: { value: text } });
    expect([
      view.container.querySelector("[data-highlight]")?.textContent,
      looks(view),
    ]).toEqual([
      `${text} `,
      [
        ["plain", "put "],
        ["marker", "**"],
        ["bold", "jam"],
        ["marker", "**"],
        ["plain", " on "],
        ["marker", "`"],
        ["code", "shelf"],
        ["marker", "`"],
        ["plain", " see "],
        ["marker", "["],
        ["link", "list"],
        ["marker", "](https://tend.dev)"],
      ],
    ]);
  });

  test("a plain multiline draft uses one span including blank lines and the final newline", () => {
    const { view, field } = composing(false);
    const text = "[11:34] loading row\ncomplete\n\n".repeat(100);
    fireEvent.change(field, { target: { value: text } });
    const drawn = looks(view);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toEqual(["plain", text]);
  });

  test("plain lines never inherit a heading or run into fenced code", () => {
    const { view, field } = composing(false);
    const text = "# Log\nfirst\nsecond\n```\n**raw**\n```\nlast";
    fireEvent.change(field, { target: { value: text } });
    expect(looks(view)).toEqual([
      ["marker", "# "],
      ["plain", "Log"],
      ["plain", "\nfirst\nsecond\n"],
      ["marker", "```"],
      ["plain", "\n"],
      ["code", "**raw**"],
      ["plain", "\n"],
      ["marker", "```"],
      ["plain", "\nlast"],
    ]);
  });

  test("marks nested inside bold or italic are drawn with both, and a star inside a word is styled as the sent message is", () => {
    const { view, field } = composing(false);
    fireEvent.change(field, {
      target: { value: "**a `b` [c](https://tend.dev)** a*b*c" },
    });
    expect(looks(view)).toEqual([
      ["marker", "**"],
      ["bold", "a "],
      ["marker", "`"],
      ["code", "b"],
      ["marker", "`"],
      ["bold", " "],
      ["marker", "["],
      ["link", "c"],
      ["marker", "](https://tend.dev)"],
      ["marker", "**"],
      ["plain", " a"],
      ["marker", "*"],
      ["italic", "b"],
      ["marker", "*"],
      ["plain", "c"],
    ]);
    expect(
      [
        ...view.container.querySelectorAll(
          '[data-highlight] [data-look="code"]',
        ),
      ].map((span) => span.className.includes("[-webkit-text-stroke")),
    ).toEqual([true]);
  });

  test("⌘B wraps the selection in bold and keeps the words selected, typed in as the box's own edit; ⌘K links the selection with the caret where the address goes, and with nothing selected is left alone", () => {
    const { field } = composing(false);
    const typed: string[] = [];
    field.addEventListener("input", (event) =>
      typed.push((event as InputEvent).inputType),
    );
    fireEvent.change(field, { target: { value: "put jam on" } });
    field.focus();
    field.setSelectionRange(4, 7);
    fireEvent.keyDown(field, { key: "b", ctrlKey: true });
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual([
      "put **jam** on",
      6,
      9,
    ]);
    field.setSelectionRange(12, 14);
    fireEvent.keyDown(field, { key: "k", ctrlKey: true });
    expect([
      field.value,
      field.selectionStart,
      typed.filter((one) => one === "insertText").length,
    ]).toEqual(["put **jam** [on]()", 17, 2]);
    field.setSelectionRange(0, 0);
    expect(fireEvent.keyDown(field, { key: "k", ctrlKey: true })).toBe(true);
    expect(field.value).toBe("put **jam** [on]()");
  });

  test("⌘I makes the selection italic and ⌘E makes it code", () => {
    const { field } = composing(false);
    fireEvent.change(field, { target: { value: "put jam on" } });
    field.focus();
    field.setSelectionRange(0, 3);
    fireEvent.keyDown(field, { key: "i", ctrlKey: true });
    field.setSelectionRange(6, 9);
    fireEvent.keyDown(field, { key: "e", ctrlKey: true });
    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual([
      "*put* `jam` on",
      7,
      10,
    ]);
  });

  test("the words and caret have the same vertical padding on desktop and touch", () => {
    const { view, field } = composing(false);
    const layer =
      view.container.querySelector<HTMLElement>("[data-highlight]")!;
    for (const element of [layer, field]) {
      expect(element.classList.contains("py-[5px]")).toBe(true);
      expect(element.classList.contains("touch:py-[11px]")).toBe(true);
    }
  });

  test("the words are drawn by the layer behind the box, which scrolls with it, while the box shows only its caret", () => {
    const { view, field } = composing(false);
    const layer =
      view.container.querySelector<HTMLElement>("[data-highlight]")!;
    field.scrollTop = 40;
    fireEvent.scroll(field);
    expect([
      layer.scrollTop,
      field.classList.contains("text-transparent"),
      field.classList.contains("caret-ink"),
    ]).toEqual([40, true, true]);
  });

  test("a web address pasted over a selection makes the selection a link; pasted over nothing it is left to the box", () => {
    const { field } = composing(false);
    fireEvent.change(field, { target: { value: "see the list" } });
    field.focus();
    field.setSelectionRange(4, 12);
    const clipboard = (text: string) => ({ items: [], getData: () => text });
    const made = fireEvent.paste(field, {
      clipboardData: clipboard("https://tend.dev/list"),
    });
    expect([made, field.value, field.selectionStart]).toEqual([
      false,
      "see [the list](https://tend.dev/list)",
      37,
    ]);
    field.setSelectionRange(0, 0);
    expect(
      fireEvent.paste(field, { clipboardData: clipboard("https://tend.dev") }),
    ).toBe(true);
  });
});

describe("the composer box", () => {
  test("⏎ sends, ⇧⏎ is a newline, the round press sends", () => {
    const { view, sent, field } = composing(false);
    expect(field.getAttribute("placeholder")).toBe("Message…");
    fireEvent.change(field, { target: { value: "put jam on the shelf" } });
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    expect(sent).toEqual([]);
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.click(view.getByRole("button", { name: "Send" }));
    expect(sent).toEqual(["put jam on the shelf", "put jam on the shelf"]);
  });

  test("a soft keyboard's return key says send, since ⏎ sends, and starts each sentence with a capital", () => {
    const { field } = composing(false);
    expect([
      field.getAttribute("enterkeyhint"),
      field.getAttribute("autocapitalize"),
    ]).toEqual(["send", "sentences"]);
  });

  test("under a finger the return key starts a new line and says so, and only the Send press sends", () => {
    const keyedOn = (screen: Screen) => {
      const { view, sent, field } = composing(
        false,
        NO_ROUTE,
        NOT_STOPPING,
        NO_FILES,
        NO_PRINT_LINE,
        NOT_FALLEN,
        null,
        null,
        screen,
      );
      fireEvent.change(field, { target: { value: "first line" } });
      const kept = fireEvent.keyDown(field, { key: "Enter" });
      const hint = field.getAttribute("enterkeyhint");
      const byKey = [...sent];
      fireEvent.click(view.getByRole("button", { name: "Send" }));
      cleanup();
      return [hint, kept, byKey, sent];
    };
    expect([
      keyedOn({ kind: "phone", layout: "one" }),
      keyedOn({ kind: "tablet", layout: "one" }),
    ]).toEqual([
      ["enter", true, [], ["first line"]],
      ["enter", true, [], ["first line"]],
    ]);
  });

  test("on a tablet with a keyboard ⌘↵ still sends, and the Send press's tooltip says so", async () => {
    const { view, sent, field } = composing(
      false,
      NO_ROUTE,
      NOT_STOPPING,
      NO_FILES,
      NO_PRINT_LINE,
      NOT_FALLEN,
      null,
      null,
      { kind: "tablet", layout: "one" },
    );
    fireEvent.change(field, { target: { value: "first line" } });
    fireEvent.keyDown(field, { key: "Enter", metaKey: true });
    fireEvent.focus(view.getByRole("button", { name: "Send" }));
    expect([sent, tipSaid(await view.findByRole("tooltip"))]).toEqual([
      ["first line"],
      ["Send", "⌘↵"],
    ]);
  });

  test("on a tablet while the Tendy works no key sends into the run, so the Send press's tooltip names none", async () => {
    const { view, sent, field } = composing(
      true,
      NO_ROUTE,
      NOT_STOPPING,
      NO_FILES,
      NO_PRINT_LINE,
      NOT_FALLEN,
      null,
      null,
      { kind: "tablet", layout: "one" },
    );
    fireEvent.change(field, { target: { value: "and also this" } });
    fireEvent.focus(view.getByRole("button", { name: "Send" }));
    const tip = tipSaid(await view.findByRole("tooltip"));
    fireEvent.click(view.getByRole("button", { name: "Send" }));
    expect([tip, sent]).toEqual([["Send", null], ["and also this"]]);
  });

  test("what it runs on is named whole by the press, and its tooltip says just the route", async () => {
    const { view } = composing(
      false,
      chosen(on({ program: "pi-stand-in", model: "plain", kind: "pi" })),
    );
    const press = view.getByRole("button", {
      name: "Choose the program and model. Runs on pi-stand-in · plain.",
    });
    fireEvent.focus(press);
    expect([
      (await view.findByRole("tooltip")).textContent,
      press.hasAttribute("title"),
    ]).toEqual(["pi-stand-in · plain", false]);
  });

  test("the box around the field is one rounded white field with a soft line all round, the same on desktop and touch", () => {
    const { view } = composing(false);
    const box = view.container.querySelector("[data-box-row]")!.parentElement!;
    expect(
      ["rounded-card", "border", "border-line", "bg-surface", "border-t"].map(
        (name) => box.classList.contains(name),
      ),
    ).toEqual([true, true, true, true, false]);
    expect([...box.classList].some((name) => name.startsWith("touch:"))).toBe(
      false,
    );
  });

  test("a composing ⏎ is left to the IME", () => {
    const { sent, field } = composing(false);
    fireEvent.change(field, { target: { value: "にほん" } });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(sent).toEqual([]);
  });

  test("at rest the box is one row: attach, the one-line field and Send, the one filled press, with the presses pinned to the bottom as the field grows", () => {
    const { view, field } = composing(false);
    const row = view.container.querySelector<HTMLElement>("[data-box-row]")!;
    const presses = [...row.querySelectorAll("button")];
    expect(presses.map((button) => button.getAttribute("aria-label"))).toEqual([
      "Attach a file",
      "Send",
    ]);
    expect([
      row.contains(field),
      field.getAttribute("rows"),
      row.classList.contains("items-end"),
      field.classList.contains("field-sizing-content"),
    ]).toEqual([true, "1", true, true]);
    expect(
      presses.every(
        (button) =>
          button.querySelector("svg") !== null && button.textContent === "",
      ),
    ).toBe(true);
    expect(
      view
        .getByRole("button", { name: "Send" })
        .querySelector("[data-glyph]")
        ?.getAttribute("data-glyph"),
    ).toBe("up");
    const filled = () =>
      [...row.querySelectorAll("button")]
        .filter((button) => button.classList.contains("bg-accent"))
        .map((button) => button.getAttribute("aria-label"));
    const resting = filled();
    fireEvent.change(field, { target: { value: "jam" } });
    expect([resting, filled()]).toEqual([[], ["Send"]]);
  });

  test("Send rests unlit while there is nothing to send, and stays a press you can reach and press", () => {
    const { view, sent, field } = composing(false);
    const send = view.getByRole("button", { name: "Send" });
    const looked = () => [
      send.classList.contains("bg-accent"),
      send.getAttribute("aria-disabled"),
    ];
    const empty = looked();
    fireEvent.change(field, { target: { value: "   " } });
    const blank = looked();
    fireEvent.click(send);
    fireEvent.change(field, { target: { value: "jam" } });
    expect([empty, blank, looked(), sent]).toEqual([
      [false, "false"],
      [false, "false"],
      [true, "false"],
      ["   "],
    ]);
  });

  test("the box holds no Tend, Move or New Tendy press and no key glyph: those live in the keys and the palette", () => {
    const { view } = composing(true);
    const glyphs = [
      ...view.container.querySelectorAll("[data-box-row] [data-glyph]"),
    ].map((one) => one.getAttribute("data-glyph"));
    expect([
      glyphs,
      view.queryByRole("button", { name: /Tend: go to|New Tendy|^Move / }),
    ]).toEqual([["paperclip", "square", "up"], null]);
  });

  test("a glyph press is named by its plain action, and its tooltip on keyboard focus shows the key as a key after the words", async () => {
    const { view } = composing(true);
    fireEvent.focus(view.getByRole("button", { name: "Stop Moss" }));
    expect(tipSaid(await view.findByRole("tooltip"))).toEqual([
      "Stop Moss",
      "Esc",
    ]);
  });

  const drawn = (press: HTMLElement): readonly (string | null)[] => [
    press.querySelector("[data-route-model]")?.textContent ?? null,
    press.querySelector("[data-route-effort]")?.textContent ?? null,
  ];

  test("while a phone's keyboard is up, the line under the box gives its row back to the conversation", () => {
    const { view } = composing(
      false,
      chosen(
        on({
          program: "work-pi",
          model: "litellm/anthropic/us/Claude Opus 5 us-east-1 (bedrock)",
          effort: "high",
          kind: "pi",
        }),
      ),
    );
    expect(
      view.container
        .querySelector("[data-route-line]")!
        .classList.contains("keyboard:hidden"),
    ).toBe(true);
  });

  test("the route sits under the box as one borderless press: the program as its mark alone, the model in medium weight, then the effort faint", () => {
    const { view } = composing(
      false,
      chosen(
        on({
          program: "work-pi",
          model: "litellm/anthropic/us/Claude Opus 5 us-east-1 (bedrock)",
          effort: "high",
          kind: "pi",
        }),
      ),
    );
    const press = view.getByRole("button", {
      name: "Choose the program and model. Runs on work-pi · Claude Opus 5 · high.",
    });
    expect([
      press.closest("[data-route-line]") !== null,
      press.closest("[data-box-row]"),
      ["border-0", "-ml-[6px]", "h-7", "rounded-press", "hover:bg-hover"].every(
        (one) => press.classList.contains(one),
      ),
    ]).toEqual([true, null, true]);
    expect([
      drawn(press),
      press.textContent?.includes("work-pi"),
      press
        .querySelector("[data-route-model]")!
        .classList.contains("font-medium"),
      press
        .querySelector("[data-route-effort]")!
        .classList.contains("text-faint"),
      press.getAttribute("title"),
    ]).toEqual([["Claude Opus 5", "high"], false, true, true, null]);
  });

  test("a model the program's listing names is drawn by that name", () => {
    const { view } = composing(
      false,
      chosen(
        on({
          program: "work-pi",
          model: "fireworks/accounts/fw/models/kimi-k3",
          modelShown: "Kimi K3",
          kind: "pi",
        }),
      ),
    );
    expect(
      drawn(
        view.getByRole("button", {
          name: "Choose the program and model. Runs on work-pi · Kimi K3.",
        }),
      ),
    ).toEqual(["Kimi K3", null]);
  });

  test("a route names the account it stands on in faint mono beside the model, which gives way first where the line is narrow; the machine's own sign-in is said in the name and tip alone", () => {
    const onSeat = on({
      program: "work-pi",
      credential: { kind: "home", name: "seat one" },
      model: "lab/Kimi K3",
      effort: "high",
      kind: "pi",
    });
    const seat = composing(false, chosen(onSeat)).view.getByRole("button", {
      name: "Choose the program and model. Runs on work-pi · seat one · Kimi K3 · high.",
    });
    const account = seat.querySelector("[data-route-account]") as HTMLElement;
    expect([
      account.textContent,
      [...account.classList].filter((one) => one.includes("/strip")),
      ["truncate", "font-mono", "text-faint"].map((one) =>
        account.classList.contains(one),
      ),
      drawn(seat),
    ]).toEqual([
      "seat one",
      ["@max-[540px]/strip:hidden"],
      [true, true, true],
      ["Kimi K3", "high"],
    ]);
    cleanup();
    const own = composing(
      false,
      chosen({ ...onSeat, credential: { kind: "own" }, effort: null }),
    ).view.getByRole("button", {
      name: "Choose the program and model. Runs on work-pi · the machine's own sign-in · Kimi K3.",
    });
    expect([own.querySelector("[data-route-account]"), drawn(own)]).toEqual([
      null,
      ["Kimi K3", null],
    ]);
  });

  test("a route with no model of its own draws Auto whole, never cut, and a press with no route says there is no model to run on", () => {
    const own = composing(
      false,
      chosen(on({ program: "work-pi", model: null, kind: "pi" })),
    );
    const press = own.view.getByRole("button", {
      name: "Choose the program and model. Runs on work-pi · Auto.",
    });
    expect([
      drawn(press),
      press.querySelector("[data-route-model]")!.classList.contains("truncate"),
    ]).toEqual([["Auto", null], false]);
    cleanup();
    const bare = composing(false);
    expect(
      drawn(
        bare.view.getByRole("button", {
          name: "Choose the program and model.",
        }),
      ),
    ).toEqual(["No model to run on", null]);
  });

  test("a chosen model with no listed name is drawn by the one short-name rule, its date stamp dropped", () => {
    const { view } = composing(
      false,
      chosen(
        on({
          program: "work-pi",
          model: "anthropic/claude-sonnet-4-5-20250929",
          kind: "pi",
        }),
      ),
    );
    expect(
      drawn(
        view.getByRole("button", {
          name: "Choose the program and model. Runs on work-pi · claude-sonnet-4-5.",
        }),
      ),
    ).toEqual(["claude-sonnet-4-5", null]);
  });

  test("the press draws the model the program last ran on, and the name and tip say it is automatic", () => {
    const { view } = composing(
      false,
      chosen(
        on({
          program: "Claude Code",
          model: null,
          ran: "claude-opus-9",
          kind: "claude-code",
        }),
      ),
    );
    expect(
      drawn(
        view.getByRole("button", {
          name: "Choose the program and model. Runs on Claude Code · claude-opus-9 (auto).",
        }),
      ),
    ).toEqual(["claude-opus-9", null]);
  });

  test("a chosen model is drawn as chosen, whatever the program last ran on", () => {
    const { view } = composing(
      false,
      chosen(
        on({
          program: "work-pi",
          model: "lab/Kimi K3",
          ran: "claude-opus-9",
          kind: "pi",
        }),
      ),
    );
    expect(
      drawn(
        view.getByRole("button", {
          name: "Choose the program and model. Runs on work-pi · Kimi K3.",
        }),
      ),
    ).toEqual(["Kimi K3", null]);
  });

  test("a route still being read draws that it is reading, and one that could not be read draws no words, for the line under it says why", () => {
    const reading = composing(false, { kind: "reading" });
    expect(
      drawn(
        reading.view.getByRole("button", {
          name: "Choose the program and model. Reading the program…",
        }),
      ),
    ).toEqual(["Reading…", null]);
    cleanup();
    const unread = composing(false, {
      kind: "unread",
      why: "Thistle has ended.",
    });
    expect(
      unread.view.getByRole("button", {
        name: "Choose the program and model. Runs on an unknown program.",
      }).textContent,
    ).toBe("");
  });

  test("on a narrow line the route press takes the room left and keeps the model's name whole on one line, the effort and the account give way, Send never does; the tip carries the name whole", async () => {
    const { view } = composing(
      false,
      chosen(
        on({
          program: "work-pi",
          model: "lab/A Very Long Model Name That Goes On And On",
          effort: "high",
          kind: "pi",
        }),
      ),
    );
    const press = view.getByRole("button", {
      name: "Choose the program and model. Runs on work-pi · A Very Long Model Name That Goes On And On · high.",
    });
    const model = press.querySelector("[data-route-model]")!;
    expect([
      press.classList.contains("flex-none"),
      press.classList.contains("min-w-0"),
      model.classList.contains("truncate"),
      model.classList.contains("whitespace-nowrap"),
      model.classList.contains("overflow-x-auto"),
      model.textContent,
    ]).toEqual([
      false,
      true,
      false,
      true,
      true,
      "A Very Long Model Name That Goes On And On",
    ]);
    expect([
      press
        .querySelector("[data-route-effort]")!
        .classList.contains("@max-[470px]/strip:hidden"),
      view
        .getByRole("button", { name: "Send" })
        .classList.contains("flex-none"),
    ]).toEqual([true, true]);
    fireEvent.focus(press);
    expect((await view.findByRole("tooltip")).textContent).toBe(
      "work-pi · A Very Long Model Name That Goes On And On · high",
    );
  });

  test("a program not read again keeps its press and says why in a line under it; one never read says why there too; neither says it again in a hover title", () => {
    const stale = composing(false, {
      kind: "stale",
      route: on({ program: "work-pi", model: null, kind: "pi" }),
      why: "Tend is not answering",
    });
    const press = stale.view.getByRole("button", {
      name: "Choose the program and model. Runs on work-pi · Auto.",
    });
    expect(press.getAttribute("title")).toBeNull();
    expect(
      stale.view.container.querySelector("[data-route-unread]")?.textContent,
    ).toBe("The program was not read again: Tend is not answering.");
    cleanup();
    const unread = composing(false, {
      kind: "unread",
      why: "Thistle has ended.",
    });
    const bare = unread.view.getByRole("button", {
      name: "Choose the program and model. Runs on an unknown program.",
    });
    expect([bare.textContent, bare.getAttribute("title")]).toEqual(["", null]);
    expect(
      unread.view.container.querySelector("[data-route-unread]")?.textContent,
    ).toBe("The program could not be read: Thistle has ended.");
    cleanup();
    const fresh = composing(
      false,
      chosen(on({ program: "work-pi", model: null, kind: "pi" })),
    );
    expect(
      fresh.view.container.querySelector("[data-route-unread]"),
    ).toBeNull();
  });

  test("the route press draws the mark of the kind it is handed, and the plain glyph when the kind is not known", () => {
    const marked = composing(
      false,
      chosen(on({ program: "work-pi", model: null, kind: "pi" })),
    );
    expect(
      markBeside(
        marked.view.getByRole("button", {
          name: /^Choose the program and model\. Runs on work-pi/,
        }),
      ),
    ).toBe(markOf("pi"));
    cleanup();
    const unknown = composing(
      false,
      chosen(on({ program: "gone", model: null, kind: null })),
    );
    expect(
      markBeside(
        unknown.view.getByRole("button", {
          name: /^Choose the program and model\. Runs on gone/,
        }),
      ),
    ).toBe(PLAIN);
  });

  test("what it runs on is a finger's height on touch", () => {
    const { view } = composing(
      false,
      chosen(on({ program: "stand-in", model: null, kind: "claude-code" })),
    );
    const press = view.getByRole("button", {
      name: "Choose the program and model. Runs on stand-in · Auto.",
    });
    expect([
      press.classList.contains("h-7"),
      press.classList.contains("touch:min-h-11"),
    ]).toEqual([true, true]);
  });

  test("while the Tendy works a Stop press stands before Send, named with the Tendy and Esc, and Send still sends words into the run", () => {
    const { view, sent, stops, field } = composing(true);
    expect(
      [...view.container.querySelectorAll("[data-box-row] button")]
        .slice(-2)
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Stop Moss", "Send"]);
    fireEvent.click(view.getByRole("button", { name: "Stop Moss" }));
    expect(stops).toEqual(["stop"]);
    fireEvent.change(field, { target: { value: "and also this" } });
    fireEvent.click(view.getByRole("button", { name: "Send" }));
    expect(sent).toEqual(["and also this"]);
  });

  test("with no live run there is no stop to hand in, and so no Stop press", () => {
    const { view } = composing(false);
    expect(view.queryByRole("button", { name: "Stop Moss" })).toBeNull();
  });

  test("while a Stop is on its way the Stop press stays in the row under its own name, says no stopping step, and cannot be pressed again", () => {
    const { view, stops } = composing(true, NO_ROUTE, { kind: "asked" });
    const press = view.getByRole("button", {
      name: "Stop Moss",
    }) as HTMLButtonElement;
    fireEvent.click(press);
    expect([
      press.getAttribute("aria-disabled"),
      stops,
      view.queryByRole("status"),
      view.queryByText(/stopping/i),
    ]).toEqual(["true", [], null, null]);
  });
});

describe("the route line's states", () => {
  const OPUS = chosen(
    on({
      program: "Claude Code",
      model: "claude-opus-4-5",
      modelShown: "Opus 4.5",
      effort: "medium",
      kind: "claude-code",
      credential: { kind: "home", name: "team-seat" },
    }),
  );
  const GEMINI = chosen(
    on({
      program: "Pi",
      model: "google/gemini-4-neon",
      modelShown: "Gemini 4 Neon",
      effort: "high",
      kind: "pi",
      credential: { kind: "home", name: "work-key" },
    }),
  );
  const FELL: Fallen = {
    waiting: { program: "Claude Code", account: "team-seat", back: "16:30" },
    stuck: null,
    moved: { kind: "still" },
  };
  const pressOf = (view: ReturnType<typeof composing>["view"]): HTMLElement =>
    view.container.querySelector<HTMLElement>("[data-route-press]")!;
  const red = (press: HTMLElement): boolean =>
    press.hasAttribute("data-red") &&
    press.querySelector("[data-route-model]")!.classList.contains("text-red");

  test("chosen: plain ink, nothing waiting, no wash and no alert", () => {
    const { view } = composing(false, OPUS);
    const press = pressOf(view);
    expect([
      press.textContent,
      red(press),
      press.hasAttribute("data-moved"),
      view.queryByRole("alert"),
    ]).toEqual(["Opus 4.5mediumteam-seat", false, false, null]);
  });

  test("fallen back: the press shows only what runs now, and its tooltip says which account is spent and until when", async () => {
    const { view } = composing(
      false,
      GEMINI,
      NOT_STOPPING,
      NO_FILES,
      NO_PRINT_LINE,
      FELL,
    );
    const press = pressOf(view);
    expect([press.textContent, red(press), view.queryByRole("alert")]).toEqual([
      "Gemini 4 Neonhighwork-key",
      false,
      null,
    ]);
    expect(press.getAttribute("aria-label")).toBe(
      "Choose the program and model. Runs on Pi · work-key · Gemini 4 Neon · high. Claude Code · team-seat is spent, so this runs on a fallback until 16:30.",
    );
    fireEvent.focus(press);
    const tip = await view.findByRole("tooltip");
    expect([
      tip.firstChild?.textContent,
      tip.querySelector("[data-tip-detail]")?.textContent,
    ]).toEqual([
      "Pi · work-key · Gemini 4 Neon · high",
      "Claude Code · team-seat is spent, so this runs on a fallback until 16:30.",
    ]);
  });

  test("right after an automatic move the press is washed in the accent for a moment, with the mark it came from", () => {
    const { view } = composing(
      false,
      GEMINI,
      NOT_STOPPING,
      NO_FILES,
      NO_PRINT_LINE,
      { ...FELL, moved: { kind: "just", from: "claude-code", key: 7 } },
    );
    const press = pressOf(view);
    expect([
      press.hasAttribute("data-moved"),
      press.classList.contains("animate-route-moved"),
      markBeside(press.querySelector("[data-moved-from]")!),
    ]).toEqual([true, true, markOf("claude-code")]);
  });

  test("refused: the press turns red and the reason sits between the box and the press", () => {
    const { view } = composing(
      false,
      GEMINI,
      NOT_STOPPING,
      NO_FILES,
      NO_PRINT_LINE,
      NOT_FALLEN,
      "work-key cannot run Gemini 4 Neon: the key has no access to this model.",
    );
    expect([red(pressOf(view)), view.getByRole("alert").textContent]).toEqual([
      true,
      "work-key cannot run Gemini 4 Neon: the key has no access to this model.",
    ]);
  });

  test("every fallback spent: the press is red and says until when, the alert line names the program that frees, and Pick another model opens the fallbacks", () => {
    const { view, picked } = composing(
      false,
      GEMINI,
      NOT_STOPPING,
      NO_FILES,
      NO_PRINT_LINE,
      {
        ...FELL,
        stuck: { program: "Claude Code", back: "16:30", fallbacks: true },
      },
    );
    const press = pressOf(view);
    expect([
      red(press),
      press.querySelector("[data-route-stuck]")?.textContent,
      press.querySelector("[data-route-effort]"),
      view.getByRole("alert").textContent,
    ]).toEqual([
      true,
      "·all spent until16:30",
      null,
      "Every fallback is spent. Nothing runs until 16:30, when Claude Code is free.Pick another model",
    ]);
    expect(press.getAttribute("aria-label")).toBe(
      "Choose the program and model. Runs on Pi · work-key · Gemini 4 Neon · high. Every fallback is spent; nothing can run until 16:30. Open the fallbacks to wait or pick another model.",
    );
    fireEvent.click(view.getByRole("button", { name: "Pick another model" }));
    expect(picked).toEqual(["pick"]);
  });

  test("a route with no fallbacks spent: the alert line and the press say this route is spent, not every fallback", () => {
    const { view } = composing(
      false,
      GEMINI,
      NOT_STOPPING,
      NO_FILES,
      NO_PRINT_LINE,
      {
        waiting: null,
        stuck: { program: "Pi", back: "16:30", fallbacks: false },
        moved: { kind: "still" },
      },
    );
    expect([
      view.getByRole("alert").textContent,
      pressOf(view).querySelector("[data-route-stuck]")?.textContent,
      pressOf(view).getAttribute("aria-label"),
    ]).toEqual([
      "This route is spent. Nothing runs until 16:30.Pick another model",
      "·spent until16:30",
      "Choose the program and model. Runs on Pi · work-key · Gemini 4 Neon · high. This route is spent; nothing can run until 16:30. Open the picker to pick another model.",
    ]);
  });
});

const kept = (id: string, name: string, sizeBytes: number): Slot => ({
  picked: null,
  kind: "attached",
  key: id,
  file: { id: FileId.spelled(id), name, mimeType: "text/plain", sizeBytes },
});

describe("files in the box", () => {
  test("the Continue press shows only while a turn can be carried on and the box holds no words and no files", () => {
    const offered: CarryOn = { kind: "offered", onContinue: () => undefined };
    expect(continueShows(offered, "", [])).toBe(true);
    expect(continueShows({ kind: "going" }, "", [])).toBe(true);
    expect(continueShows(offered, "  \n", [])).toBe(true);
    expect(continueShows(NO_CARRY_ON, "", [])).toBe(false);
    expect(continueShows(offered, "Fern, look again", [])).toBe(false);
    expect(continueShows(offered, "", [kept("f-1.md", "plan.md", 2048)])).toBe(
      false,
    );
  });

  test("each attached file is a chip with its name and size and a press that removes it, and one chip says attaching… while any upload runs", () => {
    const attaching: Slot = {
      kind: "attaching",
      key: UploadId.spelled("k-3"),
      sent: 0,
      stalled: null,
      picked: {
        name: "c.png",
        mimeType: "image/png",
        sizeBytes: 9,
        piece: async () => "",
        blob: null,
      },
    };
    const { view, removed } = composing(false, NO_ROUTE, NOT_STOPPING, [
      kept("f-1.md", "plan.md", 2048),
      kept("f-2.txt", "notes.txt", 10),
      attaching,
    ]);
    const chips = view.container.querySelector("[data-box-files]")!;
    expect(
      [...chips.querySelectorAll("[data-file-chip]")].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(["plan.md · 2kb", "notes.txt · 1kb", "attaching…"]);
    fireEvent.click(view.getByRole("button", { name: "Remove notes.txt" }));
    expect(removed).toEqual(["f-2.txt"]);
    expect(view.queryByRole("button", { name: "Remove c.png" })).toBeNull();
  });

  test("a paste of files hands them over and keeps them out of the words; a paste of words is left alone", () => {
    const { given, field } = composing(false);
    const png = new File([new Uint8Array(3)], "shot.png", {
      type: "image/png",
    });
    const pasted = fireEvent.paste(field, {
      clipboardData: { items: [{ kind: "file", getAsFile: () => png }] },
    });
    expect([given, pasted]).toEqual([["shot.png"], false]);
    const words = fireEvent.paste(field, {
      clipboardData: { items: [{ kind: "string", getAsFile: () => null }] },
    });
    expect([given, words]).toEqual([["shot.png"], true]);
  });

  test("with files in the box and no words the filled press sends", () => {
    const { view } = composing(true, NO_ROUTE, NOT_STOPPING, [
      kept("f-1.md", "plan.md", 2048),
    ]);
    expect(
      view
        .getByRole("button", { name: "Send" })
        .classList.contains("bg-accent"),
    ).toBe(true);
  });

  test("a draft too long to send as words says it will be sent as an attachment while it is typed, and stops saying so once short again", () => {
    const { view, field } = composing(false);
    fireEvent.change(field, { target: { value: "x".repeat(16 * 1024) } });
    expect(view.getByRole("status").textContent).toBe(SENT_AS_FILE);
    fireEvent.change(field, { target: { value: "short again" } });
    expect(view.queryByText(SENT_AS_FILE)).toBeNull();
  });
});

describe("the line under the box", () => {
  const lineOf = (printLine: PrintLine) => {
    const { view } = composing(
      false,
      NO_ROUTE,
      NOT_STOPPING,
      NO_FILES,
      printLine,
    );
    return {
      view,
      line: view.container.querySelector("[data-print-line]") as HTMLElement,
    };
  };
  const used: VineLayer = {
    label: "Context",
    short: "Context",
    share: 0.04,
    value: "4%",
    tone: "calm",
    note: "8.1k of 200k tokens",
  };
  const context: VineShown = {
    kind: "context",
    title: null,
    lead: used,
    layers: [used],
  };
  const week: VineLayer = {
    label: "Weekly limit",
    short: "Week",
    share: 0.18,
    value: "18% left",
    tone: "near",
    note: null,
  };
  const usage: VineShown = {
    kind: "usage",
    title: "Claude Code · team-seat",
    lead: week,
    layers: [
      week,
      {
        label: "5h limit",
        short: "5h",
        share: null,
        value: null,
        tone: "calm",
        note: "no reading yet",
      },
    ],
  };

  test("prints the program's facts in the faint mono voice, each saying whether it stays when the line is narrow, and is empty when there are none", () => {
    const { line } = lineOf({
      facts: [
        { words: "$0.04", whenNarrow: "stays" },
        { words: "125 tok/s", whenNarrow: "hides" },
      ],
      vines: [],
    });
    expect([
      [...line.querySelectorAll("[data-fact]")].map((one) => [
        one.textContent,
        one.getAttribute("data-fact"),
      ]),
      line.className.includes("font-mono"),
      line.className.includes("text-faint"),
    ]).toEqual([
      [
        ["$0.04", "stays"],
        ["125 tok/s", "hides"],
      ],
      true,
      true,
    ]);
    cleanup();
    expect(lineOf(NO_PRINT_LINE).line.textContent).toBe("");
  });

  test("context and usage are two pressable vines after the facts, each reading its word and number, named by all its numbers and marked with its worst tone", () => {
    const { line } = lineOf({
      facts: [{ words: "cache 40%", whenNarrow: "hides" }],
      vines: [context, usage],
    });
    const vines = [...line.querySelectorAll<HTMLElement>("[data-vine]")];
    expect(
      vines.map((vine) => [
        vine.dataset["vine"],
        vine.tagName,
        vine.textContent,
        vine.getAttribute("aria-label"),
        vine.dataset["tone"],
      ]),
    ).toEqual([
      [
        "context",
        "BUTTON",
        "Context4%",
        "Context 4%, 8.1k of 200k tokens.",
        "calm",
      ],
      [
        "usage",
        "BUTTON",
        "Weekly limitWeek18% left",
        "Claude Code · team-seat: Weekly limit 18% left; 5h limit not known, no reading yet.",
        "near",
      ],
    ]);
  });
});

const PROGRAM_ROWS: readonly CommandRow[] = [
  { id: "review", description: "Review the branch" },
  { id: "reload", description: null },
];

const TENDIES: readonly Mentionable[] = [
  { id: "t-own", name: "Fern" },
  { id: "t-1", name: "Moss Tayberry" },
  { id: "t-2", name: "sage" },
  { id: "t-3", name: "mossy" },
];

const menuing = (working: boolean, first: string, tendies = TENDIES) => {
  const sent: string[] = [];
  const boxed: string[] = [];
  const shell: string[] = [];
  const heard = (event: KeyboardEvent): void => {
    shell.push(event.key);
  };
  window.addEventListener("keydown", heard);
  const Held = () => {
    const [draft, setDraft] = useState(first);
    return (
      <Composer
        shared={null}
        platform="other"
        placeholder="Message…"
        to={null}
        draft={draft}
        onDraft={setDraft}
        working={working}
        route={NO_ROUTE}
        fallen={NOT_FALLEN}
        routing={{ open: false, drops: (press) => press, pick: () => {} }}
        routeRefusal={null}
        stop={NOT_STOPPING}
        carryOn={NO_CARRY_ON}
        commands={{ tend: TEND_COMMANDS, program: PROGRAM_ROWS, foot: null }}
        tendies={tendies}
        own="t-own"
        onSend={() => sent.push(draft)}
        onBox={(command: BoxCommand) => {
          boxed.push(command.kind);
          return true;
        }}
        stash={[]}
        onRestore={() => {}}
        onDiscard={() => {}}
        onStop={() => {}}
        files={NO_FILES}
        onAttach={() => {}}
        onFiles={() => {}}
        onRemove={() => {}}
        cards={[]}
        onPutBack={() => {}}
        printLine={NO_PRINT_LINE}
        forks={FORKS_CLOSED}
        garden={{ name: "Moss", escStops: true }}
        talk={null}
      />
    );
  };
  const view = render(<Held />, { wrapper: Timed });
  const field = view.getByRole("textbox", {
    name: "Message",
  }) as HTMLTextAreaElement;
  const typeAt = (value: string, caret: number): void => {
    fireEvent.change(field, {
      target: { value, selectionStart: caret, selectionEnd: caret },
    });
  };
  const type = (value: string): void => typeAt(value, value.length);
  const rows = (name: string): readonly string[] => {
    const list = view.queryByRole("listbox", { name });
    return list === null
      ? []
      : [...list.querySelectorAll("[role=option]")].map(
          (row) => row.textContent ?? "",
        );
  };
  const chosen = (name: string): string | null =>
    view.queryByRole("listbox", { name })?.querySelector("[aria-selected=true]")
      ?.textContent ?? null;
  const done = (): void => window.removeEventListener("keydown", heard);
  return { view, field, sent, boxed, shell, type, typeAt, rows, chosen, done };
};

describe("the / menu over the box", () => {
  test("a box that opens on a draft holding / shows no menu; the menu opens when / is typed", () => {
    const box = menuing(false, "/");
    const opened = box.rows("Commands");
    box.type("/r");
    expect([opened, box.rows("Commands").length > 0]).toEqual([[], true]);
    box.done();
  });

  test("/ opens the Commands list over the box with Tend's rows first, then the program's, each with its description; typing narrows it to one row and a space closes it", () => {
    const box = menuing(false, "");
    box.type("/");
    expect(box.rows("Commands")).toEqual([
      "/compactCompact the context",
      "/modelChoose the model",
      "/effortSet the thinking level",
      "/forkReturn to a previous message to edit it",
      "/findFind words in this conversation",
      "/reviewReview the branch",
      "/reload",
    ]);
    expect(
      box.view.container
        .querySelector("[data-composer] > [data-menu]")
        ?.compareDocumentPosition(box.field),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    box.type("/rev");
    expect(box.rows("Commands")).toEqual(["/reviewReview the branch"]);
    box.type("/review now");
    expect(box.rows("Commands")).toEqual([]);
    box.type("hello /model");
    expect(box.rows("Commands")).toEqual([]);
    box.done();
  });

  test("↓ and ↑ walk the rows and wrap, Enter completes /id and a space, Tab completes too, and the next Enter sends", () => {
    const box = menuing(false, "");
    box.type("/");
    expect(box.chosen("Commands")).toBe("/compactCompact the context");
    fireEvent.keyDown(box.field, { key: "ArrowUp" });
    expect(box.chosen("Commands")).toBe("/reload");
    fireEvent.keyDown(box.field, { key: "ArrowDown" });
    fireEvent.keyDown(box.field, { key: "ArrowDown" });
    expect(box.chosen("Commands")).toBe("/modelChoose the model");
    fireEvent.keyDown(box.field, { key: "Enter" });
    expect([box.field.value, box.rows("Commands"), box.sent]).toEqual([
      "/model ",
      [],
      [],
    ]);
    box.type("/rel");
    fireEvent.keyDown(box.field, { key: "Tab" });
    expect(box.field.value).toBe("/reload ");
    fireEvent.keyDown(box.field, { key: "Enter" });
    expect(box.sent).toEqual(["/reload "]);
    box.done();
  });

  test("a click on a row completes it", () => {
    const box = menuing(false, "");
    box.type("/e");
    fireEvent.click(box.view.getByRole("option", { name: /effort/ }));
    expect(box.field.value).toBe("/effort ");
    box.done();
  });

  test("Esc closes the list for this query alone; another query opens it again; each change of the draft selects the first row", () => {
    const box = menuing(false, "");
    box.type("/");
    fireEvent.keyDown(box.field, { key: "ArrowDown" });
    fireEvent.keyDown(box.field, { key: "Escape" });
    expect(box.rows("Commands")).toEqual([]);
    box.type("/r");
    expect([box.rows("Commands").length, box.chosen("Commands")]).toEqual([
      4,
      "/reviewReview the branch",
    ]);
    fireEvent.keyDown(box.field, { key: "ArrowDown" });
    box.type("/re");
    expect(box.chosen("Commands")).toBe("/reviewReview the branch");
    box.done();
  });

  test("while the list is open its keys are its own: Enter does not send, ↑ walks no history, Tab queues nothing, and none of them, Esc too, reaches the window to stop the run or close a tray", () => {
    const box = menuing(true, "");
    box.type("/");
    fireEvent.keyDown(box.field, { key: "ArrowUp" });
    fireEvent.keyDown(box.field, { key: "ArrowDown" });
    fireEvent.keyDown(box.field, { key: "Enter" });
    box.type("/r");
    fireEvent.keyDown(box.field, { key: "Tab" });
    box.type("/");
    fireEvent.keyDown(box.field, { key: "Escape" });
    expect([box.sent, box.boxed, box.shell, box.field.value]).toEqual([
      [],
      [],
      [],
      "/",
    ]);
    fireEvent.keyDown(box.field, { key: "Escape" });
    expect(box.shell).toEqual(["Escape"]);
    box.done();
  });

  test("the list leaves a foot under its rows with nothing drawn in it", () => {
    const box = menuing(false, "");
    box.type("/");
    const foot = box.view.container.querySelector(
      "[data-menu] [data-menu-foot]",
    );
    expect([
      foot !== null,
      foot?.textContent,
      foot?.previousElementSibling?.getAttribute("role"),
    ]).toEqual([true, "", "listbox"]);
    box.done();
  });
});

describe("the @ menu over the box", () => {
  test("@ at a word's start lists the other Tendies, never the one typing; names that start with the query first; an @ inside a word opens nothing", () => {
    const box = menuing(false, "");
    box.type("ask @");
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry", "@sage", "@mossy"]);
    box.type("ask @mo");
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry", "@mossy"]);
    box.type("mail me@mo");
    expect(box.rows("Tendies")).toEqual([]);
    box.type("ask @fe");
    expect(box.rows("Tendies")).toEqual([]);
    box.type("ask @mo then");
    expect(box.rows("Tendies")).toEqual([]);
    box.done();
  });

  test("the IME keeps Enter while a multi-word mention matches", () => {
    const box = menuing(false, "");
    box.type("ask @moss ta");
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry"]);
    const untouched = fireEvent.keyDown(box.field, {
      key: "Enter",
      isComposing: true,
    });
    expect([untouched, box.field.value, box.sent]).toEqual([
      true,
      "ask @moss ta",
      [],
    ]);
    fireEvent.keyDown(box.field, { key: "Enter" });
    expect(box.field.value).toBe("ask @Moss Tayberry ");
    box.done();
  });

  test("a space keeps matching names open and Enter completes the whole query at the caret", () => {
    const box = menuing(false, "");
    box.type("ask @moss ");
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry"]);
    box.typeAt("ask @moss ta about it", "ask @moss ta".length);
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry"]);
    fireEvent.keyDown(box.field, { key: "Enter" });
    expect([box.field.value, box.field.selectionStart, box.sent]).toEqual([
      "ask @Moss Tayberry  about it",
      19,
      [],
    ]);
    box.done();
  });

  test("choosing a shorter name closes the menu even when a longer name starts with it", () => {
    const box = menuing(false, "", [{ id: "t-4", name: "Moss" }, ...TENDIES]);
    box.type("@Moss ");
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry"]);
    box.type("@Moss");
    fireEvent.keyDown(box.field, { key: "Tab" });
    expect([box.field.value, box.rows("Tendies")]).toEqual(["@Moss ", []]);
    box.type("@Moss T");
    expect(box.rows("Tendies")).toEqual([]);
    fireEvent.keyDown(box.field, { key: "Enter" });
    expect(box.sent).toEqual(["@Moss T"]);
    box.type("@Moss");
    box.type("@Moss ");
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry"]);
    box.done();
  });

  test("Enter puts @name and a space at the caret, a two-word name whole, and the words after it stay", () => {
    const box = menuing(false, "");
    box.typeAt("ask @mo about it", 7);
    expect(box.rows("Tendies")).toEqual(["@Moss Tayberry", "@mossy"]);
    fireEvent.keyDown(box.field, { key: "Enter" });
    expect([box.field.value, box.field.selectionStart, box.sent]).toEqual([
      "ask @Moss Tayberry  about it",
      19,
      [],
    ]);
    box.done();
  });

  test("↓ walks to the next Tendy, Tab completes it, and Esc closes the list for this query", () => {
    const box = menuing(false, "");
    box.type("@");
    fireEvent.keyDown(box.field, { key: "ArrowDown" });
    fireEvent.keyDown(box.field, { key: "Tab" });
    expect(box.field.value).toBe("@sage ");
    box.type("@s");
    fireEvent.keyDown(box.field, { key: "Escape" });
    expect(box.rows("Tendies")).toEqual([]);
    box.done();
  });
});

describe("the list of earlier messages /fork opens over the box", () => {
  const forking = (labels: readonly string[]) => {
    const chosen: string[] = [];
    const closed: string[] = [];
    const sent: string[] = [];
    const Held = () => {
      const [forks, setForks] = useState<Forks>({
        kind: "open",
        rows: labels.map((label, at) => ({
          key: `${at}`,
          label,
          choose: () => chosen.push(label),
        })),
        onClose: () => {
          closed.push("closed");
          setForks(FORKS_CLOSED);
        },
      });
      return (
        <Composer
          shared={null}
          platform="other"
          placeholder="Message…"
          to={null}
          draft=""
          onDraft={() => {}}
          working={false}
          route={NO_ROUTE}
          fallen={NOT_FALLEN}
          routing={{ open: false, drops: (press) => press, pick: () => {} }}
          routeRefusal={null}
          stop={NOT_STOPPING}
          carryOn={NO_CARRY_ON}
          commands={{ tend: TEND_COMMANDS, program: [], foot: null }}
          tendies={[]}
          own="t-own"
          onSend={() => sent.push("sent")}
          onBox={() => false}
          stash={[]}
          onRestore={() => {}}
          onDiscard={() => {}}
          onStop={() => {}}
          files={NO_FILES}
          onAttach={() => {}}
          onFiles={() => {}}
          onRemove={() => {}}
          cards={[]}
          onPutBack={() => {}}
          printLine={NO_PRINT_LINE}
          forks={forks}
          garden={{ name: "Moss", escStops: true }}
          talk={null}
        />
      );
    };
    const view = render(<Held />, { wrapper: Timed });
    const field = view.getByRole("textbox", {
      name: "Message",
    }) as HTMLTextAreaElement;
    const options = () => [
      ...(view
        .queryByRole("listbox", { name: "Fork from a message" })
        ?.querySelectorAll<HTMLElement>("[role=option]") ?? []),
    ];
    const selected = () =>
      options().find((one) => one.getAttribute("aria-selected") === "true")
        ?.textContent ?? null;
    return { view, field, chosen, closed, sent, options, selected };
  };

  test("is a list named Fork from a message, one row per message labelled by its words, the first selected", () => {
    const box = forking(["the newest words", "older words"]);
    expect([
      box.options().map((one) => one.textContent),
      box.selected(),
    ]).toEqual([["the newest words", "older words"], "the newest words"]);
  });

  test("↓ and ↑ move with wrap, Enter chooses and never sends, Escape closes", () => {
    const box = forking(["three", "two", "one"]);
    fireEvent.keyDown(box.field, { key: "ArrowUp" });
    const wrapped = box.selected();
    fireEvent.keyDown(box.field, { key: "ArrowDown" });
    fireEvent.keyDown(box.field, { key: "ArrowDown" });
    const moved = box.selected();
    fireEvent.keyDown(box.field, { key: "Enter" });
    fireEvent.keyDown(box.field, { key: "Escape" });
    expect([
      wrapped,
      moved,
      box.chosen,
      box.sent,
      box.closed,
      box.options(),
    ]).toEqual(["one", "two", ["two"], [], ["closed"], []]);
  });

  test("a row under the pointer is selected, and a click chooses it", () => {
    const box = forking(["three", "two", "one"]);
    fireEvent.pointerMove(box.options()[2]!);
    const hovered = box.selected();
    fireEvent.click(box.options()[1]!);
    expect([hovered, box.chosen]).toEqual(["one", ["two"]]);
  });
});

describe("the composer drawn with no window around it, as the seal bed draws it", () => {
  test("draws its box, and ⏎ sends", () => {
    const sent: string[] = [];
    const Bare = ({ children }: { readonly children: ReactNode }) => (
      <ScrollContext.Provider value={fakeScroll()}>
        <TimersContext.Provider value={manualClock(0)}>
          {children}
        </TimersContext.Provider>
      </ScrollContext.Provider>
    );
    const Held = () => {
      const [draft, setDraft] = useState("");
      return (
        <Composer
          shared={null}
          platform="mac"
          placeholder="Message…"
          to={null}
          draft={draft}
          onDraft={setDraft}
          working={false}
          route={NO_ROUTE}
          fallen={NOT_FALLEN}
          routing={{ open: false, drops: (press) => press, pick: () => {} }}
          routeRefusal={null}
          stop={NOT_STOPPING}
          carryOn={NO_CARRY_ON}
          commands={{ tend: [], program: [], foot: null }}
          tendies={[]}
          own="t-own"
          onSend={() => sent.push(draft)}
          onBox={() => false}
          stash={[]}
          onRestore={() => {}}
          onDiscard={() => {}}
          onStop={null}
          files={NO_FILES}
          onAttach={() => {}}
          onFiles={() => {}}
          onRemove={() => {}}
          cards={[]}
          onPutBack={() => {}}
          printLine={NO_PRINT_LINE}
          forks={FORKS_CLOSED}
          garden={{ name: "Moss", escStops: true }}
          talk={null}
        />
      );
    };
    const view = render(<Held />, { wrapper: Bare });
    const field = view.getByRole("textbox", { name: "Message" });
    fireEvent.change(field, { target: { value: "dust the shelf" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(sent).toEqual(["dust the shelf"]);
  });
});

describe("a shared draft in the box", () => {
  const sharing = (busy: boolean) => {
    const pressed: string[] = [];
    const shared = {
      id: "share-1",
      text: "a link to keep",
      files: [],
      busy,
      status: null,
      failure: null,
      delivered: false,
      edit: () => {},
      remove: () => {},
      send: () => pressed.push("send"),
      discard: () => pressed.push("discard"),
      later: () => pressed.push("later"),
    };
    const view = render(
      <Composer
        shared={shared}
        platform="other"
        placeholder="Message…"
        to={null}
        draft=""
        onDraft={() => {}}
        working={false}
        route={NO_ROUTE}
        fallen={NOT_FALLEN}
        routing={{ open: false, drops: (press) => press, pick: () => {} }}
        routeRefusal={null}
        stop={NOT_STOPPING}
        carryOn={NO_CARRY_ON}
        commands={{ tend: [], program: [], foot: null }}
        tendies={[]}
        own="t-own"
        onSend={() => {}}
        onBox={() => false}
        stash={[]}
        onRestore={() => {}}
        onDiscard={() => {}}
        onStop={null}
        files={NO_FILES}
        onAttach={null}
        onFiles={null}
        onRemove={() => {}}
        cards={[]}
        onPutBack={() => {}}
        printLine={NO_PRINT_LINE}
        forks={FORKS_CLOSED}
        garden={{ name: "Moss", escStops: true }}
        talk={null}
      />,
      { wrapper: Timed },
    );
    return { view, pressed };
  };

  test("Later and Discard say their words beside their glyphs, a finger's height on touch, keep the draft in the box, and each does its own job", () => {
    const { view, pressed } = sharing(false);
    const later = view.getByRole("button", { name: "Later" });
    const discard = view.getByRole("button", { name: "Discard" });
    fireEvent.click(later);
    fireEvent.click(discard);
    expect([
      later.textContent,
      discard.textContent,
      [later, discard].map(
        (press) =>
          press.querySelector("svg") !== null &&
          press.classList.contains("touch:min-h-11"),
      ),
      (view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement)
        .value,
      pressed,
    ]).toEqual([
      "Later",
      "Discard",
      [true, true],
      "a link to keep",
      ["later", "discard"],
    ]);
  });

  test("while the draft is busy, Later and Discard stay in place but do nothing", () => {
    const { view, pressed } = sharing(true);
    const presses = ["Later", "Discard"].map((name) =>
      view.getByRole("button", { name }),
    );
    presses.forEach((press) => fireEvent.click(press));
    expect([
      presses.map((press) => press.getAttribute("aria-disabled")),
      pressed,
    ]).toEqual([["true", "true"], []]);
  });
});

describe("the talk press", () => {
  test("with no ear to listen through there is no talk press", () => {
    const { view } = composing(false);
    expect(view.queryByRole("button", { name: TALK })).toBeNull();
  });

  test("a glyph beside send that starts listening, and while listening reads stop listening and stands pressed", () => {
    const pressed: string[] = [];
    const idle = composing(
      false,
      NO_ROUTE,
      NOT_STOPPING,
      NO_FILES,
      NO_PRINT_LINE,
      NOT_FALLEN,
      null,
      { listening: false, onPress: () => pressed.push("talk") },
    );
    const talk = idle.view.getByRole("button", { name: TALK });
    fireEvent.click(talk);
    expect([
      talk.querySelector('[data-glyph="mic"]') !== null,
      talk.getAttribute("aria-current"),
      pressed,
    ]).toEqual([true, null, ["talk"]]);
    cleanup();
    const listening = composing(
      false,
      NO_ROUTE,
      NOT_STOPPING,
      NO_FILES,
      NO_PRINT_LINE,
      NOT_FALLEN,
      null,
      { listening: true, onPress: () => pressed.push("stop") },
    );
    const stop = listening.view.getByRole("button", { name: STOP_LISTENING });
    fireEvent.click(stop);
    expect([stop.getAttribute("aria-current"), pressed]).toEqual([
      "page",
      ["talk", "stop"],
    ]);
  });
});
