export type Signed = readonly (
  | readonly [prop: string, since: number]
  | readonly [prop: string, since: number, goneAt: number]
)[];

export const goneIn = (signed: Signed): Gone =>
  signed.flatMap((one) => (one.length === 3 ? [one] : []));

export type Gone = readonly (readonly [
  prop: string,
  since: number,
  goneAt: number,
])[];

export type Shapes = readonly (readonly [
  type: string,
  at: number,
  shape: string,
])[];

export type ShapesNow = readonly (readonly [type: string, shape: string])[];

const GONE_SHAPE = "gone";

export type Signature = {
  readonly name: string;
  readonly folder: string;
  readonly signed: Signed;
  readonly gone: Gone;
  readonly now: readonly string[];
  readonly shapes: Shapes;
  readonly shapesNow: ShapesNow;
};

export type Numbered = {
  readonly number: string;
  readonly file: string;
  readonly item: string;
  readonly grow: string;
  readonly record: (folder: string) => string;
};

export const KIT_NUMBERED: Numbered = {
  number: "KIT_VERSION",
  file: "packages/kit/src/version.ts",
  item: "prop",
  grow: "Props may only grow at the end, so a stored description keeps its meaning: put it back where it was and add a new prop last.",
  record: (folder) => `parts/${folder}/${folder}.signature.ts`,
};

const shapeWrong = (
  name: string,
  recorded: readonly string[],
  now: readonly string[],
  numbered: Numbered,
): readonly string[] => {
  const at = recorded.findIndex((prop, index) => now[index] !== prop);
  if (at === -1) return [];
  const gone = recorded.find((prop) => !now.includes(prop));
  if (gone !== undefined)
    return [`${name}: "${gone}" was removed. ${numbered.grow}`];
  const there = now[at] ?? "";
  if (recorded.includes(there))
    return [`${name}: "${there}" moved. ${numbered.grow}`];
  return [`${name}: "${there}" was put in before the end. ${numbered.grow}`];
};

const grownWrong = (
  one: Signature,
  version: number,
  numbered: Numbered,
): readonly string[] => {
  const added = one.now.slice(one.signed.length);
  if (added.length === 0) return [];
  const next = version + 1;
  return [
    `${one.name} grew ${added.map((prop) => `"${prop}"`).join(", ")}. Add ${added.map((prop) => `["${prop}", ${next}]`).join(", ")} at the end of ${numbered.record(one.folder)} and raise ${numbered.number} in ${numbered.file} to ${next}.`,
  ];
};

const versionsWrong = (
  one: Signature,
  version: number,
  numbered: Numbered,
): readonly string[] =>
  one.signed.flatMap(([prop, since], index) => {
    const before = one.signed[index - 1];
    const ahead =
      since > version
        ? [
            `${one.name}: "${prop}" is recorded at ${since}, so raise ${numbered.number} in ${numbered.file} to ${since}.`,
          ]
        : [];
    const behind =
      before !== undefined && since < before[1]
        ? [
            `${one.name}: "${prop}" is recorded at ${since}, after a ${numbered.item} recorded at ${before[1]}; a ${numbered.item} added later carries a later version.`,
          ]
        : [];
    return [...ahead, ...behind];
  });

const goneWrong = (
  one: Signature,
  version: number,
  numbered: Numbered,
): readonly string[] =>
  one.gone.flatMap(([prop, since, goneAt]) => {
    const said = `${one.name}: "${prop}" is recorded as gone at ${goneAt}`;
    const signed = one.signed.find(([name]) => name === prop);
    if (signed === undefined)
      return [
        `${said}, but it was never signed: take it out of the gone record`,
      ];
    if (signed[1] !== since)
      return [
        `${said}, arriving at ${since}, but it was signed at ${signed[1]}: a gone ${numbered.item} keeps the version it arrived in`,
      ];
    if (one.now.includes(prop))
      return [
        `${said}, but it is still there: take it away, or take it out of the gone record`,
      ];
    if (goneAt <= since)
      return [
        `${said}, the version it arrived in: a ${numbered.item} leaves in a later version than it arrived in`,
      ];
    return goneAt > version
      ? [
          `${said}, so raise ${numbered.number} in ${numbered.file} to ${goneAt}.`,
        ]
      : [];
  });

const shapesWrong = (
  one: Signature,
  version: number,
  numbered: Numbered,
): readonly string[] => {
  const next = version + 1;
  const record = (type: string, shape: string, what: string) =>
    `${one.name}: type "${type}" ${what}. Record ["${type}", ${next}, "${shape}"] in ${numbered.record(one.folder)} and raise ${numbered.number} in ${numbered.file} to ${next}.`;
  const arrivedOrChanged = one.shapesNow.flatMap(([type, shape]) => {
    const recorded = one.shapes.find(([name]) => name === type);
    if (recorded === undefined || recorded[2] === GONE_SHAPE)
      return [record(type, shape, "arrived")];
    return recorded[2] === shape ? [] : [record(type, shape, "changed")];
  });
  const removed = one.shapes
    .filter(
      ([type, , shape]) =>
        shape !== GONE_SHAPE && !one.shapesNow.some(([name]) => name === type),
    )
    .map(([type]) => record(type, GONE_SHAPE, "was removed"));
  const ahead = one.shapes
    .filter(([, at]) => at > version)
    .map(
      ([type, at]) =>
        `${one.name}: type "${type}" is recorded at ${at}, so raise ${numbered.number} in ${numbered.file} to ${at}.`,
    );
  return [...arrivedOrChanged, ...removed, ...ahead];
};

const staying = (one: Signature): Signature => ({
  ...one,
  signed: one.signed.filter(
    ([prop]) => !one.gone.some(([gone]) => gone === prop),
  ),
});

export const signatureProblems = (
  parts: readonly Signature[],
  version: number,
  numbered: Numbered,
): readonly string[] => {
  const own = parts.flatMap((one) => {
    const gone = goneWrong(one, version, numbered);
    if (gone.length > 0) return gone;
    const kept = staying(one);
    const shape = shapeWrong(
      kept.name,
      kept.signed.map(([prop]) => prop),
      kept.now,
      numbered,
    );
    return [
      ...(shape.length > 0
        ? shape
        : [
            ...grownWrong(kept, version, numbered),
            ...versionsWrong(one, version, numbered),
          ]),
      ...shapesWrong(one, version, numbered),
    ];
  });
  const latest = Math.max(
    0,
    ...parts.flatMap((one) => [
      ...one.signed.map(([, since]) => since),
      ...one.shapes.map(([, at]) => at),
      ...one.gone
        .filter(([prop]) => one.signed.some(([name]) => name === prop))
        .map(([, , goneAt]) => goneAt),
    ]),
  );
  const unused =
    latest < version
      ? [
          `${numbered.number} is ${version}, but no ${numbered.item} arrived in it; it rises only when a signature grows.`,
        ]
      : [];
  return [...own, ...unused];
};
