import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { releaseAssets, releasePages } from "./pages";

const first = {
  version: "1.2.0",
  stage: "Beta",
  cover: "A place for <two>",
  title: 'A <meeting> & "notes"',
  summary: 'One page <script>alert(1)</script> with "friends".',
  sections: [
    {
      id: "ui",
      title: "UI",
      summary: "An <example>",
      changes: [
        { title: "Write", paragraphs: ["Choose a topic."] },
        { title: "Review", paragraphs: ["Check <everything>."] },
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

test("the hub links to each release in editorial order", () => {
  const hub = page("releases/index.html");
  expect(
    [...hub.querySelectorAll("main a")].map((a) => a.getAttribute("href")),
  ).toEqual(["/releases/1.2.0", "/releases/1.1.0"]);
  expect(hub.querySelector("main")?.textContent).toContain(first.title);
});

test("each version has its own clean URL, share image and full-size cover", () => {
  for (const { version, title, summary, cover } of [first, previous]) {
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
    const image = doc.querySelector(`a[href="${media}.jpg"] img`);
    expect(image?.getAttribute("src")).toBe(media + ".jpg");
    expect(image?.getAttribute("alt")).toBe(cover);
    expect(pages.get(`releases/${version}/index.html`)).toContain(
      'alt="A place for &lt;two&gt;"',
    );
    expect(doc.querySelector('a[href="/releases/"]')).not.toBeNull();
  }
});

test("a release page loads the site’s styles before the docs’ and its own, and shows its note only where there is one", () => {
  const doc = page("releases/1.2.0/index.html");
  expect(
    [...doc.querySelectorAll('link[rel="stylesheet"]')].map((link) =>
      link.getAttribute("href"),
    ),
  ).toEqual(["/site.css", "/docs/docs.css", "/releases/releases.css"]);
  const told = releasePages([
    { ...first, soon: "Not out <yet>.", note: "No <easy> way back." },
  ]);
  for (const path of ["releases/index.html", "releases/1.2.0/index.html"]) {
    expect(told.get(path)).toContain("Not out &lt;yet&gt;.");
    expect(pages.get(path)).not.toMatch(/class="(soon|note)"/);
  }
  const preview = (from: ReadonlyMap<string, string>) =>
    from
      .get("releases/1.2.0/index.html")!
      .match(/<meta[^>]*description[^>]*>/g)!;
  expect(preview(told)).toHaveLength(2);
  for (const tag of preview(told))
    expect(tag).toContain("Not out &lt;yet&gt;. One");
  for (const tag of preview(pages)) expect(tag).not.toContain("Not out");
  expect(told.get("releases/1.2.0/index.html")).toContain(
    '<p class="note">No &lt;easy&gt; way back.</p>',
  );
});

test("invalid or duplicate release versions cannot write or replace pages", () => {
  expect(() => releasePages([first, first])).toThrow();
  for (const version of ["", "../docs"])
    expect(() => releasePages([{ ...first, version }])).toThrow();
});

test("notes can link to the exact code or a benchmark on the project’s GitHub", () => {
  for (const path of [
    "blob/5a3eba6b7a/roles/fixer/allowance.test.ts",
    "pull/501",
  ]) {
    const sources = [
      { label: "See the <test>", path },
      { label: "Read more", path: "pull/7" },
    ];
    const note = {
      ...first,
      sections: [
        {
          ...first.sections[0],
          changes: [{ ...first.sections[0].changes[0], sources }],
        },
      ],
    };
    const html = releasePages([note]).get("releases/1.2.0/index.html")!;
    expect(html).toContain(
      `href="https://github.com/brianjmeier/tend/${path}"`,
    );
    expect(html).toContain("See the &lt;test&gt;");
    expect(html).toContain('href="https://github.com/brianjmeier/tend/pull/7"');
  }
});

test("an unknown stage cannot appear on a release", () => {
  expect(() =>
    releasePages([{ ...first, stage: "unknown" as never }]),
  ).toThrow();
});

test("each release publishes only its own cover when it shows no screenshots", () => {
  expect(releaseAssets([first, previous])).toEqual([
    "releases/media/1.2.0.jpg",
    "releases/media/1.1.0.jpg",
  ]);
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
      summary: "Interrupted messages",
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
  for (const id of ["quality", "changes", "../bad", "two words", ""]) {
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
  expect(doc.querySelector(".tall")).toBeNull();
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

const releaseWith = (art: object) => ({
  ...previous,
  sections: [
    {
      ...first.sections[0],
      changes: [{ title: "Talk", paragraphs: ["Say it."], ...art }],
    },
  ],
});

test("a wide and a tall pair can sit in one comparison, each at its own size", () => {
  const pair = (key: string, width: number, height: number) => {
    const shot = { caption: key, width, height };
    return { key, title: key, before: shot, after: shot };
  };
  const note = releaseWith({
    comparison: {
      labels: ["0.9.0", "1.0.0"],
      pairs: [
        pair("mac", 972, 1044),
        pair("column", 1200, 2118),
        pair("phone", 780, 1688),
      ],
    },
  });
  const html = releasePages([note]).get("releases/1.1.0/index.html")!;
  const doc = new browser.DOMParser().parseFromString(html, "text/html");
  expect(
    [...doc.querySelectorAll(".pair")].map((one) => [
      one.querySelector("img")?.getAttribute("alt"),
      one.classList.contains("tall"),
    ]),
  ).toEqual([
    ["mac", false],
    ["column", false],
    ["phone", true],
  ]);
});

test("a wide screen in a sequence stands apart from the tall ones", () => {
  const shot = (key: string, width: number, height: number) => ({
    key,
    label: key,
    caption: key,
    width,
    height,
  });
  const shots = [shot("mac", 1328, 780), shot("phone", 780, 1688)];
  const note = releaseWith({ screens: { title: "One card", shots } });
  const html = releasePages([note]).get("releases/1.1.0/index.html")!;
  const doc = new browser.DOMParser().parseFromString(html, "text/html");
  expect(
    [...doc.querySelectorAll(".screens li")].map((one) =>
      one.classList.contains("wide"),
    ),
  ).toEqual([true, false]);
});

test("a sequence shows its screens in order, each with its own words and a full-size link", () => {
  const shot = (key: string, label: string, caption: string) => ({
    key,
    label,
    caption,
    width: 1080,
    height: 2400,
  });
  const shots = [
    shot("tap", "Tap", "The <widget>"),
    shot("speak", "Speak", "Your words appear"),
    shot("answer", "Read", "Poppy answers"),
  ];
  const screens = { title: "From <home> to an answer", shots };
  const note = releaseWith({ screens });
  const html = releasePages([note]).get("releases/1.1.0/index.html")!;
  const doc = new browser.DOMParser().parseFromString(html, "text/html");
  const list = doc.querySelector("ol.screens")!;
  expect(list.getAttribute("aria-label")).toBe(screens.title);
  expect(
    [...list.querySelectorAll("li")].map((step) => {
      const image = step.querySelector("img")!;
      expect(step.querySelector("a")?.getAttribute("href")).toBe(
        image.getAttribute("src"),
      );
      return [
        image.getAttribute("src"),
        image.getAttribute("alt"),
        image.getAttribute("width"),
        image.getAttribute("height"),
        step.querySelector("strong")?.textContent,
        step.querySelector("figcaption")?.textContent,
      ];
    }),
  ).toEqual(
    shots.map(({ key, label, caption }) => [
      `/releases/media/1.1.0/${key}.webp`,
      caption,
      "1080",
      "2400",
      label,
      `${label} ${caption}`,
    ]),
  );
  expect(html).not.toContain("<widget>");
  expect(releaseAssets([note])).toEqual([
    ...shots.map(({ key }) => `releases/media/1.1.0/${key}.webp`),
    "releases/media/1.1.0.jpg",
  ]);
  for (const bad of [
    [],
    shots.slice(1, 2),
    [shots[0], shots[0]],
    [shots[0], { ...shots[1], key: "../tap" }],
  ])
    expect(() =>
      releasePages([releaseWith({ screens: { title: "Talk", shots: bad } })]),
    ).toThrow();
});

test("a clip keeps its place with its still, loads nothing by itself and plays with the browser’s own controls", () => {
  const clips = [
    {
      key: "opening",
      label: "On <Mac>",
      caption: "Tendy lands",
      width: 1280,
      height: 800,
    },
    {
      key: "opening-phone",
      label: "On your phone",
      caption: "And here",
      width: 780,
      height: 1688,
    },
  ];
  const note = releaseWith({ clips });
  const html = releasePages([note]).get("releases/1.1.0/index.html")!;
  const doc = new browser.DOMParser().parseFromString(html, "text/html");
  expect(
    [...doc.querySelectorAll(".clip")].map((clip) => {
      const still = clip.querySelector("img")!;
      const video = clip.querySelector("video")!;
      return {
        words: clip.querySelector("figcaption")?.textContent,
        tall: clip.classList.contains("tall"),
        still: ["src", "alt", "width", "height", "loading"].map((name) =>
          still.getAttribute(name),
        ),
        video: ["src", "aria-label", "preload"].map((name) =>
          video.getAttribute(name),
        ),
        has: ["controls", "muted", "playsinline"].filter((name) =>
          video.hasAttribute(name),
        ),
        never: ["autoplay", "loop"].filter((name) => video.hasAttribute(name)),
        asks: /^data:/.test(video.getAttribute("poster")!) ? 0 : 1,
      };
    }),
  ).toEqual(
    clips.map(({ key, label, caption, width, height }, i) => ({
      words: `${label} ${caption}`,
      tall: [false, true][i]!,
      still: [
        `/releases/media/1.1.0/${key}.webp`,
        caption,
        String(width),
        String(height),
        "lazy",
      ],
      video: [`/releases/media/1.1.0/${key}.mp4`, label, "none"],
      has: ["controls", "muted", "playsinline"],
      never: [],
      asks: 0,
    })),
  );
  expect(html).not.toContain("<Mac>");
  expect(releaseAssets([note])).toEqual([
    ...clips.flatMap(({ key }) => [
      `releases/media/1.1.0/${key}.webp`,
      `releases/media/1.1.0/${key}.mp4`,
    ]),
    "releases/media/1.1.0.jpg",
  ]);
  for (const key of ["../opening", "", "opening"])
    expect(() =>
      releasePages([releaseWith({ clips: [clips[0], { ...clips[1], key }] })]),
    ).toThrow();
});

test("a clip plays by itself once the page rests on most of it, and again on a press; with reduced motion only on a press", async () => {
  const script = await Bun.file(new URL("../site.js", import.meta.url)).text();
  for (const reduced of [false, true]) {
    const { document } = new Window();
    document.write(
      '<div class="clip"><video controls aria-label="On <Mac>"></video></div>',
    );
    const film = document.querySelector("video")!;
    let played = 0;
    film.play = async () => void played++;
    let sees: ((intersectionRatio: number) => void) | null = null;
    let rests: (() => void) | null = null;
    const env = {
      document,
      localStorage: { getItem: () => null, setItem: () => {} },
      window: {
        matchMedia: (query: string) => ({
          matches: reduced && query === "(prefers-reduced-motion: reduce)",
        }),
      },
      setTimeout: (then: () => void) => void (rests = then),
      clearTimeout: () => void (rests = null),
      IntersectionObserver: class {
        constructor(
          private readonly seen: (entries: readonly object[]) => void,
          private readonly options: { readonly threshold: number },
        ) {}
        // Like a browser's, it tells only when the threshold is crossed.
        observe = () => {
          let was: boolean | null = null;
          sees = (intersectionRatio) => {
            const past = intersectionRatio >= this.options.threshold;
            if (past !== was) this.seen([{ intersectionRatio }]);
            was = past;
          };
        };
        disconnect = () => void (sees = null);
      },
    };
    new Function(...Object.keys(env), script)(...Object.values(env));
    const button = document.querySelector("button")!;
    const said = () => [
      played,
      button.textContent,
      button.getAttribute("aria-label"),
    ];
    const scrolls = (...ratios: readonly number[]) => {
      for (const ratio of ratios) sees?.(ratio);
      const rested = rests;
      rests = null;
      rested?.();
    };
    const waiting = [0, "Play", "Play: On <Mac>"];
    expect(film.controls).toBe(false);
    scrolls(0.5);
    expect(said()).toEqual(waiting);
    scrolls(0.95, 0.2);
    expect(said()).toEqual(waiting);
    scrolls(0.95);
    await Promise.resolve();
    const once = [1, "Play again", "Play again: On <Mac>"];
    expect(said()).toEqual(reduced ? waiting : once);
    if (reduced) button.click();
    await Promise.resolve();
    scrolls(0, 1);
    expect(said()).toEqual(once);
    button.click();
    expect(played).toBe(2);
  }
});

test("diagrams keep the measurements and the safety decision readable as text", () => {
  const example = {
    title: "Test",
    paragraphs: ["Scope"],
    measurements: [
      { label: "Reading", before: 888, after: 14, unit: "ms" },
      { label: "Handing over", before: 60, after: 3, unit: "s" },
    ],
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
  const charts = [...doc.querySelectorAll(".measurements .measurement")];
  expect(
    charts.map((chart) => [
      chart.querySelector("figcaption")?.textContent,
      ...[...chart.querySelectorAll("b")].map((value) => value.textContent),
    ]),
  ).toEqual([
    ["Reading", "888 ms", "14 ms"],
    ["Handing over", "60 s", "3 s"],
  ]);
  expect(doc.querySelector(".flow")?.textContent).toContain(
    "If either check fails, stop.",
  );
  expect(doc.querySelectorAll(".flow li")).toHaveLength(3);
});
