import { screenshots, text, visuals, type Visuals } from "./visuals";

type Change = Visuals & {
  readonly title: string;
  readonly paragraphs: readonly string[];
  readonly sources?: readonly {
    readonly label: string;
    readonly path: string;
  }[];
};

type Section = {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly changes: readonly Change[];
};

type Release = {
  readonly cover: string;
  readonly version: string;
  readonly stage: "Alpha" | "Beta" | "Stable";
  readonly title: string;
  readonly summary: string;
  readonly soon?: string;
  readonly before?: readonly string[];
  readonly sections: readonly Section[];
};

const site = "https://tend.brianmeier.dev";
const pathOf = (version: string) => {
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw Error(`Invalid Tend release ${version}`);
  return `/releases/${version}`;
};

const arrow = `<svg class="g" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h12m-5-5 5 5-5 5"/></svg>`;

const page = (release: Release, content: string, hub = false) => {
  const { version, stage, title, summary, soon } = release;
  const name = hub ? "Releases · Tend" : `${title} · Tend ${version} ${stage}`;
  const url = site + (hub ? "/releases/" : pathOf(version));
  const description = hub
    ? "Read what changed in each version of Tend."
    : [soon, summary].filter(Boolean).join(" ");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${text(name)}</title>
  <meta name="description" content="${text(description)}">
  <link rel="canonical" href="${url}">
  <meta property="og:type" content="${hub ? "website" : "article"}">
  <meta property="og:site_name" content="Tend">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${text(name)}">
  <meta property="og:description" content="${text(description)}">
  <meta property="og:image" content="${site}/releases/media/${version}.jpg">
  <meta property="og:image:alt" content="${text(title)} · Tend ${version}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/tendy/icon.png" type="image/png">
  <link rel="apple-touch-icon" href="/tendy/touch-icon.png">
  <link rel="stylesheet" href="/site.css">
  <link rel="stylesheet" href="/docs/docs.css">
  <link rel="stylesheet" href="/releases/releases.css">
  <script src="/site.js"></script>
</head>
<body>
  <header class="site-head">
    <div class="bar">
      <a class="wordmark" href="/" aria-label="Tend home"><i class="sprout-t"></i>end</a>
      <nav class="site-nav" aria-label="Site">
        <a href="/docs/">Docs</a>
        <a href="/releases/">Releases</a>
        <a href="https://github.com/brianjmeier/tend">GitHub</a>
      </nav>
    </div>
  </header>
  <main>${content}</main>
  <footer><div class="wrap"><span>© 2026 Tend</span><a href="https://github.com/brianjmeier/tend/blob/main/LICENSE">MIT license</a><a href="/docs/support.html">Support</a><a href="/docs/privacy.html">Privacy</a></div></footer>
</body>
</html>
`;
};

const tag = ({ version, stage, soon }: Release) =>
  `<p class="version">Tend ${version} <span>${stage}</span></p>${soon ? `<p class="soon">${text(soon)}</p>` : ""}`;

const index = (releases: readonly Release[]) =>
  `<div class="intro">
    <h1>Releases</h1>
    <img src="/tendy/standing.png" width="90" height="96" alt="">
  </div>
  <ol class="editions">${releases
    .map(
      (release, i) => `
    <li><a href="${pathOf(release.version)}">
      <img src="/releases/media/${release.version}.jpg" alt="" width="2130" height="1050"${i ? ' loading="lazy"' : ""}>
      <div>
        ${tag(release)}
        <h2>${text(release.title)}</h2>
        <p>${text(release.summary)}</p>
        <span class="open">Read the release notes ${arrow}</span>
      </div>
    </a></li>`,
    )
    .join("")}
  </ol>`;

const detail = (release: Release) => {
  const { version, title, summary, cover, before, sections } = release;
  const media = `/releases/media/${version}`;
  return `<article>
    <header class="lead">
      <div>
      ${tag(release)}
      <h1>${text(title)}</h1>
      <p id="summary">${text(summary)}</p>
      <p class="words">A Tendy is an agent. Its garden is its own space, for its board and the Tendies it starts. Home is the garden all others grow in.</p>
      </div>
      <a class="cover" href="${media}.jpg">
        <img src="${media}.jpg" alt="${text(cover)}" width="2130" height="1050">
      </a>
    </header>
    ${
      before
        ? `<div class="before">
      <h2 id="before-heading">Before you update</h2>
      <ul aria-labelledby="before-heading">${before.map((one) => `<li>${text(one)}</li>`).join("")}</ul>
    </div>`
        : ""
    }
    <nav id="changes" class="categories" aria-labelledby="category-heading">
      <h2 id="category-heading">What’s new</h2>
      <ul>${sections
        .map(
          ({ id, title, summary }) =>
            `<li><a href="#${id}"><span><strong>${text(title)}</strong>${text(summary)}</span>${arrow}</a></li>`,
        )
        .join("")}</ul>
    </nav>
    ${sections
      .map(
        ({ id, title, changes }) => `
      <section id="${id}" aria-labelledby="${id}-heading">
        <div class="topic">
          <h2 id="${id}-heading">${text(title)}</h2>
          <a href="#changes">${arrow} All categories</a>
        </div>
        <div>${changes
          .map(
            ({ title, paragraphs, sources, ...art }) => `
          <div class="change">
            <header><h3>${text(title)}</h3></header>
            ${paragraphs.map((p) => `<p>${text(p)}</p>`).join("\n")}
            ${visuals(version, title, art)}
            ${sources ? `<p class="sources">${sources.map(({ label, path }) => `<a href="https://github.com/brianjmeier/tend/${text(path)}">${text(label)}</a>`).join(" ")}</p>` : ""}
          </div>`,
          )
          .join("")}</div>
      </section>`,
      )
      .join("")}
    <a class="back" href="/releases/">${arrow} All releases</a>
  </article>`;
};

export const releasePages = (notes: readonly Release[]) => {
  const pages = new Map<string, string>();
  for (const release of notes) {
    const { version } = release;
    if (!["Alpha", "Beta", "Stable"].includes(release.stage))
      throw Error(`Unknown release stage for ${version}`);
    const ids = new Set([
      "changes",
      "summary",
      "category-heading",
      "before-heading",
    ]);
    for (const { id, changes } of release.sections) {
      if (
        !/^[a-z][a-z0-9-]*$/.test(id) ||
        ids.has(id) ||
        ids.has(id + "-heading") ||
        !changes.length
      )
        throw Error(`Invalid or duplicate release category ${id}`);
      ids.add(id);
      ids.add(id + "-heading");
    }
    screenshots(
      version,
      release.sections.flatMap((s) => s.changes),
    );
    const path = pathOf(version).slice(1) + "/index.html";
    if (pages.has(path)) throw Error(`Duplicate Tend release ${version}`);
    pages.set(path, page(release, detail(release)));
  }
  if (notes[0])
    pages.set("releases/index.html", page(notes[0], index(notes), true));
  return pages;
};

export const releaseAssets = (notes: readonly Release[]) =>
  notes.flatMap(({ version, sections }) => [
    ...screenshots(
      version,
      sections.flatMap((s) => s.changes),
    ),
    `releases/media/${version}.jpg`,
  ]);
