import { beforeAll, expect } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import {
  browserTest,
  hasBrowser,
} from "../../../../packages/renderer/src/boards/test-support/browser";
import { read } from "../../test-support/motion-bed";

const source = fileURLToPath(new URL("../", import.meta.url));
const entry = fileURLToPath(
  new URL("../../test-support/phone-page.tsx", import.meta.url),
);
const bundled = async () => {
  const built = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    loader: { ".md": "text" },
    plugins: [
      {
        name: "raw",
        setup(build) {
          build.onResolve({ filter: /\.md\?raw$/ }, ({ path, importer }) => ({
            path: resolve(dirname(importer), path.slice(0, -4)),
          }));
        },
      },
    ],
    define: { "process.env.NODE_ENV": '"production"' },
  });
  return built.outputs.find((one) => one.path.endsWith(".js"))!;
};
const styled = async () => {
  const { build } = await compile(
    await Bun.file(`${source}design-system.css`).text(),
    { base: source, loadStylesheet: read },
  );
  const files = [...new Bun.Glob("**/*.{ts,tsx}").scanSync(source)].filter(
    (name) => !name.includes(".test."),
  );
  const texts = await Promise.all(
    files.map((file) => Bun.file(source + file).text()),
  );
  const classes = texts.flatMap((text) =>
    [...text.matchAll(/"([^"\n]*)"/g)].flatMap(([, words]) =>
      words!.split(" "),
    ),
  );
  return build([...new Set(classes)]);
};
const CHROME = { type: "chrome", url: false } as const;
let code: Blob;
let css: string;
beforeAll(async () => {
  if (!hasBrowser) return;
  const starting = new Bun.WebView({ width: 1, height: 1, backend: CHROME });
  try {
    [code, css] = await Promise.all([
      bundled(),
      styled(),
      starting.navigate("about:blank"),
    ]);
  } finally {
    starting.close();
  }
});
const phone = async (
  run: (view: Bun.WebView) => Promise<void>,
  width = 390,
  height = 844,
  engine: (css: string) => string = (css) => css,
) => {
  const page = `<!doctype html><html data-appearance="light"><meta name="viewport" content="width=device-width"><style>${engine(css)}</style><div id="root"></div><script type="module" src="/page.js"></script>`;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => {
      const path = new URL(request.url).pathname;
      if (path === "/page.js") return new Response(code);
      if (path === "/fonts/geist-latin.woff2")
        return new Response(
          Bun.file(
            new URL("../../public/fonts/geist-latin.woff2", import.meta.url),
          ),
        );
      if (path === "/")
        return new Response(page, { headers: { "content-type": "text/html" } });
      return new Response(null, { status: 404 });
    },
  });
  const view = new Bun.WebView({
    width,
    height,
    backend: CHROME,
  });
  try {
    await view.navigate("data:text/html,<title>Phone</title>");
    await view.cdp("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await view.cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
    await view.cdp("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    await view.navigate(`http://127.0.0.1:${server.port}/`);
    expect(await view.evaluate("[innerWidth, innerHeight]")).toEqual([
      width,
      height,
    ]);
    await run(view);
  } finally {
    view.close();
    await server.stop(true);
  }
};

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
