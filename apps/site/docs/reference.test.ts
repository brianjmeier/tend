import { beforeAll, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { Window } from "happy-dom";
import { roleHeld } from "../../../packages/tend/src/holding";
import { WORDS } from "../../../toolkits/garden/words";
import { shipped } from "../../../tooling/guidance";
import { qrCodeOf, qrPathOf } from "../../../packages/view/src/qr";
import { releases } from "../releases/notes";
import { COPIED, PHONE, reference } from "./reference";

let registry: Awaited<ReturnType<typeof shipped>>;
let files: Map<string, string>;

beforeAll(async () => {
  registry = await shipped();
  files = await reference(registry);
});

const browser = new Window({
  settings: {
    disableJavaScriptEvaluation: true,
    disableJavaScriptFileLoading: true,
    disableCSSFileLoading: true,
  },
});
const page = (name: string) =>
  new browser.DOMParser().parseFromString(
    files.get("docs/" + name + ".html")!,
    "text/html",
  );

test("the glossary and machine-readable reference give the full answer to every static garden.about lookup", () => {
  const glossary = page("words");
  for (const code of glossary.querySelectorAll("dd code"))
    code.replaceWith("`" + code.textContent + "`");
  const entries = [...glossary.querySelectorAll("dt")].map((term) => ({
    word: term.textContent,
    says: term.nextElementSibling!.textContent,
  }));
  expect(entries).toEqual([...WORDS]);
  expect(JSON.parse(files.get("library.json")!).words).toEqual(WORDS);
  expect(glossary.getElementById("person-s-folder")?.textContent).toBe(
    "person's folder",
  );
});

test("each role links to the same skill files it receives, with separate role instructions and shared toolkit skills", () => {
  const library = JSON.parse(files.get("library.json")!);
  const index = page("ai");
  for (const { id } of registry.roles()) {
    const held = roleHeld(registry, id);
    expect(library.roles[id].map((path: string) => files.get(path))).toEqual(
      held.skills.map((skill) => skill.body),
    );
  }
  for (const { id, skills } of registry.toolkits()) {
    for (const skill of skills)
      expect(files.get(`skills/toolkits/${id}/${skill.name}/SKILL.md`)).toBe(
        skill.body,
      );
  }
  const paths = [...files.keys()].filter((path) => path.endsWith("/SKILL.md"));
  expect(paths.length).toBeGreaterThan(0);
  for (const path of paths) {
    const copy = index.querySelector(`[data-skill="../${path}"]`)!;
    const link = index.querySelector(`a[href="../${path}"]`)!;
    const row = copy.closest("article")!;
    expect(row.id).toBe(path.split("/").slice(1, -1).join("-"));
    const summary = row.querySelector("details > summary")!;
    expect(summary.textContent?.trim()).toBeTruthy();
    expect(row.querySelector("details")!.hasAttribute("open")).toBe(false);
    expect(summary.contains(copy) || summary.contains(link)).toBe(false);
    expect(copy.getAttribute("aria-label")).toStartWith("Copy skill");
    expect(link.getAttribute("aria-label")).toStartWith("SKILL.md");
    expect(row.querySelector("details pre")?.textContent).toBe(files.get(path));
    expect(files.get("llms.txt")).toContain(path);
  }
  expect(
    page("toolkits").getElementById("shipped-list")!.textContent,
  ).toContain("computer");
  expect(page("roles").querySelector("tbody")!.textContent).toContain(
    "Read-only checkout",
  );
});

test("the launch story leads to the guide on work and what it waits for, and a shared skill is available to each role that holds every role's toolkits", async () => {
  const guide = await Bun.file(new URL("board.html", import.meta.url)).text();
  const html = new browser.DOMParser().parseFromString(guide, "text/html");
  expect(files.get("index.html")).toContain(
    'href="docs/board.html#dependencies"',
  );
  expect(html.getElementById("dependencies")).not.toBeNull();
  for (const term of ["work", "condition"]) {
    expect(html.querySelector(`a[href="words.html#${term}"]`)).not.toBeNull();
    expect(page("words").getElementById(term)).not.toBeNull();
  }
  const library = JSON.parse(files.get("library.json")!);
  const path = "skills/toolkits/garden/advising/SKILL.md";
  for (const { id } of registry.roles())
    expect([id, library.roles[id].includes(path)]).toEqual([
      id,
      registry.role(id)!.baseTools === "all",
    ]);
  expect(files.has(path)).toBe(true);
});

test("the deploy copies every file the front page asks for", async () => {
  const page = await Bun.file(new URL("../index.html", import.meta.url)).text();
  const asked = [
    ...page.matchAll(/(?:href|src)="([^"]+)"|url\("([^"]+)"\)/g),
  ].map((found) => found[1] ?? found[2]!);
  const tops = new Set(
    asked
      .filter((target) => !/^(?:https?:|#)/.test(target))
      .map((target) => target.split(/[/#]/)[0]!),
  );
  expect(
    [...tops].filter(
      (top) =>
        top !== "docs" &&
        !COPIED.includes(top) &&
        !files.has(`${top}/index.html`),
    ),
  ).toEqual([]);
});

test("Agent skills lists every guide once and each map link opens a real page and heading", async () => {
  const docs = new URL("./", import.meta.url);
  const pages = (await readdir(docs)).filter(
    (name) =>
      name.endsWith(".html") &&
      !["index.html", "ai.html", "humans.html"].includes(name),
  );
  const listed = [...page("ai").querySelectorAll("ol.plain-list a")].map(
    (link) => link.getAttribute("href"),
  );
  expect(listed.toSorted()).toEqual(pages.toSorted());
  const map = await Bun.file(new URL("humans.html", docs)).text();
  const human = new browser.DOMParser().parseFromString(map, "text/html");
  const stops = [...human.querySelectorAll(".node h3 a")].map((link) =>
    link.getAttribute("href")!,
  );
  expect(stops.length).toBeGreaterThan(10);
  for (const stop of stops) {
    const [file, heading] = stop.split("#");
    const html = await Bun.file(new URL(file!, docs)).text();
    if (heading !== undefined) expect(html).toContain(`id="${heading}"`);
  }
  for (const ref of human.querySelectorAll(".ref"))
    expect(
      human.getElementById(ref.getAttribute("href")!.slice(1)),
    ).not.toBeNull();
  for (const link of human.querySelectorAll(".link"))
    expect(link.getAttribute("aria-hidden")).toBe("true");
});

test("the built front page carries a code that opens the phone page", () => {
  const front = files.get("index.html")!;
  expect(front).not.toContain("<!-- phone -->");
  expect(front).toContain(`<path d="${qrPathOf(qrCodeOf(PHONE)!)}"`);
  expect(COPIED).toContain("phone");
});

test("the listener guides link to a playable listener demo in the public build", async () => {
  expect(COPIED).toContain("demos");
  for (const guide of ["toolkits", "own-toolkit"]) {
    const source = await Bun.file(
      new URL(guide + ".html", import.meta.url),
    ).text();
    expect(
      new browser.DOMParser()
        .parseFromString(source, "text/html")
        .querySelector('a[href="../demos/listeners/"]'),
    ).not.toBeNull();
  }
  const demo = new URL("../demos/listeners/index.html", import.meta.url);
  const doc = new browser.DOMParser().parseFromString(
    await Bun.file(demo).text(),
    "text/html",
  );
  expect(
    doc.querySelector('link[rel="stylesheet"][href="/site.css"]'),
  ).not.toBeNull();
  expect(doc.querySelector('script[src="/site.js"]')).not.toBeNull();
  const video = doc.querySelector("video")!;
  expect(doc.querySelector("noscript a")?.getAttribute("href")).toBe(
    video.getAttribute("src"),
  );
  expect(video.hasAttribute("controls")).toBe(true);
  expect(video.hasAttribute("playsinline")).toBe(true);
  for (const attribute of ["src", "poster"]) {
    const path = video.getAttribute(attribute)!;
    expect(path).toStartWith("/demos/listeners/");
    expect(
      Bun.file(new URL(".." + path, import.meta.url)).size,
    ).toBeGreaterThan(0);
  }
});

test("the website, phone and guide headers use the same theme and one home link", async () => {
  const docs = (await readdir(import.meta.dir)).filter((name) =>
    name.endsWith(".html"),
  );
  const pages = [
    "index.html",
    "phone/index.html",
    ...docs.map((name) => "docs/" + name),
  ];
  for (const name of pages) {
    const source = await Bun.file(
      new URL("../" + name, import.meta.url),
    ).text();
    const html = new browser.DOMParser().parseFromString(source, "text/html");
    const prefix = name === "index.html" ? "" : "../";
    expect(
      html.querySelector(`link[rel="stylesheet"][href="${prefix}site.css"]`),
    ).not.toBeNull();
    expect(html.querySelector(`script[src="${prefix}site.js"]`)).not.toBeNull();
    const brand = html.querySelectorAll("header a.wordmark");
    expect(brand).toHaveLength(1);
    expect(brand[0]!.getAttribute("href")).toBe(prefix || "#");
    if (name.startsWith("docs/")) {
      expect(
        html.querySelector('.docs-link[href="index.html"]')?.textContent,
      ).toBe("Docs");
    }
  }
});

test("the main download links and the final ones cover the same platforms", () => {
  const front = new browser.DOMParser().parseFromString(
    files.get("index.html")!,
    "text/html",
  );
  for (const platform of ["desktop", "ios", "android"]) {
    const links = [...front.querySelectorAll(`.downloads .lead.${platform}`)];
    expect(links).toHaveLength(2);
    const href = links[0]!.getAttribute("href");
    expect(href).toBeTruthy();
    expect(links[1]!.getAttribute("href")).toBe(href);
  }
});

test("the homepage opens the release hub and only published media reaches the public build", async () => {
  const read = (name: string) =>
    new browser.DOMParser().parseFromString(files.get(name)!, "text/html");
  expect(
    read("index.html").querySelector('.site-nav a[href="releases/"]')
      ?.textContent,
  ).toContain("Releases");
  const hub = read("releases/index.html");
  for (const { version, sections } of releases) {
    expect(hub.querySelector(`a[href="/releases/${version}"]`)).not.toBeNull();
    const note = read(`releases/${version}/index.html`);
    expect(
      [...note.querySelectorAll("section h2")].map((h) => h.textContent),
    ).toEqual(sections.map((s) => s.title));
    for (const { id, changes } of sections) {
      const group = note.getElementById(id)!;
      expect(
        [...group.querySelectorAll("h3")].map((h) => h.textContent),
      ).toEqual(changes.map((c) => c.title));
      expect(note.querySelector(`.categories a[href="#${id}"]`)).not.toBeNull();
    }
    const cover = `releases/media/${version}.jpg`;
    expect(COPIED).toContain(cover);
    expect(
      Bun.file(new URL("../" + cover, import.meta.url)).size,
    ).toBeGreaterThan(0);
  }
});

test("every script, stylesheet and picture a built page names is in the build", async () => {
  const site = new URL("../", import.meta.url);
  const isBuilt = async (path: string): Promise<boolean> =>
    files.has(path) ||
    ((COPIED.some((one) => path === one || path.startsWith(one + "/")) ||
      /^docs\/[^/]+[.](html|css|js)$/.test(path)) &&
      (await Bun.file(new URL(path, site)).exists()));
  const built = new Map([...files].filter(([path]) => /[.]html$/.test(path)));
  for (const path of new Bun.Glob(
    "{docs/*.html,phone/**/*.html,demos/**/*.html}",
  ).scanSync(site.pathname))
    if (!built.has(path))
      built.set(path, await Bun.file(new URL(path, site)).text());
  const styles = new Set<string>();
  const missing: string[] = [];
  let checked = 0;
  const ask = async (from: string, target: string): Promise<void> => {
    if (/^(?:https?:|data:|#)/.test(target)) return;
    const path = new URL(target, "http://site/" + from).pathname.slice(1);
    // The scenes are built just before the site is, and hold no hand-written name.
    if (path.startsWith("scenes/")) return;
    checked++;
    if (path.endsWith(".css")) styles.add(path);
    if (!(await isBuilt(path))) missing.push(`${from} names ${target}`);
  };
  const urls = (css: string) =>
    [...css.matchAll(/url\("?([^")]+)"?\)/g)].map((found) => found[1]!);
  for (const [path, source] of built) {
    const doc = new browser.DOMParser().parseFromString(source, "text/html");
    for (const [selector, name] of [
      ["script[src], img[src], video[src], source[src]", "src"],
      ["video[poster]", "poster"],
      [
        'link[rel="stylesheet"], link[rel~="icon"], link[rel="apple-touch-icon"]',
        "href",
      ],
    ] as const)
      for (const one of doc.querySelectorAll(selector))
        await ask(path, one.getAttribute(name)!);
    for (const style of doc.querySelectorAll("style"))
      for (const target of urls(style.textContent)) await ask(path, target);
  }
  for (const path of styles)
    if (await isBuilt(path))
      for (const target of urls(await Bun.file(new URL(path, site)).text()))
        await ask(path, target);
  expect(built.has("index.html")).toBe(true);
  expect(built.has("releases/0.1.0/index.html")).toBe(true);
  expect(checked).toBeGreaterThan(100);
  expect(missing).toEqual([]);
});

test("every release picture has the size its page reserves for it", async () => {
  let checked = 0;
  for (const { version } of releases) {
    const doc = new browser.DOMParser().parseFromString(
      files.get(`releases/${version}/index.html`)!,
      "text/html",
    );
    for (const image of doc.querySelectorAll('main img[src^="/releases/"]')) {
      const src = image.getAttribute("src")!;
      const bytes = await Bun.file(
        new URL(".." + src, import.meta.url),
      ).bytes();
      const { width, height } = await new Bun.Image(bytes).metadata();
      expect([
        src,
        image.getAttribute("width"),
        image.getAttribute("height"),
      ]).toEqual([src, String(width), String(height)]);
      checked++;
    }
    for (const clip of doc.querySelectorAll<HTMLElement>(".clip")) {
      const src = clip.querySelector("video")!.getAttribute("src")!;
      const film = Buffer.from(
        await Bun.file(new URL(".." + src, import.meta.url)).arrayBuffer(),
      );
      const track = film.indexOf("tkhd");
      const still = clip.querySelector("img")!;
      expect([
        src,
        film.readUInt16BE(track + 80),
        film.readUInt16BE(track + 84),
      ]).toEqual([
        src,
        Number(still.getAttribute("width")),
        Number(still.getAttribute("height")),
      ]);
    }
  }
  expect(checked).toBeGreaterThan(40);
});
