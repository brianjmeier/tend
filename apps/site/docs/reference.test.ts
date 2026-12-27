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
    expect(copy.getAttribute("aria-label")).toStartWith("Copy skill");
    expect(link.getAttribute("aria-label")).toStartWith("SKILL.md");
    expect(copy.closest("article")?.querySelector("pre")?.textContent).toBe(
      files.get(path),
    );
    expect(files.get("llms.txt")).toContain(path);
  }
  expect(
    page("toolkits").getElementById("shipped-list")!.textContent,
  ).toContain("computer");
  expect(page("roles").querySelector("tbody")!.textContent).toContain(
    "Read-only checkout",
  );
});

test("the launch story leads to the dependency guide and the shared skill is available to each role", async () => {
  const guide = await Bun.file(new URL("board.html", import.meta.url)).text();
  const html = new browser.DOMParser().parseFromString(guide, "text/html");
  expect(files.get("index.html")).toContain(
    'href="docs/board.html#dependencies"',
  );
  expect(html.getElementById("dependencies")).not.toBeNull();
  for (const term of ["work", "dependency"]) {
    expect(html.querySelector(`a[href="words.html#${term}"]`)).not.toBeNull();
    expect(page("words").getElementById(term)).not.toBeNull();
  }
  const library = JSON.parse(files.get("library.json")!);
  const path = "skills/toolkits/garden/work-and-dependencies/SKILL.md";
  for (const { id } of registry.roles())
    expect(library.roles[id]).toContain(path);
  expect(files.get(path)).toContain("garden.peers");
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

test("the AI door lists every docs page once, and every stop on the human map opens a real page and heading", async () => {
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

test("the homepage opens the release hub and only published media reaches the public build", async () => {
  const read = (name: string) =>
    new browser.DOMParser().parseFromString(files.get(name)!, "text/html");
  expect(
    read("index.html").querySelector('.site-nav a[href="releases/"]')
      ?.textContent,
  ).toContain("Releases");
  const hub = read("releases/index.html");
  for (const { version, sections, tour } of releases) {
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
    for (const ext of ["mp4", "jpg", "vtt"]) {
      const path = `releases/media/${version}.${ext}`;
      if (!tour && ext !== "jpg") {
        expect(COPIED).not.toContain(path);
        continue;
      }
      expect(COPIED).toContain(path);
      const asset = Bun.file(new URL("../" + path, import.meta.url));
      expect(asset.size).toBeGreaterThan(0);
      if (ext === "vtt") expect(await asset.text()).toStartWith("WEBVTT");
    }
  }
});
