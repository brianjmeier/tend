import { beforeAll, expect, test as browserTest } from "bun:test";

import {
  builtPage,
  onPage,
  WINDOW,
  type AppPage,
  type Held,
} from "../../../../test-support/app-page";

let page: AppPage;
beforeAll(async () => {
  page = await builtPage("./board-page.tsx");
});

const PHONE: Held = { width: 390, height: 844, mobile: true };

const COPIES = ["upper", "middle", "lower"] as const;
type Copy = (typeof COPIES)[number];

const READING = `Text("${"The path along the cliff is closed at high tide. ".repeat(8).trim()}")`;
const boardOf = (ask: string) =>
  [
    `root = Stack("stack", [Conversation("Talk", [asks, ${COPIES.join(", ")}])])`,
    'asks = Asks("own")',
    ...COPIES.map(
      (copy) => `${copy} = Card([${READING}, Decision("${ask}", [])])`,
    ),
  ].join("\n");

const OWN = '[data-aside="own"]';
const OUT = '[data-aside="out"]';
const OPTION = "[data-option]";
const BOARD_LINE = "[data-board-line]";
const FIELD = "[data-aside-words]";

const partOf = (copy: Copy, question: number, part: string) =>
  `document.querySelector('[data-note=${copy}] [data-question="${question}"] ${part}')`;

const answering = (view: Bun.WebView, { height, mobile }: Held) => {
  const goes = async (...presses: readonly string[]) => {
    for (const press of presses) {
      await view.evaluate(`board.ready('${press}')`);
      await view.evaluate(`board.press('${press}')`);
    }
  };
  const drawn = () => view.evaluate(`board.ready('[data-note=lower] ${OWN}')`);
  const opens = async () => {
    if (mobile) await goes('[data-talk="t-moss"]', BOARD_LINE);
    await drawn();
  };
  const leavesAndReturns = async () => {
    await goes(
      ...(mobile
        ? ["[data-board-close] button", BOARD_LINE]
        : ['[data-tab-id="home"]', '[data-tab-id="tendy:t-moss"]']),
    );
    await drawn();
  };
  const topOf = async (part: string) =>
    (await view.evaluate(`${part}.getBoundingClientRect().top`)) as number;
  const bring = async (part: string) => {
    const by = (await topOf(part)) - (mobile ? height * 0.3 : 160);
    if (mobile)
      await view.evaluate(
        `document.querySelector("[data-board-page]").scrollTop += ${by}`,
      );
    else
      await view.cdp("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: 700,
        y: 400,
        deltaX: 0,
        deltaY: by,
      });
    await view.evaluate("board.frames(2)");
  };
  const moved = async (part: string, act: () => Promise<unknown>) => {
    const place = () =>
      view.evaluate(`[
      ${part}.closest("[data-board-column]").style.transform,
      ${part}.closest("[data-board-page]").scrollTop,
      window.scrollY,
    ]`);
    const before = await place();
    await view.evaluate(`board.follow(${part})`);
    await act();
    const distance = (await view.evaluate("board.followed()")) as number;
    expect(await place()).toEqual(before);
    return distance;
  };
  const tapAt = async (part: string) => {
    await bring(part);
    const { x, y } = (await view.evaluate(
      `(({ left, top, width }) => ({ x: left + width / 2, y: top + 12 }))(${part}.getBoundingClientRect())`,
    )) as { x: number; y: number };
    return async () => {
      if (mobile) {
        await view.cdp("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y, id: 1 }],
        });
        await view.cdp("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
      } else
        for (const type of ["mousePressed", "mouseReleased"])
          await view.cdp("Input.dispatchMouseEvent", {
            type,
            x,
            y,
            button: "left",
            clickCount: 1,
          });
    };
  };
  const press = async (copy: Copy, question: number, choice: string) => {
    const part = partOf(copy, question, choice);
    return moved(part, await tapAt(part));
  };
  const write = (part: string, lines: readonly string[]) =>
    moved(part, async () => {
      for (const line of lines)
        await view.cdp("Input.insertText", { text: line });
    });
  const type = (copy: Copy, question: number, lines: readonly string[]) =>
    write(partOf(copy, question, FIELD), lines);
  const proposal = async () => {
    if (mobile) await goes('[data-talk="t-moss"]', BOARD_LINE);
    const button = '[data-note=lower] [aria-label="Add words"]';
    await view.evaluate(`board.ready('${button}')`);
    const pressAdd = await tapAt(`document.querySelector('${button}')`);
    await pressAdd();
    await view.evaluate(`board.ready('[data-note=lower] textarea')`);
    const field = `document.querySelector('[data-note=lower] textarea')`;
    expect(await view.evaluate(`${field} === document.activeElement`)).toBe(
      true,
    );
    return write(field, LINES);
  };
  return { opens, leavesAndReturns, press, type, proposal };
};

const LINES = ["One\n", "two\n", "three\n", "four\n", "five"];
const STILL_PX = 0.5;

for (const [name, held] of [
  ["the window", WINDOW],
  ["a phone's board", PHONE],
] as const) {
  browserTest(
    `on ${name}, typing on a lower settings proposal leaves its editor in place and the shared words readable above`,
    () =>
      onPage(page, boardOf("ask-proposal"), held, async (view) => {
        const moved = await answering(view, held).proposal();
        const words = `document.querySelector('[data-note=upper] [data-shared-answer]')`;
        expect(await view.evaluate(`${words}.innerText`)).toBe(LINES.join(""));
        expect(
          await view.evaluate(`(() => {
          const note = ${words};
          note.scrollTop = note.scrollHeight;
          return note.clientWidth > 0 && note.clientHeight > 0 && note.scrollTop > 0 && note.scrollTop + note.clientHeight >= note.scrollHeight - 1;
        })()`),
        ).toBe(true);
        expect(moved).toBeLessThanOrEqual(STILL_PX);
      }),
  );
  browserTest(
    `on ${name}, a passive shared answer can be read to its end without moving the pressed copy`,
    () =>
      onPage(page, boardOf("ask-two"), held, async (view) => {
        const { opens, press, type } = answering(view, held);
        await opens();
        await press("lower", 0, OWN);
        const moves = await type("lower", 0, LINES);
        const radio = partOf("upper", 0, OWN);
        const words = `${radio}.querySelector('[data-shared-answer]')`;
        expect(
          await view.evaluate(`${radio}.getAttribute('aria-label')`),
        ).toContain(LINES.join(""));
        expect(
          await view.evaluate(`${words}.scrollHeight > ${words}.clientHeight`),
        ).toBe(true);
        await view.evaluate(`${radio}.focus()`);
        await view.cdp("Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "End",
          code: "End",
        });
        await view.cdp("Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "End",
          code: "End",
        });
        expect(
          await view.evaluate(
            `${words}.scrollTop + ${words}.clientHeight >= ${words}.scrollHeight - 1`,
          ),
        ).toBe(true);
        if (held.mobile) {
          await view.evaluate(`${words}.scrollTop = 0`);
          const point = (await view.evaluate(
            `(({left, top, width, height}) => ({x: left + width / 2, y: top + height / 2}))(${words}.getBoundingClientRect())`,
          )) as { x: number; y: number };
          await view.cdp("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ ...point, id: 1 }],
          });
          await view.cdp("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: [{ x: point.x, y: point.y - 100, id: 1 }],
          });
          await view.cdp("Input.dispatchTouchEvent", {
            type: "touchEnd",
            touchPoints: [],
          });
          expect(await view.evaluate(`${words}.scrollTop > 0`)).toBe(true);
          expect(
            await view.evaluate(`${partOf("upper", 0, FIELD)} === null`),
          ).toBe(true);
        }
        expect(moves).toBeLessThanOrEqual(STILL_PX);
      }),
  );
  for (const copy of COPIES)
    browserTest(
      `on ${name}, pressing and typing on the ${copy} copy keeps the control in place in every frame`,
      () =>
        onPage(page, boardOf("ask-two"), held, async (view) => {
          const { opens, press, type } = answering(view, held);
          await opens();
          const moves = [await press(copy, 0, OWN)];
          const field = partOf(copy, 0, FIELD);
          expect(
            await view.evaluate(`document.activeElement === ${field}`),
          ).toBe(true);
          moves.push(await type(copy, 0, LINES));
          expect(await view.evaluate(`${field}.value`)).toBe(LINES.join(""));
          const other = copy === "upper" ? "middle" : "upper";
          expect(
            await view.evaluate(`${partOf(other, 0, OWN)}.innerText`),
          ).toContain("One");
          for (const [at, choice] of [
            [1, OPTION],
            [1, OUT],
            [0, OPTION],
          ] as const) {
            moves.push(await press(copy, at, choice));
            expect(
              await view.evaluate(
                `${partOf(copy, at, choice)}.getAttribute("aria-checked")`,
              ),
            ).toBe("true");
          }
          expect(Math.max(...moves)).toBeLessThanOrEqual(STILL_PX);
        }),
    );

  browserTest(
    `on ${name}, words kept from before are on every copy, and writing on in one moves nothing there`,
    () =>
      onPage(page, boardOf("ask-cap"), held, async (view) => {
        const { opens, leavesAndReturns, press, type } = answering(view, held);
        await opens();
        const heights = () =>
          view.evaluate(
            `[...document.querySelectorAll("[data-note]")].map((card) => card.offsetHeight)`,
          );
        const before = await heights();
        await press("lower", 0, OWN);
        expect(((await heights()) as number[]).slice(0, 2)).toEqual(
          (before as number[]).slice(0, 2),
        );
        expect(
          await view.evaluate(
            `[...document.querySelectorAll("[data-note] [data-kit-card]")].every(card => card.scrollHeight <= card.clientHeight + 1)`,
          ),
        ).toBe(true);
        await type("lower", 0, LINES);
        await leavesAndReturns();
        const words = `[...document.querySelectorAll("[data-note] ${FIELD}")].map((field) => field.value.split("\\n").length)`;
        const kept = await view.evaluate(words);
        const moves = [
          await press("lower", 0, FIELD),
          await type("lower", 0, ["\nsix", "\nseven"]),
        ];
        expect([
          kept,
          moves.filter((by) => by > STILL_PX),
          await view.evaluate(words),
        ]).toEqual([[5, 5, 5], [], [7]]);
      }),
  );
}
