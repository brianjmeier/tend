import { beforeAll, expect, test as browserTest } from "bun:test";
import { builtPage, onPage, type AppPage } from "../../test-support/app-page";

let page: AppPage;
beforeAll(async () => {
  page = await builtPage("./phone-page.tsx");
});
const phone = (
  run: (view: Bun.WebView) => Promise<void>,
  width = 390,
  height = 844,
  engine: (css: string) => string = (css) => css,
  touch = true,
) =>
  onPage(
    { ...page, css: engine(page.css) },
    "",
    { width, height, mobile: touch },
    async (view) => {
      expect(await view.evaluate("[innerWidth, innerHeight]")).toEqual([
        width,
        height,
      ]);
      await run(view);
    },
  );

browserTest(
  "a phone board reopens at the same place as its cards grow, until you scroll elsewhere",
  () =>
    phone(async (view) => {
      expect(await view.evaluate("phone.boardPlaces()")).toEqual([
        900, 900, 900, 900, 360,
      ]);
    }),
);

const finger = (view: Bun.WebView) => {
  const touch = (type: string, x: number, y: number) =>
    view.cdp("Input.dispatchTouchEvent", {
      type,
      touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
    });
  const painted = () =>
    view.evaluate(
      "(async () => { await phone.frame(); await phone.frame() })()",
    );
  const pull = async (x: number, y: number, across: number, down = 0) => {
    await touch("touchStart", x, y);
    for (let step = 1; step <= 4; step++)
      await touch("touchMove", x + (across * step) / 4, y + (down * step) / 4);
    await painted();
  };
  const lift = async () => {
    await touch("touchEnd", 0, 0);
    await painted();
  };
  const tap = async (selector: string) => {
    const point = (await view.evaluate(
      `phone.point(${JSON.stringify(selector)})`,
    )) as { x: number; y: number } | null;
    if (!point) throw new Error(`No reachable ${selector}`);
    await touch("touchStart", point.x, point.y);
    await lift();
  };
  return { pull, lift, tap };
};

const openColumns = async (view: Bun.WebView) =>
  Number(
    await view.evaluate(`(async () => {
      phone.columns();
      await phone.press("[data-home-bar]");
      await phone.press("[data-board-line]");
      await phone.ready("[data-board-sheet] [data-columns]");
      window.row = document.querySelector("[data-board-sheet] [data-columns]");
      window.sheet = row.closest("[data-board-page]");
      window.review = () => row.querySelector('[data-group="Review"]');
      window.centered = () => {
        const offset = review().getBoundingClientRect().left - row.getBoundingClientRect().left;
        return Math.abs(offset - (row.clientWidth - review().offsetWidth) / 2) < 2;
      };
      row.scrollIntoView({block:"center"});
      await phone.frame();
      return Math.round(row.getBoundingClientRect().top + 30);
    })()`),
  );

browserTest(
  "phone board columns snap one at a time and the selected column survives a refresh with its cards tappable",
  () =>
    phone(async (view) => {
      const y = await openColumns(view);
      expect(
        await view.evaluate(
          `row.scrollWidth > row.clientWidth && row.querySelector('[data-waits]') === null`,
        ),
      ).toBe(true);
      const { pull, lift, tap } = finger(view);
      await pull(302, y, -218);
      await lift();
      await view.evaluate("phone.until(centered)");
      await view.evaluate(`(async () => {
        phone.columns(true);
        await phone.until(() => review().textContent.includes("Rechecked"));
        await phone.frame();
      })()`);
      expect(await view.evaluate("centered()")).toBe(true);
      await tap('[data-board-sheet] [data-group="Review"] button');
      await view.evaluate("phone.ready('[data-page-of=t-moss]')");
      expect(await view.evaluate("phone.state().page")).toBe("t-moss");
    }),
);

browserTest(
  "on a narrow phone the last column fits and a vertical drag on it scrolls the board",
  () =>
    phone(async (view) => {
      const y = await openColumns(view);
      const { pull, lift } = finger(view);
      const slide = async () => {
        await pull(258, y, -199);
        await lift();
      };
      await slide();
      await view.evaluate("phone.until(centered)");
      await slide();
      await view.evaluate(
        "phone.until(() => row.scrollLeft + row.clientWidth >= row.scrollWidth - 1)",
      );
      expect(
        await view.evaluate(`(() => {
      const done = row.querySelector('[data-group="Done"]').getBoundingClientRect();
      return done.left >= 0 && done.right <= innerWidth && sheet.scrollWidth === sheet.clientWidth;
    })()`),
      ).toBe(true);
      const before = Number(await view.evaluate("sheet.scrollTop"));
      await pull(160, y, 0, -115);
      await lift();
      expect(Number(await view.evaluate("sheet.scrollTop"))).toBeGreaterThan(
        before,
      );
    }, 320),
);

browserTest(
  "the question covers Home without replacing it, and closing it restores the same navigable panel",
  () =>
    phone(async (view) => {
      await view.evaluate(`(async () => {
        await phone.homeBoard();
        window.homePanel = document.querySelector('[data-board-sheet] [role=tabpanel][aria-label=Home]');
        window.homeState = () => ({
          same: document.querySelector('[data-board-sheet] [role=tabpanel][aria-label=Home]') === homePanel,
          accessible: homePanel.closest('[aria-hidden=true], [inert], [hidden]') === null,
          announcements: homePanel.querySelectorAll('[data-ran][aria-live]').length,
        });
        document.querySelector('[data-board-sheet] [data-need-from="t-tidal-wren"]').scrollIntoView({block: 'center'});
        await phone.frame();
      })()`);
      const home = { same: true, accessible: true, announcements: 0 };
      expect(await view.evaluate("homeState()")).toEqual(home);
      const { tap } = finger(view);
      await tap('[data-board-sheet] [data-need-from="t-tidal-wren"]');
      await view.evaluate(
        "phone.ready('[data-question-sheet] [data-answering]')",
      );
      expect(await view.evaluate("homeState()")).toEqual({
        ...home,
        accessible: false,
      });
      expect(
        await view.evaluate(
          `document.querySelector('[data-question-sheet]').getAttribute('aria-modal')`,
        ),
      ).toBe("true");
      await tap("[data-question-sheet] [data-option=B]");
      expect(
        await view.evaluate(
          `document.querySelector('[data-question-sheet] [data-option=B]').getAttribute('aria-checked')`,
        ),
      ).toBe("true");
      await tap("[data-question-sheet] button[aria-label=Close]");
      await view.evaluate(
        "phone.until(() => !document.querySelector('[data-question-sheet]'))",
      );
      expect(await view.evaluate("homeState()")).toEqual(home);
      await view.evaluate(
        `phone.press('[data-board-sheet] [data-plots] button[aria-label=Moss]')`,
      );
      await view.evaluate("phone.ready('[data-page-of=t-moss]')");
      expect(await view.evaluate("phone.state().page")).toBe("t-moss");
    }),
);

for (const [from, by] of [
  [8, 212],
  [72, 220],
] as const) {
  browserTest(
    `a ${from === 8 ? "back" : "page-turn"} swipe over the program picker moves neither the picker nor the conversation`,
    () =>
      phone(async (view) => {
        await view.evaluate("phone.picker()");
        expect(
          await view.evaluate(
            `!!document.elementFromPoint(${from}, 650)?.closest('[role=dialog]')`,
          ),
        ).toBe(true);
        const { pull, lift } = finger(view);
        await pull(from, 650, by);
        const left = await view.evaluate(
          `document.querySelector('[data-page-of="t-moss"]').getBoundingClientRect().left`,
        );
        await lift();
        expect([left, await view.evaluate("phone.state()")]).toEqual([
          0,
          { page: "t-moss", picker: true, find: false },
        ]);
      }),
  );
}

browserTest(
  "a swipe from the edge over Find results goes back to the list",
  () =>
    phone(async (view) => {
      await view.evaluate("phone.finding()");
      await view.cdp("Input.insertText", { text: "li" });
      await view.evaluate(`phone.ready('[data-found] [role=option]')`);
      const { pull, lift } = finger(view);
      await pull(12, 130, 212);
      const held = await view.evaluate(
        `Math.round(document.querySelector('[data-finding]').getBoundingClientRect().left)`,
      );
      await lift();
      expect([held, await view.evaluate("phone.state()")]).toEqual([
        212,
        { page: null, picker: false, find: false },
      ]);
    }),
);

browserTest("an edge drag keeps the width of the transcript", () =>
  phone(async (view) => {
    await view.evaluate("phone.talk()");
    const width = () =>
      view.evaluate(`document.querySelector('[data-transcript]').clientWidth`);
    await view.evaluate(
      `document.querySelector('[data-transcript]').scrollTop = 160`,
    );
    const before = await width();
    const { pull, lift } = finger(view);
    await pull(8, 320, 36);
    expect(
      await view.evaluate(
        `document.querySelector('[data-transcript]').getBoundingClientRect().left`,
      ),
    ).toBe(36);
    const held = await width();
    await lift();
    expect([held, await view.evaluate("phone.state().page")]).toEqual([
      before,
      "t-moss",
    ]);
  }),
);

browserTest("Find's hint fits a narrow phone", () =>
  phone(async (view) => {
    await view.evaluate("phone.finding()");
    expect(await view.evaluate("phone.hintFits()")).toBe(true);
  }, 320),
);

browserTest(
  "vertical drags scroll the transcript and horizontal drags scroll wide code and tables without changing pages",
  () =>
    phone(async (view) => {
      await view.evaluate("phone.talk()");
      const { pull, lift } = finger(view);
      const page = () => view.evaluate("phone.state().page");
      const moves = [];
      for (const selector of ["pre", "table"]) {
        const y = await view.evaluate(`(async () => {
      const part = document.querySelector('[data-transcript] ${selector}');
      const box = part.closest('[data-scroll-x]');
      box.scrollIntoView({block:'center'});
      await phone.frame();
      const r = box.getBoundingClientRect();
      return Math.round(r.top + r.height / 2);
    })()`);
        await pull(300, Number(y), -210);
        await lift();
        moves.push(
          await view.evaluate(
            `document.querySelector('[data-transcript] ${selector}').closest('[data-scroll-x]').scrollLeft > 0`,
          ),
          await page(),
        );
      }
      await view.evaluate(
        `document.querySelector('[data-transcript]').scrollTop = 0`,
      );
      await pull(8, 540, 0, -160);
      await lift();
      moves.push(
        await view.evaluate(
          `document.querySelector('[data-transcript]').scrollTop > 0`,
        ),
        await page(),
      );
      expect(moves).toEqual([true, "t-moss", true, "t-moss", true, "t-moss"]);
    }),
);

browserTest(
  "a swipe inside a conversation turns to its neighbour and the edge returns to the list",
  () =>
    phone(async (view) => {
      await view.evaluate("phone.talk()");
      await view.evaluate(
        `document.querySelector('[data-transcript]').scrollTop = 0`,
      );
      const { pull, lift } = finger(view);
      await pull(80, 320, 215);
      await lift();
      const neighbour = await view.evaluate("phone.state().page");
      await pull(310, 320, -215);
      await lift();
      const returned = await view.evaluate("phone.state().page");
      await pull(8, 320, 212);
      await lift();
      expect([
        neighbour,
        returned,
        await view.evaluate("phone.state().page"),
      ]).toEqual(["t-calm-moth", "t-moss", null]);
    }),
);

browserTest(
  "Back leaves the drawing, then its board, then the conversation",
  () =>
    phone(async (view) => {
      await view.evaluate(`(async () => {
    await phone.talk();
    await phone.press('[data-board-line]');
    await phone.press('[data-drawing-room] button[aria-haspopup=dialog]');
    await phone.ready('[data-alone]');
  })()`);
      const left = [];
      for (const selector of [
        "[data-alone]",
        "[data-board-sheet]",
        "[data-talk-page]",
      ]) {
        await view.evaluate(
          `(async () => {history.back(); await phone.until(() => !document.querySelector('${selector}'));})()`,
        );
        left.push(
          await view.evaluate(
            `['[data-board-sheet]', '[data-talk-page]', '[data-talks]'].find(s => document.querySelector(s))`,
          ),
        );
      }
      expect(left).toEqual([
        "[data-board-sheet]",
        "[data-talk-page]",
        "[data-talks]",
      ]);
    }),
);

const withoutSubgrid = (css: string): string =>
  css.replaceAll(/:\s*subgrid/g, ": unknown-to-this-engine");

type Room = {
  readonly width: number;
  readonly height: number;
  readonly opened: string;
  readonly at: string;
};

const PHONE_ROOM: Room = {
  width: 390,
  height: 844,
  opened: "phone.talk()",
  at: '[data-page-of="t-moss"]',
};

const TABLET_ROOM: Room = {
  width: 1000,
  height: 1300,
  opened:
    "phone.ready('[data-tablet] [data-conversation-surface] [data-transcript]')",
  at: "[data-tablet]",
};

const underATallNote = async (
  engine: (css: string) => string,
  { width, height, opened, at }: Room,
): Promise<unknown> => {
  let drawn: unknown;
  await phone(
    async (view) => {
      await view.evaluate(opened);
      drawn = await view.evaluate(`(async () => {
        const surface = document.querySelector('${at} [data-conversation-surface]');
        const [above, below] = surface.querySelector("[data-composer-column]").children;
        const tall = document.createElement("div");
        tall.style.height = "2000px";
        above.append(tall);
        await phone.frame();
        await phone.frame();
        const placed = (part) => {
          const { left, right, top, bottom } = part.getBoundingClientRect();
          return [left, right, top, bottom].map(Math.round);
        };
        return {
          transcript: placed(surface.querySelector("[data-transcript]")),
          note: placed(tall).slice(0, 3),
          composer: placed(below.querySelector("[data-composer]")),
          whole: below.getBoundingClientRect().bottom <= surface.getBoundingClientRect().bottom + 1,
        };
      })()`);
    },
    width,
    height,
    engine,
  );
  return drawn;
};

for (const [device, room] of [
  ["phone", PHONE_ROOM],
  ["tablet", TABLET_ROOM],
] as const)
  browserTest(
    `on a ${device} whose web view has no subgrid, a tall note above the composer leaves the conversation the same room`,
    async () => {
      const modern = await underATallNote((css) => css, room);
      expect(await underATallNote(withoutSubgrid, room)).toEqual(modern);
      expect(modern).toMatchObject({ whole: true });
    },
  );

const landscape = (run: (view: Bun.WebView) => Promise<void>) =>
  phone(
    async (view) => {
      await view.evaluate(`phone.ready('[data-phone] [data-talks]')`);
      await run(view);
    },
    844,
    390,
  );

const SEARCH = 'button[aria-label="Find"], button[aria-label="Jump"]';
const FIELD = '[role="combobox"]';

browserTest(
  "on a sideways phone a tap finds a garden and opens its conversation",
  () =>
    landscape(async (view) => {
      const { tap } = finger(view);
      await tap(SEARCH);
      await view.evaluate(`phone.ready('${FIELD}')`);
      await tap(FIELD);
      await view.cdp("Input.insertText", { text: "Moss" });
      await view.evaluate(`phone.ready('[role=option]')`);
      await tap("[role=option]");
      await view.evaluate(`phone.ready('[data-talk-page]')`);
      expect(await view.evaluate("phone.state().page")).toBe("t-moss");
    }),
);

browserTest(
  "on a sideways phone the keyboard opens a usable search field and Escape closes it",
  () =>
    landscape(async (view) => {
      const key = async (key: string, code: string, modifiers: number) => {
        for (const type of ["keyDown", "keyUp"])
          await view.cdp("Input.dispatchKeyEvent", {
            type,
            key,
            code,
            modifiers,
          });
      };
      await key("k", "KeyK", 4);
      await view.evaluate(`phone.ready('${FIELD}')`);
      const width = await view.evaluate(
        `document.querySelector('${FIELD}').getBoundingClientRect().width`,
      );
      await key("Escape", "Escape", 0);
      await view.evaluate(
        `phone.until(() => !document.querySelector('${FIELD}'))`,
      );
      expect(Number(width)).toBeGreaterThan(180);
    }),
);

browserTest(
  "on a sideways phone the sidebar hides, reopens and takes you to the next waiting question",
  () =>
    landscape(async (view) => {
      const { tap } = finger(view);
      await tap('button[aria-label="Hide"]');
      await tap('button[aria-label="Gardens"]');
      await tap('button[aria-label="Tend: go to what waits on you"]');
      await view.evaluate(`phone.ready('[data-question-sheet]')`);
      expect(
        await view.evaluate(
          `!!document.querySelector('[data-question-sheet] [data-answering]')`,
        ),
      ).toBe(true);
    }),
);

browserTest(
  "a keyboard the page has not measured yet hides neither the message field nor the end of the conversation",
  () =>
    phone(async (view) => {
      const { tap } = finger(view);
      await tap("[data-home-bar]");
      await view.evaluate(`phone.ready('[data-talk-page] [data-transcript]')`);
      await view.cdp("Emulation.setDeviceMetricsOverride", {
        width: 390,
        height: 544,
        deviceScaleFactor: 1,
        mobile: true,
      });
      expect(
        await view.evaluate(`(async () => {
          await phone.until(() => innerHeight === 544);
          document.getElementById("root").style.setProperty("--screen-height", "844px");
          await phone.frame();
          await phone.frame();
          const log = document.querySelector("[data-talk-page] [data-transcript]");
          const field = document.querySelector("[data-talk-page] [data-composer] textarea");
          return {
            written: document.activeElement === field,
            field: field.getBoundingClientRect().bottom <= 544,
            end: log.getBoundingClientRect().bottom <= 544,
            atEnd: log.scrollHeight - log.clientHeight - log.scrollTop < 2,
          };
        })()`),
      ).toEqual({ written: true, field: true, end: true, atEnd: true });
    }),
);

browserTest(
  "the head keeps a readable part of a long name, says Not connected whole under it in place of its state with its time whole or not at all, and leaves four other faces their whole room with their question counts",
  () =>
    phone(async (view) => {
      await view.evaluate(
        `(() => { phone.renamed("t-moss", "Moss who keeps the northern harbour tide tables"); phone.offline(); })()`,
      );
      await view.evaluate("phone.talk()");
      expect(
        await view.evaluate(`(() => {
          const bar = document.querySelector("[data-faces]");
          const name = bar.querySelector("[aria-current=page] h2");
          const nav = bar.querySelector("nav");
          const edge = nav.getBoundingClientRect();
          const inside = (one) => {
            const box = one.getBoundingClientRect();
            return box.left >= edge.left && box.right <= edge.right && box.top >= edge.top && box.bottom <= edge.bottom;
          };
          const press = name.parentElement.querySelector("[data-line-word]");
          const said = press.querySelector(".truncate");
          const time = press.querySelector("[data-line-time]");
          const room = time.parentElement.getBoundingClientRect();
          const drawn = time.getBoundingClientRect();
          return {
            name: name.textContent,
            readable: name.getBoundingClientRect().width >= 90,
            word: press.getAttribute("aria-label"),
            whole: said.scrollWidth <= said.clientWidth,
            time: drawn.top >= room.bottom || (time.scrollWidth <= time.clientWidth && drawn.right <= room.right),
            faces: nav.querySelectorAll("[data-face]").length,
            fits: bar.scrollWidth <= bar.clientWidth && nav.scrollWidth <= nav.clientWidth,
            facesWhole: [...nav.querySelectorAll("[data-face]")].every(inside),
            counts: [...nav.querySelectorAll("[data-talk-count]")].map(inside),
          };
        })()`),
      ).toEqual({
        name: "Moss who keeps the northern harbour tide tables",
        readable: true,
        word: "Not connected as of 11:30 AM",
        whole: true,
        time: true,
        faces: 4,
        fits: true,
        facesWhole: true,
        counts: [true, true],
      });
    }),
);

for (const width of [320, 360, 375]) {
  browserTest(
    `a ${width}px phone shows the whole connection status and retry button beside other conversations`,
    () =>
      phone(
        async (view) => {
          await view.evaluate(
            `(() => { phone.renamed("t-moss", "Moss who keeps the northern harbour tide tables"); phone.offline(); })()`,
          );
          await view.evaluate("phone.talk()");
          expect(
            await view.evaluate(`(async () => {
              await document.fonts.ready;
              const bar = document.querySelector("[data-faces]");
              const word = bar.querySelector("[aria-current=page] [data-line-word] .truncate");
              const nav = bar.querySelector("nav");
              nav.scrollLeft = nav.scrollWidth;
              const edge = nav.getBoundingClientRect();
              const last = nav.lastElementChild.getBoundingClientRect();
              const retry = document.querySelector("[data-board-lost] button");
              const button = retry.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(retry);
              const label = range.getBoundingClientRect();
              const hit = x => retry.contains(document.elementFromPoint(x, button.top + button.height / 2));
              return {
                retry: retry.innerText.trim(),
                labelFits: label.left >= button.left && label.right <= button.right && label.top >= button.top && label.bottom <= button.bottom,
                visible: button.left >= 0 && button.right <= innerWidth && button.top >= 0 && button.bottom <= innerHeight,
                tappable: button.width >= 44 && button.height >= 44 && hit(button.left + 1) && hit(button.right - 1),
                word: word.textContent,
                whole: word.clientWidth > 0 && word.scrollWidth <= word.clientWidth,
                faces: nav.querySelectorAll("button[data-face]").length,
                reachable: last.width > 0 && last.left >= edge.left && last.right <= edge.right,
                fits: bar.scrollWidth <= bar.clientWidth,
              };
            })()`),
          ).toEqual({
            retry: "Try now",
            labelFits: true,
            visible: true,
            tappable: true,
            word: "Not connected",
            whole: true,
            faces: 4,
            reachable: true,
            fits: true,
          });
          const last = "[data-faces] nav button:last-child";
          const id = await view.evaluate(
            `document.querySelector("${last}").dataset.face`,
          );
          await finger(view).tap(last);
          await view.evaluate(
            `phone.ready('[aria-current=page][data-face="${id}"]')`,
          );
        },
        width,
        620,
      ),
  );
}

const STATUSES = {
  "five words": "the harbour lights to land",
  "fifty words": "the harbour lights to land ".repeat(10),
  "a hundred lines": Array.from(
    { length: 100 },
    (_, n) =>
      `Harbour light ${n} to land (your yes, the proof ran on the pier)`,
  ).join("\n"),
  "one very long word": "Constellation".repeat(40),
};

const PRESS_PX = 44;

const headOver = (view: Bun.WebView, head: string) =>
  view.evaluate(`(async () => {
    const tall = [];
    for (const status of ${JSON.stringify(Object.values(STATUSES))}) {
      phone.waits("t-moss", status);
      await phone.frame();
      await phone.frame();
      const head = document.querySelector('${head}');
      const box = document.querySelector("[data-composer]").getBoundingClientRect();
      tall.push({
        lines: head.getBoundingClientRect().height <= ${PRESS_PX},
        fits: head.scrollWidth <= head.clientWidth,
        said: head.textContent.includes("Waits for"),
        box: box.top >= head.getBoundingClientRect().bottom && box.bottom <= innerHeight,
      });
    }
    return tall;
  })()`);

const BOUNDED = Object.values(STATUSES).map(() => ({
  lines: true,
  fits: true,
  said: true,
  box: true,
}));

for (const [width, height, on] of [
  [390, 844, "a phone"],
  [375, 667, "a small phone"],
  [375, 407, "a small phone with its keyboard open"],
] as const)
  browserTest(
    `on ${on} the head stays a name and one line whatever the status says, and the message box stays in view`,
    () =>
      phone(
        async (view) => {
          await view.evaluate("phone.talk()");
          expect(
            await headOver(
              view,
              "[data-faces] [aria-current=page] > :last-child",
            ),
          ).toEqual(BOUNDED);
        },
        width,
        height,
      ),
  );

for (const [width, height] of [
  [820, 1180],
  [1180, 820],
] as const)
  browserTest(
    `on a ${width} by ${height} tablet the bubble's head stays a name and one line whatever the status says`,
    () =>
      phone(
        async (view) => {
          await view.evaluate("phone.bubble()");
          expect(
            await headOver(view, "[data-bubble] :has(> [data-bubble-name])"),
          ).toEqual(BOUNDED);
        },
        width,
        height,
      ),
  );

const NINE = Array.from(
  { length: 9 },
  (_, n) => `jar ${n + 1} of pond water to settle on the shelf by the door`,
).join("; ");

const saidWhole = (view: Bun.WebView, place: string) =>
  view.evaluate(`(async () => {
    const said = document.querySelector('${place}');
    said.scrollTop = said.scrollHeight;
    await phone.frame();
    const text = document.createTreeWalker(said, NodeFilter.SHOW_TEXT);
    while (text.nextNode() && !text.currentNode.data.includes("jar 9 of"));
    const ninth = document.createRange();
    const at = text.currentNode.data.indexOf("jar 9 of");
    ninth.setStart(text.currentNode, at);
    ninth.setEnd(text.currentNode, at + 8);
    const words = ninth.getBoundingClientRect();
    const box = said.getBoundingClientRect();
    return {
      says: said.textContent.includes(${JSON.stringify(NINE)}),
      seen: words.top >= box.top - 0.5 && words.bottom <= box.bottom + 0.5 && box.bottom <= innerHeight,
      low: box.height <= innerHeight / 4 + 0.5,
    };
  })()`);

const READ_WHOLE = { says: true, seen: true, low: true };

browserTest(
  "all nine parts of a long status are one press from a phone's head, in the head of the board it opens",
  () =>
    phone(async (view) => {
      await view.evaluate("phone.talk()");
      await view.evaluate(`phone.waits("t-moss", ${JSON.stringify(NINE)})`);
      await view.evaluate(`phone.press("[data-board-line]")`);
      await view.evaluate(`phone.ready("[data-sheet-says]")`);
      expect(await saidWhole(view, "[data-sheet-says]")).toEqual(READ_WHOLE);
    }),
);

browserTest("a waiting Tendy's bubble unfolds all nine parts of a status", () =>
  phone(
    async (view) => {
      await view.evaluate("phone.bubble()");
      await view.evaluate(`phone.waits("t-moss", ${JSON.stringify(NINE)})`);
      await view.evaluate(`phone.press("[data-bubble] [aria-expanded=false]")`);
      await view.evaluate(`phone.ready("[data-bubble] [aria-expanded=true]")`);
      expect(await saidWhole(view, "[data-bubble] [data-state-words]")).toEqual(
        READ_WHOLE,
      );
    },
    1180,
    820,
  ),
);

const QUESTION =
  "Delete the old harbour map for good? It has three pages and two drawings that nobody opened since spring, and the pier office kept a copy of the first page only. ".repeat(
    3,
  );

const typedLines = (lines: number): string =>
  Array.from({ length: lines }, (_, n) => `Line ${n + 1} of my words`).join(
    "\n",
  );

const WATCHED = `
  const boxOf = (selector) => {
    const found = document.querySelector(selector);
    if (found === null) return null;
    const { left, top, right, bottom } = found.getBoundingClientRect();
    return { left, top, right, bottom };
  };
  const frames = async (many) => { for (let n = 0; n < many; n++) await phone.frame(); };
  const over = (one, other) =>
    Math.min(one.right, other.right) - Math.max(one.left, other.left) > 0.5 &&
    Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 0.5;
  const noticeAt = (HEAD, minimum = 48) => {
    const notice = boxOf("[data-ask-notice]");
    const host = boxOf("[data-notices-host]");
    const open = document.querySelector("[data-ask-notice] button").getBoundingClientRect();
    return {
      covers: ["[data-composer]", HEAD].filter((one) => over(notice, boxOf(one))),
      whole: notice.top >= host.top - 0.5 && notice.bottom <= host.bottom + 0.5 && notice.bottom - notice.top >= minimum,
      opens: document.elementFromPoint(open.left + open.width / 2, open.top + open.height / 2)?.closest("[data-ask-notice]") !== null,
      box: boxOf("[data-composer]").bottom <= innerHeight + 0.5,
      typing: document.activeElement.matches("[data-composer] textarea"),
    };
  };
  const eachBox = async (HEAD, minimum = 48) => {
    const seen = [];
    for (const words of ${JSON.stringify([1, 3, 8, 60].map(typedLines))}) {
      phone.wrote(words);
      await frames(3);
      seen.push(noticeAt(HEAD, minimum));
    }
    return seen;
  };
  const dismissed = () => [...document.querySelectorAll("[data-ask-notice] button")].at(-1).click();
`;

const CLEAR = Array.from({ length: 4 }, () => ({
  covers: [],
  whole: true,
  opens: true,
  box: true,
  typing: true,
}));

for (const [width, height, on] of [
  [390, 844, "a phone"],
  [375, 667, "a small phone"],
  [375, 407, "a small phone with its keyboard open"],
] as const)
  browserTest(
    `on ${on} a question's notice takes its room under the head, clear of the message box however much is typed`,
    () =>
      phone(
        async (view) => {
          await view.evaluate("phone.talk()");
          expect(
            await view.evaluate(`(async () => {
              ${WATCHED}
              phone.wrote("One line");
              await frames(3);
              const before = boxOf("[data-composer]");
              phone.asked(${JSON.stringify(QUESTION)}, 0);
              await phone.ready("[data-ask-notice]");
              const after = boxOf("[data-composer]");
              const log = document.querySelector("[data-transcript]");
              return {
                stayed: Math.abs(after.bottom - before.bottom) < 0.5,
                atEnd: log.scrollHeight - log.clientHeight - log.scrollTop < 2,
                clearOfTheTalk: !over(boxOf("[data-ask-notice]"), boxOf("[data-transcript]")),
                seen: await eachBox("[data-faces]"),
              };
            })()`),
          ).toEqual({
            stayed: true,
            atEnd: true,
            clearOfTheTalk: true,
            seen: CLEAR,
          });
        },
        width,
        height,
      ),
  );

const SHORT_QUESTION = "Delete the old harbour map for good?";

for (const appearance of ["light", "dark"] as const)
  browserTest(
    `in a narrow desktop window notices leave the composer clear in ${appearance}`,
    () =>
      phone(
        async (view) => {
          await view.evaluate(
            `document.documentElement.dataset.appearance = ${JSON.stringify(appearance)}`,
          );
          await view.evaluate("phone.bubble()");
          expect(
            await view.evaluate(`(async () => {
        ${WATCHED}
        phone.wrote("An unfinished thought");
        await frames(3);
        const field = document.querySelector("[data-composer] textarea");
        phone.asked(${JSON.stringify(QUESTION)}, 0);
        await phone.ready("[data-ask-notice]");
        await frames(3);
        const notice = document.querySelector("[data-ask-notice]");
        const before = {
          covers: over(boxOf("[data-ask-notice]"), boxOf("[data-composer]")),
          typing: document.activeElement === field,
          words: field.value,
          beside: notice.closest("[data-notice-place]").dataset.noticePlace,
        };
        const seen = await eachBox("[data-bubble-name]", 40);
        window.standing = notice;
        window.writing = field;
        return { before, seen };
      })()`),
          ).toEqual({
            before: {
              covers: false,
              typing: true,
              words: "An unfinished thought",
              beside: "beside a message box",
            },
            seen: CLEAR,
          });
          for (const width of [1180, 700]) {
            await view.cdp("Emulation.setDeviceMetricsOverride", {
              width,
              height: 820,
              deviceScaleFactor: 1,
              mobile: false,
            });
            expect(
              await view.evaluate(`(async () => {
          for (let n = 0; n < 12; n++) await phone.frame();
          const notice = document.querySelector("[data-ask-notice]");
          const field = document.querySelector("[data-composer] textarea");
          return {
            same: notice === window.standing && field === window.writing,
            beside: notice.closest("[data-notice-place]").dataset.noticePlace,
            words: field.value,
            typing: document.activeElement === field,
          };
        })()`),
            ).toEqual({
              same: true,
              beside: width < 720 ? "beside a message box" : "over the page",
              words: typedLines(60),
              typing: true,
            });
          }
        },
        700,
        820,
        (css) => css,
        false,
      ),
  );

for (const [fromEnd, question] of [
  [20, SHORT_QUESTION],
  [100, SHORT_QUESTION],
  [100, QUESTION],
  [250, SHORT_QUESTION],
  [250, QUESTION],
  [700, QUESTION],
] as const)
  browserTest(
    `on a phone the words you read ${fromEnd} px above the end stay where they are as the notice of a ${question === QUESTION ? "long" : "short"} question comes and goes, and the talk does not start to follow its end`,
    () =>
      phone(async (view) => {
        await view.evaluate("phone.talk()");
        expect(
          await view.evaluate(`(async () => {
            ${WATCHED}
            const log = document.querySelector("[data-transcript]");
            const end = () => log.scrollHeight - log.clientHeight;
            log.scrollTop = end() - ${fromEnd};
            await frames(3);
            const read = () => Math.round(boxOf("[data-transcript] [data-column]").top);
            const at = read();
            const seen = [];
            const watch = async (many) => {
              for (let n = 0; n < many; n++) {
                await phone.frame();
                seen.push(read() - at);
              }
            };
            const fromEnd = () => Math.round(end() - log.scrollTop);
            const before = fromEnd();
            phone.asked(${JSON.stringify(question)}, 0);
            await phone.ready("[data-ask-notice]");
            await watch(20);
            const during = fromEnd();
            dismissed();
            await watch(20);
            return {
              moved: seen.filter((one) => Math.abs(one) > 1),
              fromEnd: [before, during, fromEnd()].map((one) => Math.abs(one - ${fromEnd}) <= 1),
            };
          })()`),
        ).toEqual({ moved: [], fromEnd: [true, true, true] });
      }),
  );

for (const [width, height] of [
  [1024, 768],
  [1180, 820],
  [1180, 600],
  [820, 1180],
] as const)
  browserTest(
    `on a ${width} by ${height} tablet a question's notice stands over the end of the talk and moves nothing in any frame, clear of the message box however much is typed`,
    () =>
      phone(
        async (view) => {
          await view.evaluate("phone.bubble()");
          expect(
            await view.evaluate(`(async () => {
              ${WATCHED}
              const placed = () => JSON.stringify(
                ["[data-bubble]", "[data-composer]", "[data-transcript]", "[data-shell-body]", "[data-board-column]"].map(boxOf),
              );
              phone.wrote("One line");
              await frames(3);
              const before = placed();
              let moved = 0;
              let left = 0;
              const watch = async (many) => {
                for (let n = 0; n < many; n++) {
                  await phone.frame();
                  if (placed() !== before) moved++;
                  if (!document.activeElement.matches("[data-composer] textarea")) left++;
                }
              };
              phone.asked(${JSON.stringify(QUESTION)}, 0);
              await watch(40);
              const seen = await eachBox("[data-bubble-name]");
              phone.wrote("One line");
              await frames(3);
              dismissed();
              await watch(20);
              return { moved, left, seen, gone: document.querySelector("[data-ask-notice]") === null };
            })()`),
          ).toEqual({ moved: 0, left: 0, seen: CLEAR, gone: true });
        },
        width,
        height,
      ),
  );

browserTest(
  "a bubble shrunk to its message box has a question's notice above it",
  () =>
    phone(
      async (view) => {
        await view.evaluate("phone.bubble()");
        expect(
          await view.evaluate(`(async () => {
            ${WATCHED}
            for (let n = 0; n < 6 && document.querySelector("[data-bubble] [data-transcript]") !== null; n++) {
              await phone.press('[data-bubble] button[aria-label^="Make it"]');
              await frames(3);
            }
            phone.asked(${JSON.stringify(QUESTION)}, 0);
            await phone.ready("[data-ask-notice]");
            const above = boxOf("[data-ask-notice]").bottom <= boxOf("[data-bubble]").top + 0.5;
            return { above, seen: await eachBox("[data-bubble-name]") };
          })()`),
        ).toEqual({ above: true, seen: CLEAR });
      },
      1024,
      768,
    ),
);

for (const [width, height] of [
  [1024, 768],
  [820, 1180],
] as const)
  browserTest(
    `on a ${width} by ${height} tablet a notice lies over none of this Tendy's own waiting questions, at any size of its bubble`,
    () =>
      phone(
        async (view) => {
          await view.evaluate("phone.bubble()");
          expect(
            await view.evaluate(`(async () => {
              ${WATCHED}
              phone.asked(${JSON.stringify(QUESTION)}, 2);
              await phone.ready("[data-ask-notice]");
              const seen = [];
              let own = 0;
              for (let n = 0; n < 5; n++) {
                await frames(4);
                const column = document.querySelector("[data-composer-column]");
                own += column.querySelectorAll("[data-conversation-ask-links] button, [data-conversation-asks] button, [data-ask-line]").length;
                const at = noticeAt("[data-bubble-name]");
                seen.push({
                  covers: over(boxOf("[data-ask-notice]"), boxOf("[data-composer-column]")) || at.covers.length > 0,
                  whole: at.whole,
                });
                await phone.press('[data-bubble] button[aria-label^="Make it"]');
              }
              return { own: own > 0, seen };
            })()`),
          ).toEqual({
            own: true,
            seen: Array.from({ length: 5 }, () => ({
              covers: false,
              whole: true,
            })),
          });
        },
        width,
        height,
      ),
  );

for (const [width, height, still] of [
  [820, 1180, true],
  [390, 844, false],
  [390, 544, false],
] as const)
  browserTest(
    `on New Tendy at ${width} by ${height} a question's notice covers neither the box nor Start${still ? ", and moves nothing" : ""}`,
    () =>
      phone(
        async (view) => {
          if (width > 720) await view.evaluate("phone.bubble()");
          await view.evaluate("phone.starting()");
          expect(
            await view.evaluate(`(async () => {
              ${WATCHED}
              await frames(3);
              const before = JSON.stringify(boxOf("[data-new-garden] [data-composer]"));
              phone.asked(${JSON.stringify(QUESTION)}, 0);
              await phone.ready("[data-ask-notice]");
              await frames(3);
              const notice = boxOf("[data-ask-notice]");
              return {
                covers: ["[data-new-garden] [data-composer]", "[data-new-garden] header", "[data-new-garden] input"].filter((one) => over(notice, boxOf(one))),
                seen: notice.top >= 0 && notice.bottom <= innerHeight && notice.bottom - notice.top >= 48,
                moved: JSON.stringify(boxOf("[data-new-garden] [data-composer]")) !== before,
                typing: document.activeElement.matches("[data-new-garden] textarea"),
              };
            })()`),
          ).toEqual({ covers: [], seen: true, moved: !still, typing: true });
        },
        width,
        height,
      ),
  );

for (const [width, height] of [
  [1280, 560],
  [1280, 800],
  [1440, 900],
] as const)
  for (const question of [SHORT_QUESTION, QUESTION])
    browserTest(
      `in a ${width} by ${height} window the notice of a ${question === QUESTION ? "long" : "short"} question floats in the corner of the page and moves nothing, and the message box is as tall as its words at every size of the bubble`,
      () =>
        phone(
          async (view) => {
            await view.evaluate("phone.bubble()");
            expect(
              await view.evaluate(`(async () => {
                ${WATCHED}
                const placed = () => JSON.stringify(
                  ["[data-bubble]", "[data-composer]", "[data-transcript]", "[data-shell-body]", "[data-board-column]"].map(boxOf),
                );
                phone.wrote("One line");
                await frames(3);
                const before = placed();
                phone.asked(${JSON.stringify(question)}, 0);
                await phone.ready("[data-ask-notice]");
                await frames(20);
                const moved = placed() !== before;
                const notice = boxOf("[data-ask-notice]");
                const body = boxOf("[data-shell-body]");
                const corner = [body.right - notice.right, body.bottom - notice.bottom].map(Math.round);
                const low = notice.top >= body.top + (body.bottom - body.top) * 0.6 - 0.5;
                const typed = () => document.querySelector("[data-composer] textarea");
                dismissed();
                await frames(3);
                const boxes = [];
                for (let n = 0; n < 5; n++) {
                  phone.wrote(${JSON.stringify(typedLines(3))});
                  await frames(3);
                  const area = typed().getBoundingClientRect();
                  const shows = (y) => document.elementFromPoint(area.left + 4, y) === typed();
                  const whole = typed().clientHeight >= typed().scrollHeight && shows(area.top + 2) && shows(area.bottom - 2);
                  phone.wrote(${JSON.stringify(typedLines(60))});
                  await frames(3);
                  boxes.push([whole, Math.abs(typed().offsetHeight - innerHeight * 0.4) <= 1]);
                  await phone.press('[data-bubble] button[aria-label^="Make it"]');
                  await frames(3);
                }
                return { moved, corner, low, boxes };
              })()`),
            ).toEqual({
              moved: false,
              corner: [12, 12],
              low: true,
              boxes: Array.from({ length: 5 }, () => [true, true]),
            });
          },
          width,
          height,
          (css) => css,
          false,
        ),
    );

const PAGE = "over the page";
const BESIDE = "beside a message box";

for (const [width, height] of [
  [1180, 820],
  [700, 820],
] as const)
  for (const starts of ["window", "touch"] as const)
    browserTest(
      `at ${width} by ${height} a standing notice stays the same one, drawn once in every frame, and your words stay in the message box as the screen changes from ${starts === "window" ? "window to touch" : "touch to window"} and back`,
      () =>
        phone(
          async (view) => {
            const turned = async (touch: boolean) => {
              await view.cdp("Emulation.setDeviceMetricsOverride", {
                width,
                height,
                deviceScaleFactor: 1,
                mobile: touch,
              });
              await view.cdp("Emulation.setTouchEmulationEnabled", {
                enabled: touch,
              });
              return view.evaluate(`(async () => {
                await phone.until(() => matchMedia("(pointer: coarse)").matches === ${touch});
                for (let n = 0; n < 12; n++) await phone.frame();
                const notice = document.querySelector("[data-ask-notice]");
                return {
                  same: notice === window.standing,
                  stands: notice?.closest("[data-notice-place]").dataset.noticePlace ?? null,
                  words: document.querySelector("[data-composer] textarea").value,
                };
              })()`);
            };
            await view.evaluate(
              starts === "touch" && width <= 720
                ? "phone.talk()"
                : "phone.bubble()",
            );
            await view.evaluate(`(async () => {
              phone.wrote("One line");
              phone.asked(${JSON.stringify(SHORT_QUESTION)}, 0);
              await phone.ready("[data-ask-notice]");
              window.standing = document.querySelector("[data-ask-notice]");
              window.counts = new Set();
              const count = () => {
                counts.add(document.querySelectorAll("[data-ask-notice]").length);
                requestAnimationFrame(count);
              };
              count();
            })()`);
            const first = starts === "touch";
            const seen = [];
            for (const touch of [!first, first, !first])
              seen.push(await turned(touch));
            expect([seen, await view.evaluate("[...counts]")]).toEqual([
              [!first, first, !first].map((touch) => ({
                same: true,
                stands: touch || width < 720 ? BESIDE : PAGE,
                words: "One line",
              })),
              [1],
            ]);
          },
          width,
          height,
          (css) => css,
          starts === "touch",
        ),
    );

for (const [width, height] of [
  [1440, 900],
  [900, 700],
] as const)
  browserTest(
    `at ${width} by ${height}, closing the last other tab lines up Settings with the arrows above the search field`,
    () =>
      phone(
        async (view) => {
          const placed = await view.evaluate(`(async () => {
            await phone.press('[data-shell-side] button[aria-label="Settings"]');
            await phone.ready('[data-settings] h1');
            const box = selector => document.querySelector(selector).getBoundingClientRect();
            const namedWithTabs = box('[data-settings] h1').height > 0;
            await phone.press('button[aria-label="Close Home"]');
            await phone.ready('[data-pane]:not(:has([data-pane-strip])) [data-settings] h1');
            const steps = box('[data-pane-steps]');
            const title = box('[data-settings] h1');
            const search = box('[data-settings] label:has(input[type=search])');
            const middle = rect => (rect.top + rect.bottom) / 2;
            return {
              namedWithTabs,
              beside: title.height > 0 && title.left > steps.right,
              aligned: Math.abs(middle(title) - middle(steps)) <= 2,
              clear: search.top > steps.bottom,
            };
          })()`);
          expect(placed).toEqual({
            namedWithTabs: width === 1440,
            beside: true,
            aligned: true,
            clear: true,
          });
        },
        width,
        height,
        (css) => css,
        false,
      ),
  );

const EDIT = '[data-transcript] button[aria-label="Edit message"]';

const offersEdit = (view: Bun.WebView, opens: "talk" | "bubble") =>
  view.evaluate(`(async () => {
    await phone.${opens}();
    phone.waits("t-moss", "the tide table");
    await phone.ready(${JSON.stringify(EDIT)});
  })()`);

const editSeen = (view: Bun.WebView) =>
  view.evaluate(`(() => {
    const edit = document.querySelector(${JSON.stringify(EDIT)});
    const { width, height } = edit.getBoundingClientRect();
    return { width, height, opacity: getComputedStyle(edit.parentElement).opacity };
  })()`);

for (const [width, height, opens] of [
  [375, 812, "talk"],
  [820, 1180, "bubble"],
] as const)
  browserTest(
    `at ${width} by ${height} under a finger, Edit message shows beside your own message without a tap, big enough to press, and a tap puts the words back in the box`,
    () =>
      phone(
        async (view) => {
          await offersEdit(view, opens);
          expect(await editSeen(view)).toEqual({
            width: PRESS_PX,
            height: PRESS_PX,
            opacity: "1",
          });
          await finger(view).tap(EDIT);
          await view.evaluate(
            `phone.until(() => document.querySelector("[data-composer] textarea").value === "Walk the harbour first.")`,
          );
        },
        width,
        height,
      ),
  );

browserTest(
  "with a mouse, Edit message stays small and hidden until the pointer is on the message",
  () =>
    phone(
      async (view) => {
        await offersEdit(view, "bubble");
        const away = await editSeen(view);
        const over = (await view.evaluate(
          `phone.point(${JSON.stringify(EDIT)})`,
        )) as { x: number; y: number };
        await view.cdp("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          ...over,
        });
        await view.evaluate("phone.frame()");
        expect([away, await editSeen(view)]).toEqual([
          { width: 24, height: 24, opacity: "0" },
          { width: 24, height: 24, opacity: "1" },
        ]);
      },
      1280,
      800,
      (css) => css,
      false,
    ),
);
