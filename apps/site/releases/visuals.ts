import { text } from "../frame";

type Shot = {
  readonly caption: string;
  readonly width: number;
  readonly height: number;
};

type Pair = {
  readonly key: string;
  readonly title: string;
  readonly before: Shot;
  readonly after: Shot;
};

type Comparison = {
  readonly labels: readonly [string, string];
  readonly pairs: readonly Pair[];
};

type Screens = {
  readonly title: string;
  readonly shots: readonly (Shot & {
    readonly key: string;
    readonly label: string;
  })[];
};

type Measurement = {
  readonly label: string;
  readonly before: number;
  readonly after: number;
};

type Flow = {
  readonly title: string;
  readonly steps: readonly string[];
  readonly stop?: string;
};

type Moment = {
  readonly commit: string;
  readonly what: string;
  readonly then: string;
  readonly mark?: "wrong" | "right";
};

type Timeline = {
  readonly title: string;
  readonly lanes: readonly {
    readonly label: string;
    readonly moments: readonly Moment[];
  }[];
};

export type Visuals = {
  readonly timeline?: Timeline;
  readonly comparison?: Comparison;
  readonly screens?: Screens;
  readonly measurement?: Measurement;
  readonly flow?: Flow;
};

const sides = ["before", "after"] as const;

const path = (version: string, name: string) => {
  if (!/^[a-z][a-z0-9-]*$/.test(name))
    throw Error(`Invalid screenshot name ${name}`);
  return `releases/media/${version}/${name}.webp`;
};

export const screenshots = (version: string, changes: readonly Visuals[]) => {
  const paths = changes.flatMap(({ comparison, screens }) => {
    if (comparison && !comparison.pairs.length)
      throw Error("A comparison needs two screenshots");
    if (screens && screens.shots.length < 2)
      throw Error("A sequence needs at least two screenshots");
    return [
      ...(comparison?.pairs ?? []).flatMap(({ key }) =>
        sides.map((side) => path(version, `${key}-${side}`)),
      ),
      ...(screens?.shots ?? []).map(({ key }) => path(version, key)),
    ];
  });
  const repeated = paths.find((one, i) => paths.indexOf(one) !== i);
  if (repeated) throw Error(`Repeated screenshot ${repeated}`);
  return paths;
};

const picture = (
  version: string,
  name: string,
  label: string,
  { caption, width, height }: Shot,
) => {
  const url = "/" + path(version, name);
  return `<figure>
          <figcaption><strong>${text(label)}</strong> ${text(caption)}</figcaption>
          <a href="${url}"><img width="${width}" height="${height}" loading="lazy" decoding="async" src="${url}" alt="${text(caption)}"></a>
        </figure>`;
};

const isTall = ({ width, height }: Shot) => height > width * 1.5;

const compare = (
  version: string,
  title: string,
  { labels, pairs }: Comparison,
) => {
  const multiple = pairs.length > 1;
  return `<div class="comparison" role="group" aria-label="${text(title)}">
    ${pairs
      .map(
        (pair, i) => `
    ${multiple ? `<label><input type="radio" name="pair-${text(pairs[0]!.key)}"${i === 0 ? " checked" : ""}>${text(pair.title)}</label>` : ""}
    <div class="pair${isTall(pair.after) ? " tall" : ""}">
      ${sides
        .map((side, index) =>
          picture(version, `${pair.key}-${side}`, labels[index]!, pair[side]),
        )
        .join("")}
    </div>`,
      )
      .join("")}
  </div>`;
};

const sequence = (version: string, { title, shots }: Screens) =>
  `<ol class="screens" aria-label="${text(title)}">
    ${shots
      .map((shot) => `<li>${picture(version, shot.key, shot.label, shot)}</li>`)
      .join("")}
  </ol>`;

const plot = ({ label, before, after }: Measurement) => {
  if (![before, after].every((n) => Number.isFinite(n) && n > 0))
    throw Error("Expected positive times in milliseconds");
  const row = (name: string, value: number) =>
    `<div><span>${name}</span><div class="track"><i style="width:${(100 * value) / Math.max(before, after)}%"></i></div><b>${value.toLocaleString("en-US")} ms</b></div>`;
  return `<figure class="measurement">
    <figcaption>${text(label)}</figcaption>
    ${row("Before", before)}${row("After", after)}
  </figure>`;
};

const diagram = ({ title, steps, stop }: Flow) => `<figure class="flow">
  <figcaption>${text(title)}</figcaption>
  <ol>${steps.map((step) => `<li>${text(step)}</li>`).join("")}</ol>
  ${stop ? `<p>${text(stop)}</p>` : ""}
</figure>`;

export const timeline = ({
  title,
  lanes,
}: Timeline) => `<figure class="timeline">
  <figcaption>${text(title)}</figcaption>
  ${lanes
    .map(
      ({ label, moments }) => `<div class="lane">
    <span class="name">${text(label)}</span>
    <ol>${moments
      .map(
        ({ commit, what, then, mark }) =>
          `<li${mark ? ` class="${mark}"` : ""}><b><span class="sr-only">Commit </span>${text(commit)}</b><strong>${text(what)}</strong><span>${text(then)}</span></li>`,
      )
      .join("")}</ol>
  </div>`,
    )
    .join("")}
</figure>`;

export const visuals = (
  version: string,
  title: string,
  { comparison, screens, measurement, flow, timeline: moments }: Visuals,
) =>
  (comparison ? compare(version, title, comparison) : "") +
  (screens ? sequence(version, screens) : "") +
  (measurement ? plot(measurement) : "") +
  (flow ? diagram(flow) : "") +
  (moments ? timeline(moments) : "");
