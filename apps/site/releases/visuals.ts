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
  readonly phone?: boolean;
  readonly pairs: readonly Pair[];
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

export type Visuals = {
  readonly comparison?: Comparison;
  readonly measurement?: Measurement;
  readonly flow?: Flow;
};

const text = (s: string) => Bun.escapeHTML(s);
const sides = ["before", "after"] as const;

const path = (version: string, key: string, side: (typeof sides)[number]) => {
  if (!/^[a-z][a-z0-9-]*$/.test(key))
    throw Error(`Invalid screenshot name ${key}`);
  return `releases/media/${version}/${key}-${side}.webp`;
};

export const screenshots = (version: string, changes: readonly Visuals[]) => {
  const keys = new Set<string>();
  return changes.flatMap(({ comparison }) => {
    if (!comparison) return [];
    if (!comparison.pairs.length)
      throw Error("A comparison needs two screenshots");
    return comparison.pairs.flatMap(({ key }) => {
      if (keys.has(key)) throw Error(`Repeated screenshot ${key}`);
      keys.add(key);
      return sides.map((side) => path(version, key, side));
    });
  });
};

const compare = (
  version: string,
  title: string,
  { labels, phone, pairs }: Comparison,
) => {
  const multiple = pairs.length > 1;
  return `<div class="comparison${phone ? " phone-shots" : ""}" role="group" aria-label="${text(title)}">
    ${pairs
      .map(
        (pair, i) => `
    ${multiple ? `<label><input type="radio" name="pair-${text(pairs[0]!.key)}"${i === 0 ? " checked" : ""}>${text(pair.title)}</label>` : ""}
    <div class="pair">
      ${sides
        .map((side, index) => {
          const url = "/" + path(version, pair.key, side);
          const { width, height, caption } = pair[side];
          return `<figure>
          <figcaption><strong>${text(labels[index]!)}</strong> ${text(caption)}</figcaption>
          <a href="${url}"><img width="${width}" height="${height}" loading="lazy" decoding="async" src="${url}" alt="${text(caption)}"></a>
        </figure>`;
        })
        .join("")}
    </div>`,
      )
      .join("")}
  </div>`;
};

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

export const visuals = (
  version: string,
  title: string,
  { comparison, measurement, flow }: Visuals,
) =>
  (comparison ? compare(version, title, comparison) : "") +
  (measurement ? plot(measurement) : "") +
  (flow ? diagram(flow) : "");
