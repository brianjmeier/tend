import { list, struct, text, union, words, type Decoder } from "tend";

const CHANGES = { new: "added", changed: "changed", gone: "removed" } as const;

type Arrow = readonly [who: string, verb: string, what: string];
const arrowCodec: Decoder<Arrow> = {
  decode(value, where, refuse) {
    const arrow = list(text).decode(value, where, refuse);
    if (arrow.length !== 3)
      return refuse("Write each arrow as [who, verb, what].");
    return [arrow[0]!, arrow[1]!, arrow[2]!];
  },
};

type Mark = { readonly name: string; readonly is: keyof typeof CHANGES };
type Risk = { readonly at: string; readonly could: string };
export type Drawing = {
  readonly kind: "drawn";
  readonly arrows: readonly Arrow[];
  readonly marks: readonly Mark[];
  readonly risks: readonly Risk[];
};
export type Picture = Drawing | { readonly kind: "none"; readonly why: string };

export const pictureCodec = union<Picture>({
  none: { why: text },
  drawn: {
    arrows: list(arrowCodec),
    marks: list(
      struct<Mark>({ name: text, is: words(["new", "changed", "gone"]) }),
    ),
    risks: list(struct<Risk>({ at: text, could: text })),
  },
});

export const PICTURE =
  'picture: { kind: "drawn", arrows, marks, risks } draws the change, never how it lands. Give 2 to 5 arrows [who, verb, what], e.g. ["Assistant", "saves", "Draft page"], branching from one start. Use product names up to 28 characters and eight words, verbs up to four words and 28 characters. marks: at least one { name, is: "new", "changed" or "gone" }. risks: up to two { at: name, could } in at most eight words and 36 characters each. Use { kind: "none", why } when a sentence says it all, including wording, looks or an unnoticed fix.';

const namesOf = ({ arrows }: Drawing) => [
  ...new Set(arrows.flatMap(([who, , what]) => [who, what])),
];

const short = (value: string, chars: number, count: number): boolean =>
  value !== "" &&
  value === value.trim() &&
  value.length <= chars &&
  value.split(/\s+/).length <= count &&
  !/https?:|[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|\b(?:pull\s+request|your\s+yes)\b/iu.test(
    value,
  );

export const wrongPicture = (picture: Picture): string | null => {
  if (picture.kind === "none")
    return short(picture.why, 200, 200)
      ? null
      : "Say why a picture adds nothing in one line of at most 200 characters.";
  const { arrows, marks, risks } = picture;
  if (arrows.length < 2 || arrows.length > 5)
    return "Give 2 to 5 arrows showing the change.";
  for (const [, verb] of arrows) {
    if (!short(verb, 28, 4))
      return "Give each arrow a verb of at most four words and 28 characters about the product.";
  }
  const names = namesOf(picture);
  if (names.length > 6) return "Use at most six names in the picture.";
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key))
      return `Use the same spelling for the name “${name}” on every arrow.`;
    seen.add(key);
    if (
      !short(name, 28, 8) ||
      !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '&’–-]*$/u.test(name) ||
      /[a-z][A-Z]/.test(name)
    )
      return `Use a product name of up to 28 characters and eight words instead of “${name}”, not a file, code or the decision to land.`;
  }
  const parent = new Map(arrows.map(([who, , what]) => [what, who]));
  const tree =
    "Make one tree: start at one name, reach each other name once and never go back.";
  if (parent.size !== arrows.length || names.length !== arrows.length + 1)
    return tree;
  for (const name of names) {
    let at = name;
    for (let i = 0; parent.has(at); i++) {
      if (i === names.length) return tree;
      at = parent.get(at)!;
    }
  }
  if (marks.length === 0)
    return "Mark at least one name as new, changed or gone.";
  if (new Set(marks.map((mark) => mark.name)).size !== marks.length)
    return "Mark each name only once.";
  for (const name of [
    ...marks.map((mark) => mark.name),
    ...risks.map((risk) => risk.at),
  ])
    if (!names.includes(name))
      return `Replace “${name}” with a name from the arrows.`;
  if (risks.length > 2 || risks.some((risk) => !short(risk.could, 36, 8)))
    return "Give up to two risks of at most eight words and 36 characters each, without links. Keep every risk in the explanation.";
  return null;
};

export const pictureLines = ({
  arrows,
  marks,
  risks,
}: Drawing): readonly string[] => [
  ...arrows.map((arrow) => `${arrow.join(" ")}.`),
  ...marks.map(
    ({ name, is }) => `${is[0]!.toUpperCase()}${is.slice(1)}: ${name}.`,
  ),
  ...risks.map(
    ({ at, could }) =>
      `Risk at ${at}: ${could}${/[.!?]$/.test(could) ? "" : "."}`,
  ),
];

export const diagram = (title: string, picture: Drawing): string => {
  const names = namesOf(picture);
  const id = (name: string) => `"n${names.indexOf(name)}"`;
  const changed = new Map(
    picture.marks.map(({ name, is }) => [name, CHANGES[is]]),
  );
  const parts = [
    ...names.map(
      (name) =>
        `Node(${id(name)}, ${JSON.stringify(name)}, [], "", "${changed.get(name) ?? "same"}")`,
    ),
    ...picture.arrows.map(
      ([who, verb, what]) =>
        `Edge(${id(who)}, ${id(what)}, ${JSON.stringify(verb)}, "solid", "", "same")`,
    ),
    ...picture.risks.map(
      ({ at, could }) =>
        `Pin(${id(at)}, "!", ${JSON.stringify(could)}, "warn")`,
    ),
  ];
  return `Diagram(${JSON.stringify(title)}, "flow", [${parts.join(", ")}])`;
};
