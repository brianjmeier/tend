import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { releaseAssets, releasePages, releaseURL } from "./pages";

const first = {
  version: "1.2.0",
  stage: "Beta",
  tour: true,
  cover: "A place for <two>",
  title: 'A <meeting> & "notes"',
  summary: 'One page <script>alert(1)</script> with "friends".',
  sections: [
    {
      id: "ui",
      title: "UI",
      summary: "An <example>",
      changes: [
        { title: "Write", paragraphs: ["Choose a topic."], at: 0 },
        { title: "Review", paragraphs: ["Check <everything>."], at: 72 },
        { title: "Finish", paragraphs: ["Save."] },
      ],
    },
  ],
} as const;
const previous = { ...first, version: "1.1.0", stage: "Alpha" } as const;
const pages = releasePages([first, previous]);
const browser = new Window({
  settings: {
    disableJavaScriptEvaluation: true,
    disableJavaScriptFileLoading: true,
    disableCSSFileLoading: true,
  },
});
const page = (path: string) =>
  new browser.DOMParser().parseFromString(pages.get(path)!, "text/html");

test("the hub links to each release in editorial order without loading a player", () => {
  const hub = page("releases/index.html");
  expect(
    [...hub.querySelectorAll("main a")].map((a) => a.getAttribute("href")),
  ).toEqual(["/releases/1.2.0", "/releases/1.1.0"]);
  expect(hub.querySelector("video")).toBeNull();
  expect(hub.querySelector("main")?.textContent).toContain(first.title);
});

test("each version has its own clean URL, share image and accessible on-demand video", () => {
  for (const { version, title, summary } of [first, previous]) {
    const doc = page(`releases/${version}/index.html`);
    const url = `https://tend.brianmeier.dev/releases/${version}`;
    const media = `/releases/media/${version}`;
    expect(
      doc.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    ).toBe(url);
    expect(doc.querySelector('meta[property="og:url"]')?.content).toBe(url);
    expect(doc.querySelector('meta[property="og:image"]')?.content).toBe(
      `https://tend.brianmeier.dev${media}.jpg`,
    );
    expect(doc.querySelector('meta[name="description"]')?.content).toBe(
      summary,
    );
    expect(doc.querySelector("h1")?.textContent).toBe(title);
    expect(doc.querySelector("main script, main everything")).toBeNull();
    expect(doc.querySelectorAll("video")).toHaveLength(1);
    const video = doc.querySelector("video")!;
    expect(video.getAttribute("src")).toBe(media + ".mp4");
    expect(video.getAttribute("poster")).toBe(media + ".jpg");
    expect(video.hasAttribute("autoplay")).toBeFalse();
    expect(video.hasAttribute("controls")).toBeTrue();
    expect(video.hasAttribute("playsinline")).toBeTrue();
    expect(video.getAttribute("preload")).toBe("none");
    expect(
      video
        .querySelector('track[kind="captions"][srclang="en"]')
        ?.getAttribute("src"),
    ).toBe(media + ".vtt");
    expect(doc.querySelector(`a[href="${media}.mp4"]`)).not.toBeNull();
    expect(doc.querySelector(`a[href="${media}.vtt"]`)).not.toBeNull();
    expect(
      [...doc.querySelectorAll("[data-at]")].map((link) =>
        link.getAttribute("data-at"),
      ),
    ).toEqual(["0", "72"]);
    expect(doc.querySelector('[data-at="72"]')?.textContent).toContain("1:12");
    expect(doc.querySelector('a[href="/releases/"]')).not.toBeNull();
  }
});

test("invalid or duplicate release versions cannot write or replace pages", () => {
  expect(() => releasePages([first, first])).toThrow();
  expect(() => releasePages([{ ...first, version: "../docs" }])).toThrow();
});

test("a release link and the end of its tour require the same three-part version", () => {
  expect(() => releaseURL("")).toThrow();
  expect(() => releaseURL("../notes")).toThrow();
});

test("notes can link to the exact code or a benchmark on the project’s GitHub", () => {
  for (const path of [
    "blob/5a3eba6b7a/roles/fixer/allowance.test.ts",
    "pull/501",
  ]) {
    const source = { label: "See the <test>", path };
    const note = {
      ...first,
      sections: [
        {
          ...first.sections[0],
          changes: [{ ...first.sections[0].changes[0], source }],
        },
      ],
    };
    const html = releasePages([note]).get("releases/1.2.0/index.html")!;
    expect(html).toContain(
      `href="https://github.com/brianjmeier/tend/${path}"`,
    );
    expect(html).toContain("See the &lt;test&gt;");
  }
});

test("bad chapter positions or stages cannot appear on a release", () => {
  expect(() =>
    releasePages([{ ...first, stage: "unknown" as never }]),
  ).toThrow();
  for (const at of [-1, 2.5, NaN])
    expect(() =>
      releasePages([
        {
          ...first,
          sections: [
            {
              ...first.sections[0],
              changes: [{ ...first.sections[0].changes[0], at }],
            },
          ],
        },
      ]),
    ).toThrow();
});

test("a written release shares the hub with a tour without linking its own player or draft media", () => {
  const written = {
    ...previous,
    tour: false,
    sections: [
      {
        id: "mobile",
        title: "Mobile",
        summary: "Start on either screen",
        changes: [{ title: "Read this first", paragraphs: ["New."] }],
      },
    ],
  };
  const both = releasePages([written, first]);
  const note = both.get("releases/1.1.0/index.html")!;
  const hub = both.get("releases/index.html")!;
  expect(note).toContain('src="/releases/media/1.1.0.jpg"');
  expect(note).toContain('alt="A place for &lt;two&gt;"');
  expect(note).toContain('href="#mobile"');
  expect(note).toContain("Start on either screen");
  expect(note).not.toMatch(/<video|player[.]js|data-at|[.](mp4|vtt)/);
  expect(hub.split("</li>")[0]).not.toContain("Watch");
  expect(hub).toContain("Watch the tour");
  expect(both.get("releases/1.2.0/index.html")).toContain("player.js");
  expect(releaseAssets([written])).toEqual(["releases/media/1.1.0.jpg"]);
  const assets = releaseAssets([written, first]);
  expect(assets).toContain("releases/player.js");
  expect(assets).toContain("releases/media/1.2.0.mp4");
  expect(assets).toContain("releases/media/1.2.0.vtt");
  expect(assets).not.toContain("releases/media/1.1.0.mp4");
  expect(assets).not.toContain("releases/media/1.1.0.vtt");
});

test("a release without a tour cannot have video timestamps", () => {
  expect(() => releasePages([{ ...first, tour: false }])).toThrow();
});

test("every category links to its own changes and keeps its title if the order changes", () => {
  const topics = [
    {
      id: "quality-of-life",
      title: "Quality of life",
      summary: "Small conveniences",
      changes: [{ title: "Find words", paragraphs: ["Use search."] }],
    },
    {
      id: "quality",
      title: "Quality",
      summary: "Model checking",
      changes: [
        { title: "Review checks", paragraphs: ["Return to a commit."] },
      ],
    },
  ];
  for (const sections of [topics, topics.toReversed()]) {
    const html = releasePages([{ ...first, sections }]).get(
      "releases/1.2.0/index.html",
    )!;
    const doc = new browser.DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll(".categories a")).toHaveLength(2);
    for (const topic of topics) {
      const link = doc.querySelector(`.categories a[href="#${topic.id}"]`);
      expect(link?.querySelector("strong")?.textContent).toBe(topic.title);
      expect(link?.textContent).toContain(topic.summary);
      const group = doc.getElementById(topic.id)!;
      expect(group.querySelector("h2")?.textContent).toBe(topic.title);
      expect(group.querySelector("h3")?.textContent).toBe(
        topic.changes[0]!.title,
      );
      expect(group.querySelector('a[href="#changes"]')).not.toBeNull();
    }
  }
  for (const id of ["quality", "changes", "tour", "../bad", "two words", ""]) {
    expect(() =>
      releasePages([
        { ...first, sections: [{ ...topics[0]!, id }, topics[1]!] },
      ]),
    ).toThrow();
  }
});

test("release comparisons list only their own screenshots, preserve captions and provide full-size links", () => {
  const shot = (caption: string) => ({ caption, width: 640, height: 320 });
  const change = {
    title: "New view",
    paragraphs: ["What changed."],
    comparison: {
      labels: ["0.9.0", "1.0.0"],
      pairs: [
        {
          key: "home",
          title: "Home",
          before: shot("Old <home>"),
          after: shot("New home"),
        },
        {
          key: "find",
          title: "Find",
          before: shot("Drawer"),
          after: shot("Search page"),
        },
      ],
    },
  } as const;
  const note = {
    ...previous,
    tour: false,
    sections: [{ ...first.sections[0], changes: [change] }],
  };
  const html = releasePages([note]).get("releases/1.1.0/index.html")!;
  const doc = new browser.DOMParser().parseFromString(html, "text/html");
  expect(doc.querySelectorAll(".comparison input:checked")).toHaveLength(1);
  for (const { key, before, after } of change.comparison.pairs) {
    for (const side of ["before", "after"]) {
      const path = `releases/media/1.1.0/${key}-${side}.webp`;
      expect(releaseAssets([note])).toContain(path);
      const image = doc.querySelector(`a[href="/${path}"] img`)!;
      expect(image.getAttribute("src")).toBe("/" + path);
      expect(image.getAttribute("alt")).toBe(
        side === "before" ? before.caption : after.caption,
      );
      expect(image.getAttribute("width")).toBe("640");
      expect(image.getAttribute("height")).toBe("320");
      expect(image.getAttribute("loading")).toBe("lazy");
    }
  }
  expect(html).not.toContain("<home>");
  for (const key of ["../home", "", "home"]) {
    const pairs = [
      change.comparison.pairs[0],
      { ...change.comparison.pairs[1], key },
    ];
    const invalid = { ...change, comparison: { ...change.comparison, pairs } };
    expect(() =>
      releasePages([
        { ...note, sections: [{ ...note.sections[0]!, changes: [invalid] }] },
      ]),
    ).toThrow();
  }
});

test("diagrams keep the measurements and the safety decision readable as text", () => {
  const example = {
    title: "Test",
    paragraphs: ["Scope"],
    measurement: { label: "Reading", before: 888, after: 14 },
    flow: {
      title: "Before acting",
      steps: ["Check app", "Check target", "Click"],
      stop: "If either check fails, stop.",
    },
  };
  const release = {
    ...first,
    sections: [{ ...first.sections[0], changes: [example] }],
  };
  const html = releasePages([release]).get("releases/1.2.0/index.html")!;
  const doc = new browser.DOMParser().parseFromString(html, "text/html");
  const chart = doc.querySelector(".measurement")!;
  expect(chart.textContent).toContain("888 ms");
  expect(chart.textContent).toContain("14 ms");
  expect(doc.querySelector(".flow")?.textContent).toContain(
    "If either check fails, stop.",
  );
  expect(doc.querySelectorAll(".flow li")).toHaveLength(3);
});
