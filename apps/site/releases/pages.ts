import { arrow, frame, text, urlOf } from "../frame";
import { screenshots, visuals, type Visuals } from "./visuals";

type Change = Visuals & {
  readonly title: string;
  readonly paragraphs: readonly string[];
  readonly at?: number;
  readonly source?: { readonly label: string; readonly path: string };
  readonly post?: { readonly label: string; readonly slug: string };
};

type Section = {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly changes: readonly Change[];
};

type Release = {
  readonly tour: boolean;
  readonly cover: string;
  readonly version: string;
  readonly stage: "Alpha" | "Beta" | "Stable";
  readonly title: string;
  readonly summary: string;
  readonly sections: readonly Section[];
};

const pathOf = (version: string) => {
  if (!/^\d+\.\d+\.\d+$/.test(version))
    throw Error(`Invalid Tend release ${version}`);
  return `/releases/${version}`;
};
export const releaseURL = (version: string): string => urlOf(pathOf(version));

const play = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4 2.8a1 1 0 0 1 1.5-.86l9 5.2a1 1 0 0 1 0 1.72l-9 5.2A1 1 0 0 1 4 13.2Z"/></svg>`;
const page = (release: Release, content: string, hub = false) => {
  const { version, stage, title, summary } = release;
  return frame(
    {
      section: "releases",
      path: hub ? "/releases/" : pathOf(version),
      name: hub ? "Releases · Tend" : `${title} · Tend ${version} ${stage}`,
      description: hub ? "Read what changed in each version of Tend." : summary,
      image: {
        path: `/releases/media/${version}.jpg`,
        alt: `${title} · Tend ${version}`,
      },
      head:
        hub || !release.tour
          ? ""
          : '<script defer src="/releases/player.js"></script>',
    },
    content,
  );
};

const tag = ({ version, stage }: Release) =>
  `<p class="version">Tend ${version} <span>${stage}</span></p>`;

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
        <span class="open">${release.tour ? "Watch the tour and read the notes" : "Read the release notes"} ${arrow}</span>
      </div>
    </a></li>`,
    )
    .join("")}
  </ol>`;

const jump = (media: string, at: number, title: string) => {
  const time = Math.floor(at / 60) + ":" + String(at % 60).padStart(2, "0");
  return `<a class="jump" href="${media}.mp4#t=${at}" data-at="${at}"
    aria-label="Play ${text(title)} from ${time}">${play}${time}</a>`;
};

const detail = (release: Release) => {
  const { version, title, summary, sections } = release;
  const media = `/releases/media/${version}`;
  return `<article>
    <header class="lead">
      <div>
      ${tag(release)}
      <h1>${text(title)}</h1>
      <p id="summary">${text(summary)}</p>
      </div>
      ${
        release.tour
          ? ""
          : `<a class="cover" href="${media}.jpg">
        <img src="${media}.jpg" alt="${text(release.cover)}" width="2130" height="1050">
      </a>`
      }
    </header>
    ${
      release.tour
        ? `<figure class="tour">
      <video id="tour" src="${media}.mp4" poster="${media}.jpg"
        width="2130" height="1050" controls playsinline preload="none"
        aria-label="Tend ${version} tour" aria-describedby="summary">
        <track kind="captions" label="English" srclang="en" src="${media}.vtt">
        <a href="${media}.mp4">Watch the tour (MP4)</a>
      </video>
      <figcaption>
        <a href="${media}.mp4">Open video (MP4)</a>
        <a href="${media}.vtt">English captions (VTT)</a>
      </figcaption>
    </figure>`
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
            ({ title, paragraphs, at, source, post, ...art }) => `
          <div class="change">
            <header><h3>${text(title)}</h3>${at === undefined ? "" : jump(media, at, title)}</header>
            ${paragraphs.map((p) => `<p>${text(p)}</p>`).join("\n")}
            ${visuals(version, title, art)}
            ${source ? `<p><a href="https://github.com/brianjmeier/tend/${text(source.path)}">${text(source.label)}</a></p>` : ""}
            ${post ? `<p><a href="/blog/${text(post.slug)}">${text(post.label)}</a></p>` : ""}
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
    const ids = new Set(["changes", "summary", "tour", "category-heading"]);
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
      for (const { at } of changes)
        if (
          at !== undefined &&
          (!release.tour || !Number.isSafeInteger(at) || at < 0)
        )
          throw Error(
            `Expected a tour and a chapter in whole seconds for ${version}`,
          );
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

export const releaseAssets = (notes: readonly Release[]) => [
  ...(notes.some((note) => note.tour) ? ["releases/player.js"] : []),
  ...notes.flatMap(({ version, tour, sections }) => [
    ...screenshots(
      version,
      sections.flatMap((s) => s.changes),
    ),
    ...(tour ? ["jpg", "mp4", "vtt"] : ["jpg"]).map(
      (ext) => `releases/media/${version}.${ext}`,
    ),
  ]),
];
