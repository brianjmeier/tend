import { expect, test } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { Window } from "happy-dom";
import { releasePages } from "./releases/pages";
import { releases } from "./releases/notes";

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
  const generated = releasePages(releases);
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
      if (page.startsWith("docs/") && target === "../releases/") continue;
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

test("the front page's own scripts parse", async () => {
  const page = await readFile(new URL("index.html", import.meta.url), "utf8");
  const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)];
  expect(scripts.length).toBeGreaterThan(0);
  for (const [, script] of scripts)
    expect(() => new Function(script)).not.toThrow();
});

test("a press on a download is never held back, at rest or while Tendy moves", async () => {
  const html = await readFile(new URL("index.html", import.meta.url), "utf8");
  const script = [...html.matchAll(/<script>([^]*?)<\/script>/g)].at(-1)[1];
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
    // Hold the first animation frame so every press falls in the same swing.
    const env = {
      window,
      document,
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
    new Function(...Object.keys(env), script)(...Object.values(env));
    const press = (link) => {
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        detail: 1,
      });
      link.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const downloads = [
      ...document.querySelectorAll(".site-nav .get, .downloads a"),
    ];
    expect(downloads.length).toBeGreaterThan(3);
    for (const link of downloads) link.setAttribute("href", "#download");
    expect(downloads.map(press)).not.toContain(true);
    document
      .querySelector(".site-nav")
      .insertAdjacentHTML(
        "beforeend",
        '<button class="theme-toggle"></button>',
      );
    press(document.querySelector(".theme-toggle"));
    expect(downloads.map(press)).not.toContain(true);
  } finally {
    await window.happyDOM.close();
  }
});
