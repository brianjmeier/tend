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

type Clip = Shot & { readonly key: string; readonly label: string };

type Measurement = {
  readonly label: string;
  readonly before: number;
  readonly after: number;
  readonly unit: "ms" | "s";
};

type Flow = {
  readonly title: string;
  readonly steps: readonly string[];
  readonly stop?: string;
};

export type Visuals = {
  readonly comparison?: Comparison;
  readonly screens?: Screens;
  readonly clips?: readonly Clip[];
  readonly measurements?: readonly Measurement[];
  readonly flow?: Flow;
};

export const text = (s: string) => Bun.escapeHTML(s);
const sides = ["before", "after"] as const;

const path = (version: string, name: string, kind = "webp") => {
  if (!/^[a-z][a-z0-9-]*$/.test(name))
    throw Error(`Invalid screenshot name ${name}`);
  return `releases/media/${version}/${name}.${kind}`;
};

export const screenshots = (version: string, changes: readonly Visuals[]) => {
  const paths = changes.flatMap(({ comparison, screens, clips }) => {
    if (comparison && !comparison.pairs.length)
      throw Error("A comparison needs two screenshots");
    if (screens && screens.shots.length < 2)
      throw Error("A sequence needs at least two screenshots");
    return [
      ...(comparison?.pairs ?? []).flatMap(({ key }) =>
        sides.map((side) => path(version, `${key}-${side}`)),
      ),
      ...(screens?.shots ?? []).map(({ key }) => path(version, key)),
      ...(clips ?? []).flatMap(({ key }) => [
        path(version, key),
        path(version, key, "mp4"),
      ]),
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
      .map(
        (shot) =>
          `<li${isTall(shot) ? "" : ' class="wide"'}>${picture(version, shot.key, shot.label, shot)}</li>`,
      )
      .join("")}
  </ol>`;

// The film lies over its still, because not every browser loads a poster late.
// An empty poster keeps Chrome from drawing grey over that still.
const CLEAR =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";

const film = (version: string, { key, label, ...shot }: Clip) =>
  `<figure class="clip${isTall(shot) ? " tall" : ""}">
    <figcaption><strong>${text(label)}</strong> ${text(shot.caption)}</figcaption>
    <div>
      <img width="${shot.width}" height="${shot.height}" loading="lazy" decoding="async" src="/${path(version, key)}" alt="${text(shot.caption)}">
      <video src="/${path(version, key, "mp4")}" aria-label="${text(label)}" poster="${CLEAR}" controls muted playsinline preload="none"></video>
    </div>
  </figure>`;

const plot = ({ label, before, after, unit }: Measurement) => {
  if (![before, after].every((n) => Number.isFinite(n) && n > 0))
    throw Error("Expected positive times");
  const row = (name: string, value: number) =>
    `<div><span>${name}</span><div class="track"><i style="width:${(100 * value) / Math.max(before, after)}%"></i></div><b>${value.toLocaleString("en-US")} ${unit}</b></div>`;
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

export const visuals = (
  version: string,
  title: string,
  { comparison, screens, clips, measurements, flow }: Visuals,
) =>
  (comparison ? compare(version, title, comparison) : "") +
  (screens ? sequence(version, screens) : "") +
  (clips
    ? `<div class="clips">${clips.map((clip) => film(version, clip)).join("")}</div>`
    : "") +
  (measurements
    ? `<div class="measurements">${measurements.map(plot).join("")}</div>`
    : "") +
  (flow ? diagram(flow) : "");
