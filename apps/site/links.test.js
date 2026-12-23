import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { Window } from "happy-dom";

import { createLeaving } from "./tendy/leaving.js";
import { COSTUMES } from "./tendy/morph.js";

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
  const missing = [];
  for (const target of local) {
    const [path, heading] = target.split("#");
    const file = Bun.file(
      new URL(path.endsWith("/") ? path + "index.html" : path, root),
    );
    if (!(await file.exists())) missing.push(target);
    else if (
      heading !== undefined &&
      !(await file.text()).includes(`id="${heading}"`)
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
    for (const [, target] of html.matchAll(/href="([^"]*\/releases[^"]*)"/g))
      expect(target).toBe(
        "https://github.com/brianjmeier/tend/releases/latest",
      );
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

test("the front page neither loads nor mentions Tendy's emojis", async () => {
  const page = await readFile(new URL("index.html", import.meta.url), "utf8");
  expect(page).not.toMatch(/tendy\/(?:morph|leaving)/);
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

/** A download link on a page, with a timer that runs when the test says so. */
const downloadLink = ({ show, attributes = "" }) => {
  const { document, MouseEvent } = new Window();
  document.body.innerHTML = `<a href="${RELEASES}" ${attributes}>Download</a>`;
  const link = document.querySelector("a");
  const left = [];
  let timer = null;
  const leaving = createLeaving({
    later: (done, ms) => {
      const mine = { done, ms };
      timer = mine;
      return () => {
        if (timer === mine) timer = null;
      };
    },
  });
  link.addEventListener("click", (event) =>
    leaving.press(event, link, show, 1000),
  );
  document.body.addEventListener("click", (event) => {
    if (!event.defaultPrevented) left.push(link.getAttribute("href"));
    event.preventDefault();
  });
  return {
    left,
    leaving,
    waits: () => timer?.ms ?? null,
    passWait: () => timer.done(),
    press: (keys = {}) =>
      link.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true, ...keys }),
      ),
  };
};

test("a download waits a second while Tendy changes, then goes where it always went", () => {
  const page = downloadLink({ show: () => true });
  page.press();
  expect(page.left).toEqual([]);
  expect(page.waits()).toBe(1000);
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

test("a visitor who goes elsewhere during the wait is not pulled to the download", () => {
  const page = downloadLink({ show: () => true });
  page.press();
  page.leaving.drop();
  expect(page.waits()).toBe(null);
  expect(page.left).toEqual([]);
});
