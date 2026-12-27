import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { Window } from "happy-dom";
import { blogPages, posts } from "./blog/pages";
import { releasePages } from "./releases/pages";
import { releases } from "./releases/notes";

import { createLeaving, LONGEST, SEEN } from "./tendy/leaving.js";
import { CHANGE, COSTUMES, createTendy } from "./tendy/morph.js";

test("the site serves the front page without preview middleware or a password form", async () => {
  const root = new URL("./", import.meta.url);
  const files = await readdir(root);
  expect(files).not.toContain("middleware.js");
  expect(files).not.toContain("wip-page.js");
  const page = await readFile(new URL("index.html", root), "utf8");
  expect(page).not.toMatch(/type="password"|action="\/unlock"/);
});

test("the Tend link scrolls to the top smoothly unless the visitor prefers reduced motion", async () => {
  const page = await readFile(new URL("index.html", import.meta.url), "utf8");
  for (const prefersReducedMotion of ["no-preference", "reduce"]) {
    const browser = new Window({
      settings: {
        device: { prefersReducedMotion },
        disableJavaScriptEvaluation: true,
        disableJavaScriptFileLoading: true,
        disableCSSFileLoading: true,
      },
    });
    try {
      const { document } = browser;
      document.write(page);
      expect(document.querySelector(".wordmark").getAttribute("href")).toBe(
        "#",
      );
      const style = browser.getComputedStyle(document.documentElement);
      expect(style.getPropertyValue("scroll-behavior") === "smooth").toBe(
        prefersReducedMotion === "no-preference",
      );
    } finally {
      await browser.happyDOM.close();
    }
  }
});

test("every file and heading the front page points to is in the site", async () => {
  const root = new URL("./", import.meta.url);
  const page = await readFile(new URL("index.html", root), "utf8");
  const asked = [
    ...page.matchAll(/(?:href|src)="([^"]+)"|url\("([^"]+)"\)/g),
  ].map((found) => found[1] ?? found[2]);
  const local = asked.filter(
    (target) => !/^(?:https?:|#)/.test(target) && !target.startsWith("scenes/"),
  );
  expect(local.length).toBeGreaterThan(10);
  const generated = new Map([...releasePages(releases), ...blogPages(posts)]);
  const missing = [];
  for (const target of local) {
    const [path, heading] = target.split("#");
    const name = path.endsWith("/") ? path + "index.html" : path;
    const file = Bun.file(new URL(name, root));
    if (!generated.has(name) && !(await file.exists())) missing.push(target);
    else if (
      heading !== undefined &&
      !(generated.get(name) ?? (await file.text())).includes(`id="${heading}"`)
    )
      missing.push(target);
  }
  expect(missing).toEqual([]);
});

test("the front page holds no dialog, frame, film or button that starts a demo", async () => {
  const page = await readFile(new URL("index.html", import.meta.url), "utf8");
  expect(page).not.toMatch(/<dialog|<iframe|<video|data-try/);
});

test("the landing page and docs point to public source and download only the latest public release", async () => {
  const pages = [
    "index.html",
    ...(await readdir(new URL("./docs/", import.meta.url)))
      .filter((name) => name.endsWith(".html"))
      .map((name) => "docs/" + name),
  ];
  for (const page of pages) {
    const html = await readFile(new URL(page, import.meta.url), "utf8");
    expect(html).toContain('href="https://github.com/brianjmeier/tend"');
    expect(html).not.toMatch(
      /github\.com\/brianjmeier\/tend(?:-app|-deprecated)\b|install:local/,
    );
    for (const [, target] of html.matchAll(/href="([^"]*\/releases[^"]*)"/g)) {
      if (page === "docs/index.html" && target === "../releases/") continue;
      expect(target).toBe(
        "https://github.com/brianjmeier/tend/releases/latest",
      );
    }
  }
  for (const page of ["index.html", "docs/install.html"]) {
    expect(await readFile(new URL(page, import.meta.url), "utf8")).toContain(
      'href="https://github.com/brianjmeier/tend/releases/latest"',
    );
  }
});

test("visitors can recognize the app on every page and find the programs the app supports", async () => {
  const root = new URL("./", import.meta.url);
  const docs = (await readdir(new URL("docs/", root))).filter((file) =>
    file.endsWith(".html"),
  );
  for (const file of ["index.html", ...docs.map((file) => "docs/" + file)]) {
    const page = await readFile(new URL(file, root), "utf8");
    expect(page.toLowerCase()).not.toContain("coding agents");
    expect(page.toLowerCase().includes("codex")).toBe(false);
    expect(
      page.includes(
        'rel="icon" href="' +
          (file.startsWith("docs/") ? "../" : "") +
          'tendy/icon.png"',
      ),
    ).toBe(true);
  }
  const install = await readFile(new URL("docs/install.html", root), "utf8");
  for (const name of [
    "Claude Code",
    "Pi",
    "OpenCode",
    "Set up manually",
    "New Tendy",
  ])
    expect(install.includes(name)).toBe(true);
});

test("the first-run and toolkit guides take readers to actual install and update steps", async () => {
  const root = new URL("./docs/", import.meta.url);
  for (const file of ["install.html", "toolkits.html", "own-toolkit.html"]) {
    const html = await readFile(new URL(file, root), "utf8");
    expect(html).toMatch(/href="plugins\.html(?:#[a-z-]+)?"/);
  }
  const guide = await readFile(new URL("plugins.html", root), "utf8");
  for (const term of [
    "plugin.json",
    "plugins.lock",
    "Look at it",
    "Install",
    "Update",
    "local edits",
  ])
    expect(guide.includes(term)).toBe(true);
  expect(guide.includes("Not yet")).toBe(false);
});

test("the website and setup guides link to Tend on the App Store", async () => {
  for (const page of [
    "index.html",
    "phone/index.html",
    "docs/phone.html",
    "docs/install.html",
  ]) {
    const html = await readFile(new URL(page, import.meta.url), "utf8");
    expect(html).toContain(
      'href="https://apps.apple.com/app/tend-agent-gardens/id6847770979"',
    );
  }
});

test("the phone page sends Android to the latest public release", async () => {
  const phone = await readFile(
    new URL("phone/index.html", import.meta.url),
    "utf8",
  );
  expect(phone).toContain(
    'href="https://github.com/brianjmeier/tend/releases/latest"',
  );
  expect(phone).toContain(
    "https://api.github.com/repos/brianjmeier/tend/releases/latest",
  );
  expect(phone).not.toMatch(/tend(?:-app|-deprecated)\b/);
});

test("the front page asks for Tendy's emojis as it opens, unless the visitor saves data", async () => {
  const page = await readFile(new URL("index.html", import.meta.url), "utf8");
  expect(page).toContain('(loading ??= import("./tendy/morph.js")');
  expect(page).toMatch(
    /\n {6}if \(!navigator\.connection\?\.saveData\) loadEmojis\(\);/,
  );
});

test("the front page's own scripts parse", async () => {
  const page = await readFile(new URL("index.html", import.meta.url), "utf8");
  const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)];
  expect(scripts.length).toBeGreaterThan(0);
  for (const [, script] of scripts)
    expect(() => new Function(script)).not.toThrow();
});

test("a download turns Tendy into the rocket first, then the party, then the glowing one", () => {
  expect(COSTUMES.slice(0, 3)).toEqual(["shipit", "party", "avatar"]);
});

test("every costume is drawn with the same parts, so each can change into any other", async () => {
  const rig = await Bun.file(
    new URL("tendy/morph.json", import.meta.url),
  ).json();
  expect(rig.poses).toEqual(
    expect.arrayContaining(["standing", "peek", ...COSTUMES]),
  );
  for (const { pos, uv } of Object.values(rig.parts)) {
    expect(uv.length).toBe(rig.poses.length);
    expect(pos.length).toBe(rig.poses.length);
    for (const rings of pos)
      expect(rings.map((ring) => ring.length)).toEqual(
        pos[0].map((ring) => ring.length),
      );
  }
});

test("each of Tendy's eyes holds one highlight at most, alike in both and never outside the eye", async () => {
  const rig = await Bun.file(
    new URL("tendy/morph.json", import.meta.url),
  ).json();
  const shines = Object.keys(rig.parts).filter((k) => k.startsWith("shine"));
  expect(shines.toSorted()).toEqual(["shineL", "shineR"]);
  const ringOf = (part, pose) =>
    rig.parts[part].pos[rig.poses.indexOf(pose)][0];
  const between = (part, from, to, share) =>
    ringOf(part, from).map(([x, y], i) => {
      const [u, v] = ringOf(part, to)[i];
      return [x + (u - x) * share, y + (v - y) * share];
    });
  const areaOf = (ring) =>
    Math.abs(
      ring.reduce((sum, [x, y], i) => {
        const [u, v] = ring[(i + 1) % ring.length];
        return sum + x * v - u * y;
      }, 0),
    ) / 2;
  const holds = (ring, [x, y]) =>
    ring.reduce((inside, [ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length];
      const crosses =
        ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax;
      return crosses ? !inside : inside;
    }, false);
  for (const home of ["standing", "peek"])
    for (const pose of rig.poses)
      for (let share = 0; share <= 1; share += 0.05) {
        const [left, right] = ["L", "R"].map((side) => {
          const shine = between(`shine${side}`, home, pose, share);
          const middle = [0, 1].map(
            (axis) => shine.reduce((sum, p) => sum + p[axis], 0) / shine.length,
          );
          const eye = between(`eye${side}`, home, pose, share);
          expect([home, pose, side, holds(eye, middle)]).toEqual([
            home,
            pose,
            side,
            true,
          ]);
          return areaOf(shine);
        });
        expect(Math.abs(left - right)).toBeLessThan(0.1 * (left + right) + 1);
      }
});

const RELEASES = "https://github.com/brianjmeier/tend/releases/latest";

/** A page with two downloads, other things to press and an empty part, and a timer that runs when the test says so. */
const downloadLink = ({ show, attributes = "" }) => {
  const window = new Window();
  const { document, MouseEvent } = window;
  document.body.innerHTML = `<a id="download" href="${RELEASES}" ${attributes}>Download</a><a id="phone" href="phone/">Phone</a><a id="docs" href="docs/"><b>Docs</b></a><button id="theme"><svg></svg></button><div id="custom" role="button">More</div><details><summary id="summary">More</summary></details><input id="field" /><main id="empty"><p>Tendy</p></main>`;
  const left = [];
  let timer = null,
    clock = 0;
  const leaving = createLeaving({
    page: window,
    later: (done, ms) => {
      const mine = { done, ms };
      timer = mine;
      return () => {
        if (timer === mine) timer = null;
      };
    },
    now: () => clock,
  });
  document.body.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (link === null) return;
    if (link.id !== "docs") leaving.press(event, link, show, SEEN);
    if (!event.defaultPrevented) left.push(link.getAttribute("href"));
    event.preventDefault();
  });
  const pressOn =
    (id) =>
    (keys = {}) =>
      document
        .querySelector(id)
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true, ...keys }),
        );
  return {
    window,
    left,
    leaving,
    waits: () => timer?.ms ?? null,
    passWait: (late = 0) => {
      const { done, ms } = timer;
      timer = null;
      clock += ms + late;
      done();
    },
    press: pressOn("#download"),
    pressPhone: pressOn("#phone"),
    pressDocs: pressOn("#docs b"),
    pressOn: (id) => pressOn(id)(),
  };
};

test("a download waits while Tendy changes, then goes where it always went", () => {
  const page = downloadLink({ show: () => true });
  page.press();
  expect(page.left).toEqual([]);
  expect(page.waits()).toBe(SEEN);
  page.passWait();
  expect(page.left).toEqual([RELEASES]);
  expect(page.waits()).toBe(null);
});

test("a second press on a waiting download goes at once, and only once", () => {
  const page = downloadLink({ show: () => true });
  page.press();
  page.press();
  expect(page.left).toEqual([RELEASES]);
  expect(page.waits()).toBe(null);
});

test("a download goes at once when there is nothing to see or the change fails", () => {
  const broken = () => {
    throw new Error("no art");
  };
  for (const show of [() => false, broken]) {
    const page = downloadLink({ show });
    page.press();
    expect(page.left).toEqual([RELEASES]);
    expect(page.waits()).toBe(null);
  }
});

test("a second download during the header swing goes straight through", async () => {
  const html = await readFile(new URL("index.html", import.meta.url), "utf8");
  const script = [...html.matchAll(/<script>([^]*?)<\/script>/g)].at(-1)[1];
  for (const second of [".site-nav .get", ".get-it .lead"]) {
    const window = new Window({
      settings: {
        disableJavaScriptEvaluation: true,
        disableCSSFileLoading: true,
        disableJavaScriptFileLoading: true,
      },
    });
    try {
      const { document, MouseEvent } = window;
      document.write(html);
      document.querySelector("#board").getBoundingClientRect = () => ({
        top: 400,
        bottom: 800,
      });
      document.querySelector(".ask-end .card").getBoundingClientRect = () => ({
        top: 3000,
        height: 300,
      });
      // Hold the first animation frame so both presses fall in the same swing.
      const env = {
        window,
        document,
        navigator: { connection: { saveData: true } },
        innerHeight: 900,
        innerWidth: 1200,
        scrollY: 0,
        matchMedia: window.matchMedia.bind(window),
        addEventListener: window.addEventListener.bind(window),
        IntersectionObserver: window.IntersectionObserver,
        ResizeObserver: window.ResizeObserver,
        requestAnimationFrame: () => 1,
        cancelAnimationFrame: () => {},
      };
      await new Function(
        ...Object.keys(env),
        script + "\nreturn leavingReady;",
      )(...Object.values(env));
      const press = (selector) => {
        const event = new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          detail: 1,
        });
        const link = document.querySelector(selector);
        link.href = "#download";
        link.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(press(".site-nav .get")).toBe(true);
      expect(press(second)).toBe(false);
    } finally {
      await window.happyDOM.close();
    }
  }
});

test("leaving the page while the art loads cancels the download", () => {
  const page = downloadLink({ show: () => null });
  page.press();
  page.window.dispatchEvent(new page.window.Event("pagehide"));
  expect(page.waits()).toBe(null);
  expect(page.left).toEqual([]);
});

test("a download pressed before Tendy can change waits for it, and the change is seen whole", () => {
  let ready = false,
    shown = 0;
  const page = downloadLink({ show: () => (ready ? ++shown > 0 : null) });
  page.press();
  expect(page.left).toEqual([]);
  page.passWait();
  expect(page.left).toEqual([]);
  ready = true;
  page.passWait();
  expect([shown, page.waits(), page.left]).toEqual([1, SEEN, []]);
  page.passWait();
  expect(page.left).toEqual([RELEASES]);
  expect(page.waits()).toBe(null);
});

test("the whole wait stays under a second, whenever Tendy gets ready and however slow the page is", () => {
  for (const readyAfter of [1, 2, 5, 8, Infinity])
    for (const late of [0, 30]) {
      let looks = 0;
      const page = downloadLink({
        show: () => (looks++ < readyAfter ? null : true),
      });
      page.press();
      expect(page.left).toEqual([]);
      let waited = 0;
      while (page.waits() !== null && waited < 5000) {
        const still = looks <= readyAfter ? late : 0;
        waited += page.waits() + still;
        page.passWait(still);
      }
      expect(page.left).toEqual([RELEASES]);
      expect(waited).toBeGreaterThan(400);
      expect(waited).toBeLessThan(1000);
    }
  expect(LONGEST).toBeLessThan(1000);
});

test("while a download waits for Tendy, a second press goes at once and another link ends the wait", () => {
  const twice = downloadLink({ show: () => null });
  twice.press();
  twice.press();
  expect([twice.left, twice.waits()]).toEqual([[RELEASES], null]);
  const other = downloadLink({ show: () => null });
  other.press();
  other.pressDocs();
  expect([other.left, other.waits()]).toEqual([["docs/"], null]);
});

test("a download goes at once when Tendy turns out to have nothing to show", () => {
  const answers = [null, false];
  const page = downloadLink({ show: () => answers.shift() });
  page.press();
  page.passWait();
  expect([page.left, page.waits()]).toEqual([[RELEASES], null]);
});

test("a change that breaks on the way lets the waiting download go", () => {
  const page = downloadLink({ show: () => true });
  page.press();
  page.leaving.follow();
  expect(page.left).toEqual([RELEASES]);
  expect(page.waits()).toBe(null);
});

test("a press that opens another tab or saves the file never waits", () => {
  for (const keys of [
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { button: 1 },
  ]) {
    const page = downloadLink({ show: () => true });
    page.press(keys);
    expect(page.left).toEqual([RELEASES]);
    expect(page.waits()).toBe(null);
  }
  for (const attributes of ['target="_blank"', "download"]) {
    const page = downloadLink({ show: () => true, attributes });
    page.press();
    expect(page.left).toEqual([RELEASES]);
  }
});

test("a visitor who presses another link, or leaves another way, is not pulled to the download", () => {
  for (const leave of [
    (page) => page.pressDocs(),
    (page) => page.window.dispatchEvent(new page.window.Event("beforeunload")),
  ]) {
    const page = downloadLink({ show: () => true });
    page.press();
    leave(page);
    expect(page.waits()).toBe(null);
    expect(page.left).not.toContain(RELEASES);
  }
});

test("a stray tap on an empty part of the page leaves the waiting download alone", () => {
  for (const empty of ["#empty", "#empty p", "body"]) {
    const page = downloadLink({ show: () => true });
    page.press();
    page.pressOn(empty);
    expect([empty, page.waits()]).toEqual([empty, SEEN]);
    page.passWait();
    expect(page.left).toEqual([RELEASES]);
  }
});

test("pressing anything that does something ends the wait", () => {
  for (const pressed of [
    "#docs b",
    "#theme",
    "#theme svg",
    "#custom",
    "#summary",
    "#field",
  ]) {
    const page = downloadLink({ show: () => true });
    page.press();
    page.pressOn(pressed);
    expect([pressed, page.waits()]).toEqual([pressed, null]);
    expect(page.left).not.toContain(RELEASES);
  }
});

test("another download pressed during the wait goes at once, and the first is forgotten", () => {
  const page = downloadLink({ show: () => true });
  page.press();
  page.pressPhone();
  expect(page.left).toEqual(["phone/"]);
  expect(page.waits()).toBe(null);
});

/** Tendy on a page with a graphics card that draws nothing, and time that moves when the test says so. */
const tendyOnPage = async () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = '<img id="peek" />';
  const picture = document.querySelector("#peek");
  const canvas = document.createElement("canvas");
  const graphics = { lost: false };
  const answers = {
    isContextLost: () => graphics.lost,
    getShaderParameter: () => true,
    getProgramParameter: () => 0,
  };
  canvas.getContext = () =>
    new Proxy({}, { get: (_, name) => answers[name] ?? (() => ({})) });
  let frames = [],
    timers = [],
    clock = 0;
  const tendy = createTendy({
    canvas,
    image: {},
    rig: await Bun.file(new URL("tendy/morph.json", import.meta.url)).json(),
    world: {
      page: window,
      frame: (next) => frames.push(next),
      later: (done, ms) => {
        const timer = { done, ms };
        timers.push(timer);
        return () => (timers = timers.filter((other) => other !== timer));
      },
      now: () => clock,
      calm: () => false,
      density: () => 1,
    },
  });
  return {
    tendy,
    picture,
    waits: () => timers.map((timer) => timer.ms),
    click: (options) => {
      const link = document.createElement("a");
      const event = new window.MouseEvent("click", { cancelable: true });
      tendy.press(event, link, null, options);
      return event;
    },
    view: { picture, pose: "peek" },
    pass: async (ms) => {
      for (let passed = 0; passed < ms; passed += 16) {
        clock += 16;
        const now = frames;
        frames = [];
        for (const next of now) next(16);
        for (const timer of [...timers]) {
          timer.ms -= 16;
          if (timer.ms > 0) continue;
          timers = timers.filter((other) => other !== timer);
          timer.done();
        }
      }
      await Bun.sleep(0);
    },
    graphicsCard: (kind) => {
      graphics.lost = kind === "lost";
      canvas.dispatchEvent(
        new window.Event(`webglcontext${kind}`, { cancelable: true }),
      );
    },
  };
};

test("Tendy hides the picture while changed and gives it back after seven seconds", async () => {
  const { tendy, picture, view, pass } = await tendyOnPage();
  expect(tendy.next(view)).toBe(true);
  expect(tendy.worn).toBe(picture);
  expect(picture.style.visibility).toBe("hidden");
  await pass(8000);
  expect(tendy.worn).toBe(null);
  expect(picture.style.visibility).toBe("");
});

test("there is nothing to see while the browser has dropped the graphics", async () => {
  const { tendy, picture, view, graphicsCard } = await tendyOnPage();
  tendy.next(view);
  graphicsCard("lost");
  expect(tendy.next(view)).toBe(false);
  expect(picture.style.visibility).toBe("");
  graphicsCard("restored");
  expect(tendy.next(view)).toBe(true);
});

test("home is reached only when the picture is back, also after a press on the way", async () => {
  const { tendy, picture, view, pass } = await tendyOnPage();
  tendy.next(view);
  await pass(1000);
  let arrived = null;
  tendy.home().then(() => (arrived = picture.style.visibility));
  await pass(100);
  tendy.next(view);
  await pass(2000);
  expect(arrived).toBe(null);
  expect(picture.style.visibility).toBe("hidden");
  await pass(8000);
  expect(arrived).toBe("");
});

test("the costume is whole for a good while before the page leaves, within a second of the press", () => {
  expect(SEEN - CHANGE).toBeGreaterThanOrEqual(250);
  expect(SEEN).toBeLessThan(900);
});

test("a link that Tendy taps after changing waits only for what is left of the change", async () => {
  const { tendy, view, pass, click, waits } = await tendyOnPage();
  tendy.next(view);
  await pass(192);
  expect(click({ changed: true }).defaultPrevented).toBe(true);
  expect(waits()).toContain(SEEN - 192);
});
