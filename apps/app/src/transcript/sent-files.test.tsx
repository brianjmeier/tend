import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";

import {
  longMessageFile,
  type FileFacts,
} from "../../../../packages/protocol/src/index";
import { WordsContext, type Words } from "./markdown";
import { PersonWords, type Carried, type SlotShown } from "./rows";
import { NO_TENDY_REFS } from "./tendy-refs";
import type { Caption } from "./turns";

afterEach(cleanup);

const WORDS: Words = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

const AGENDA: FileFacts = {
  name: "Team agenda.pdf",
  mimeType: "application/pdf",
  sizeBytes: 512 * 1024,
};
const PLAN: FileFacts = {
  name: "Floor plan.png",
  mimeType: "image/png",
  sizeBytes: 2.1 * 1024 * 1024,
};

const onItsWay = (
  file: FileFacts,
  part: number,
  stalled: { readonly why: string; readonly words: string } | null,
): SlotShown => ({
  ...file,
  key: file.name,
  state: { kind: "attaching", part, stalled },
});
const attached = (file: FileFacts): SlotShown => ({
  ...file,
  key: file.name,
  state: { kind: "attached" },
});
const slots = (...held: readonly SlotShown[]): Carried => ({
  kind: "slots",
  slots: held,
});

const nothing = () => {};
const SENDING: Caption = { kind: "sending" };
const ATTACHING: Caption = { kind: "attaching", onTakeBack: nothing };
const DOWN = {
  why: "The computer is not answering",
  words: "Waiting for the connection to devbox",
};
const RETRYING: Caption = {
  kind: "retrying",
  holdup: DOWN,
  onTakeBack: nothing,
};
const PAUSED: Caption = {
  kind: "paused",
  onResume: nothing,
  onTakeBack: nothing,
};
const notDelivered = (unconfirmed: boolean): Caption => ({
  kind: "failed",
  why: "The link to devbox closed.",
  unconfirmed,
  onRetry: nothing,
  onTakeBack: nothing,
  onDelete: null,
});

const drawn = (words: string, carried: Carried, caption: Caption) => (
  <WordsContext.Provider value={WORDS}>
    <PersonWords
      words={words}
      caption={caption}
      carried={carried}
      pointed={[]}
      edit={null}
    />
  </WordsContext.Provider>
);
const sent = (words: string, carried: Carried, caption: Caption) =>
  render(drawn(words, carried, caption)).container;

type Step = readonly [Carried, Caption];

/** What a screen reader is told, in order, while one message goes through these steps. */
const heardOver = (steps: readonly Step[]): readonly string[] => {
  const view = render(<div />);
  const heard: string[] = [];
  let before: readonly string[] = [];
  for (const [carried, caption] of steps) {
    view.rerender(drawn("", carried, caption));
    const now = [...view.container.querySelectorAll("[role=status]")].map(
      (one) => one.textContent ?? "",
    );
    heard.push(...now.filter((words) => !before.includes(words)));
    before = now;
  }
  return heard;
};

const saysIn = (one: Element) =>
  one.querySelector("[role=status]")?.textContent ?? null;
const filesIn = (root: HTMLElement) =>
  [...root.querySelectorAll("[data-file]")].map((one) => [
    one.getAttribute("data-file"),
    one.querySelector("[title]")?.textContent,
    one.querySelector("[data-file-facts]")?.textContent,
    saysIn(one),
  ]);
/** How far each half of the ring is turned into view, in degrees. */
const turnsIn = (root: HTMLElement) =>
  [...root.querySelectorAll<SVGPathElement>("[role=progressbar] path")].map(
    (half) => half.style.transform,
  );
const pressesIn = (root: HTMLElement) =>
  within(root)
    .queryAllByRole("button")
    .map((one) => one.textContent);
const loads = (root: HTMLElement) =>
  root.querySelector("[data-loader]") !== null;

describe("a sent file says how it stands", () => {
  test.each([
    [
      "on its way",
      slots(onItsWay(AGENDA, 50, null)),
      ATTACHING,
      [
        [
          "going",
          "Team agenda.pdf",
          "50% of 512 KB",
          "Sending Team agenda.pdf",
        ],
      ],
      ["Take back"],
    ],
    [
      "held up by the connection to a machine",
      slots(onItsWay(AGENDA, 50, DOWN)),
      RETRYING,
      [
        [
          "waits",
          "Team agenda.pdf",
          DOWN.words,
          `Team agenda.pdf: ${DOWN.words}`,
        ],
      ],
      ["Take back"],
    ],
    [
      "paused",
      slots(onItsWay(AGENDA, 50, DOWN)),
      PAUSED,
      [
        [
          "paused",
          "Team agenda.pdf",
          "Paused at 50%",
          "Team agenda.pdf: Paused at 50%",
        ],
      ],
      ["Resume", "Take back"],
    ],
    [
      "one of several still on its way",
      slots(attached(AGENDA), onItsWay(PLAN, 20, null)),
      ATTACHING,
      [
        ["here", "Team agenda.pdf", "512 KB", null],
        ["going", "Floor plan.png", "20% of 2.1 MB", "Sending Floor plan.png"],
      ],
      ["Take back"],
    ],
    [
      "not delivered",
      slots(attached(AGENDA), onItsWay(PLAN, 20, null)),
      notDelivered(false),
      [
        ["failed", "Team agenda.pdf", "Not delivered", null],
        ["failed", "Floor plan.png", "Not delivered", null],
      ],
      ["Retry", "Take back"],
    ],
    [
      "maybe delivered",
      slots(attached(AGENDA)),
      notDelivered(true),
      [["failed", "Team agenda.pdf", "Delivery unconfirmed", null]],
      ["Retry", "Take back"],
    ],
  ] as const)("%s", (_, carried, caption, files, presses) => {
    const root = sent("Can you check this?", carried, caption);
    expect(filesIn(root)).toEqual(files.map((one) => [...one]));
    expect(pressesIn(root)).toEqual([...presses]);
    expect(loads(root)).toBe(false);
  });

  test("a screen reader hears whose progress it is, how far it is, and why it waits", () => {
    const root = sent("", slots(onItsWay(AGENDA, 50, DOWN)), RETRYING);
    const ring = within(root).getByRole("progressbar", {
      name: "Sending Team agenda.pdf",
    });
    const waits = within(root).getByRole("status");
    expect([
      ring.getAttribute("aria-valuenow"),
      ring.getAttribute("aria-valuetext"),
      waits.textContent,
      waits.getAttribute("title"),
    ]).toEqual(["50", DOWN.words, `Team agenda.pdf: ${DOWN.words}`, DOWN.why]);
  });

  test.each([
    [0, 0, 0],
    [20, 72, 0],
    [50, 180, 0],
    [75, 180, 90],
    [100, 180, 180],
  ])("at %d%% the ring is filled that far", (part, right, left) => {
    const root = sent("", slots(onItsWay(AGENDA, part, null)), ATTACHING);
    expect(turnsIn(root)).toEqual([
      `rotate(${right}deg)`,
      `rotate(${left}deg)`,
    ]);
  });

  test("an arrived file is drawn the same before and after its message is sent", () => {
    const filesOf = (carried: Carried, caption: Caption) =>
      sent("", carried, caption).querySelector("[data-carried-files]")
        ?.outerHTML;
    const before = filesOf(slots(attached(AGENDA), attached(PLAN)), SENDING);
    expect(before).toBeDefined();
    expect(before).toBe(
      filesOf({ kind: "sent", files: [AGENDA, PLAN] }, { kind: "none" }),
    );
  });
});

describe("what a screen reader is told while files are on their way", () => {
  const going = (part: number): Step => [
    slots(onItsWay(AGENDA, part, null)),
    ATTACHING,
  ];
  const stalled = (part: number): Step => [
    slots(onItsWay(AGENDA, part, DOWN)),
    RETRYING,
  ];
  const lost: Step = [slots(onItsWay(AGENDA, 50, DOWN)), notDelivered(false)];
  const SAYS_SENDING = "Sending Team agenda.pdf";
  const SAYS_WAITING = `Team agenda.pdf: ${DOWN.words}`;

  test("an upload that stalls and goes on over and over is announced once, and its hold-up once", () => {
    const steps = [10, 20, 30, 40, 50].flatMap((part) => [
      going(part),
      stalled(part),
    ]);
    expect(heardOver(steps)).toEqual([SAYS_SENDING, SAYS_WAITING]);
  });

  test("a second try says again that it is sent, held up and not delivered", () => {
    const attempt = [going(0), stalled(50), lost];
    const said = [SAYS_SENDING, SAYS_WAITING, "Not delivered"];
    expect(heardOver([...attempt, ...attempt])).toEqual([...said, ...said]);
  });

  test("files that are not delivered together are announced once, by their message", () => {
    const both = slots(onItsWay(AGENDA, 50, null), onItsWay(PLAN, 50, null));
    expect(heardOver([[both, notDelivered(false)]])).toEqual(["Not delivered"]);
  });

  test("a file that did not attach is named", () => {
    const refused: Step = [
      slots(attached(PLAN), { ...attached(AGENDA), state: { kind: "failed" } }),
      {
        kind: "unattached",
        why: "No room.",
        onRetry: nothing,
        onWithout: nothing,
        onTakeBack: nothing,
        onDelete: null,
      },
    ];
    expect(heardOver([refused])).toEqual(["Team agenda.pdf: Not attached"]);
  });
});

describe("a message no file speaks for", () => {
  test("shows Tend's loader while it is sent, and nothing once it is", () => {
    expect(loads(sent("hello", slots(), SENDING))).toBe(true);
    expect(loads(sent("hello", slots(attached(AGENDA)), SENDING))).toBe(true);
    expect(loads(sent("hello", slots(), { kind: "none" }))).toBe(false);
  });

  test("shows the loader beside what it waits for, with why and Take back", () => {
    for (const carried of [slots(), slots(attached(AGENDA))]) {
      const root = sent("hello", carried, RETRYING);
      const mark = within(root).getByRole("status", { name: "Sending" });
      expect([
        loads(mark),
        mark.getAttribute("title"),
        within(root).getByText(DOWN.words) !== null,
        pressesIn(root),
      ]).toEqual([true, DOWN.why, true, ["Take back"]]);
      cleanup();
    }
  });

  test("says it is paused, with Resume", () => {
    const root = sent("hello", slots(), PAUSED);
    expect([
      within(root).getByRole("status").textContent,
      pressesIn(root),
    ]).toEqual(["Paused", ["Resume", "Take back"]]);
  });

  test("a long message, whose own file is hidden, still shows that it is on its way or not delivered", () => {
    const file = longMessageFile("x", "abc");
    const carried = slots(
      onItsWay(
        { name: file.name, mimeType: "text/plain", sizeBytes: 9 },
        10,
        null,
      ),
    );
    const going = sent(file.words, carried, ATTACHING);
    expect([filesIn(going), loads(going)]).toEqual([[], true]);
    cleanup();
    const failed = sent(file.words, carried, notDelivered(false));
    expect(filesIn(failed)).toEqual([]);
    expect(within(failed).getByRole("status").textContent).toBe(
      "Not delivered",
    );
  });
});
