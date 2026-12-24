import {
  PAGE_ALL_WORDS,
  PAGE_CLASSES,
  PAGE_COLOURS,
  PAGE_FONTS,
  PAGE_PROSE_RUN,
  PAGE_RUN_WORDS,
  PAGE_SHOWING_WORDS,
  PAGE_TYPE,
  PAGE_TYPES,
  typeVariable,
} from "./page-look";
import type { PageBody, PageGiven } from "./view";
import {
  parseMarkdownBlocks,
  type ListItem,
  type MarkdownBlock,
} from "./markdown-blocks";

const NAMED_COLOURS = new Set(
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen canvas canvastext linktext visitedtext activetext buttonface buttontext buttonborder field fieldtext highlight highlighttext selecteditem selecteditemtext mark marktext graytext accentcolor accentcolortext activeborder activecaption appworkspace buttonhighlight buttonshadow captiontext inactiveborder inactivecaption inactivecaptiontext infobackground infotext menutext threeddarkshadow threedface threedhighlight threedlightshadow threedshadow windowframe windowtext".split(
    " ",
  ),
);

const COLOUR_ATTRIBUTES = new Set([
  "fill",
  "stroke",
  "stop-color",
  "flood-color",
  "lighting-color",
  "color",
  "bgcolor",
  "values",
  "to",
  "from",
  "by",
  "text",
  "link",
  "vlink",
  "alink",
]);

const RAW_TEXT = new Set(["script", "style", "template", "title", "textarea"]);

const UNSHOWN = new Set(["script", "style", "template", "title"]);

const BLOCKS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "br",
  "caption",
  "dd",
  "details",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "summary",
  "table",
  "td",
  "th",
  "tr",
  "ul",
  "svg",
  "text",
  "tspan",
  "g",
  "foreignobject",
  "span",
  "button",
  "label",
]);

const HEX = /#([0-9a-f]+)(?![\w-])/gi;

const FUNCTION =
  /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]*\)/gi;

const WORD = /(?<![\w.#-])[a-z]+(?![\w-])/gi;

const WEBKIT =
  /(?<![\w-])-webkit-(?:link|text|activelink|focus-ring-color)(?![\w-])/gi;

type Found = { readonly at: number; readonly colour: string };

const literalsIn = (value: string): readonly string[] => {
  const plain = value
    .replace(/"[^"]*"|'[^']*'/g, (quoted) => " ".repeat(quoted.length))
    .replace(/url\([^)]*\)|var\(\s*--[\w-]+/gi, (skipped) =>
      " ".repeat(skipped.length),
    );
  const hexes = [...plain.matchAll(HEX)]
    .filter((match) => [3, 4, 6, 8].includes(match[1]!.length))
    .map((match): Found => ({ at: match.index, colour: match[0] }));
  const functions = [...plain.matchAll(FUNCTION)].map((match): Found => ({
    at: match.index,
    colour: match[0],
  }));
  const named = [...plain.matchAll(WORD)]
    .filter((match) => NAMED_COLOURS.has(match[0].toLowerCase()))
    .map((match): Found => ({ at: match.index, colour: match[0] }));
  const webkit = [...plain.matchAll(WEBKIT)].map((match): Found => ({
    at: match.index,
    colour: match[0],
  }));
  return [...hexes, ...functions, ...named, ...webkit]
    .sort((one, other) => one.at - other.at)
    .map((found) => found.colour);
};

const DECLARATION = /([-\w]+)\s*:\s*([^;{}]+)/g;

type Rule = "colours" | "type";

type Finding = {
  readonly line: number;
  readonly what: string;
  readonly rule: Rule;
};

const RULES: Readonly<Record<Rule, string>> = {
  colours: PAGE_COLOURS,
  type: PAGE_TYPE,
};

const TYPE_VALUES: ReadonlyMap<string, readonly string[]> = new Map([
  ["font-size", PAGE_TYPES.map(typeVariable)],
  ["font-family", PAGE_FONTS.map(typeVariable)],
  ["font", []],
]);

const typeOutside = (property: string, value: string): string | null => {
  const allowed = TYPE_VALUES.get(property.toLowerCase());
  const written = value.replace(/!important/i, "").trim();
  const plain = written.replace(/\s+/g, "").toLowerCase();
  return allowed === undefined || plain === "inherit" || allowed.includes(plain)
    ? null
    : `${property}:${written}`;
};

const blanked = (css: string, pattern: RegExp): string =>
  css.replace(pattern, (skipped) => skipped.replace(/[^\n]/g, " "));

const declarationsOutside = (
  css: string,
  where: string,
  lineOf: (at: number) => number,
): readonly Finding[] =>
  [...blanked(css, /\/\*[\s\S]*?\*\//g).matchAll(DECLARATION)].flatMap(
    (match) => {
      const line = lineOf(match.index);
      const type = typeOutside(match[1]!, match[2]!);
      return [
        ...literalsIn(match[2]!).map((colour): Finding => ({
          line,
          what: `${colour} in ${where}`,
          rule: "colours",
        })),
        ...(type === null
          ? []
          : [{ line, what: `${type} in ${where}`, rule: "type" } as const]),
      ];
    },
  );

const linesFrom = (
  text: string,
  first: number,
): ((offset: number) => number) => {
  let line = first;
  let counted = 0;
  return (offset) => {
    for (; counted < offset; counted += 1)
      if (text.charCodeAt(counted) === 10) line += 1;
    return line;
  };
};

const stylesheetOutside = (css: string, line: number): readonly Finding[] =>
  declarationsOutside(css, "a <style> element", linesFrom(css, line));

const CLASS_SELECTOR = /\.(-?[_a-zA-Z][\w-]*)/g;

const classesDefinedIn = (css: string): readonly string[] =>
  [
    ...blanked(css, /\/\*[\s\S]*?\*\/|"[^"]*"|'[^']*'|url\([^)]*\)/g).matchAll(
      CLASS_SELECTOR,
    ),
  ].map((match) => match[1]!);

type Tag = {
  readonly name: string;
  readonly closing: boolean;
  readonly attributes: ReadonlyMap<string, string>;
};

type Piece = (
  | { readonly kind: "tag"; readonly tag: Tag }
  | {
      readonly kind: "text";
      readonly text: string;
      readonly raw: string | null;
    }
) & { readonly line: number };

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  hairsp: " ",
  numsp: " ",
  puncsp: " ",
  emsp13: " ",
  emsp14: " ",
  MediumSpace: " ",
  NewLine: " ",
  Tab: " ",
};

const ENTITY =
  /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));?/g;

const character = (code: number): string =>
  code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "\ufffd";

const decoded = (written: string): string =>
  written.replace(
    ENTITY,
    (
      whole,
      decimal: string | undefined,
      hex: string | undefined,
      name: string | undefined,
    ) => {
      if (decimal !== undefined) return character(Number(decimal));
      if (hex !== undefined) return character(parseInt(hex, 16));
      return ENTITIES[name ?? ""] ?? whole;
    },
  );

const ATTRIBUTE =
  /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

const attributesOf = (written: string): ReadonlyMap<string, string> =>
  new Map(
    [...written.matchAll(ATTRIBUTE)].map((match) => [
      match[1]!.toLowerCase(),
      decoded(match[2] ?? match[3] ?? match[4] ?? ""),
    ]),
  );

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/y;

const TAG_START = /^<\/?[a-zA-Z]/;

const tagAt = (html: string, at: number): RegExpExecArray | null => {
  TAG.lastIndex = at;
  return TAG.exec(html);
};

const piecesOf = (html: string): readonly Piece[] => {
  const lower = html.toLowerCase();
  const pieces: Piece[] = [];
  let at = 0;
  const lineAt = linesFrom(html, 1);
  while (at < html.length) {
    const opens = html[at] === "<" && TAG_START.test(html.slice(at, at + 3));
    const tag = opens ? tagAt(html, at) : null;
    if (opens && tag === null) {
      at = html.length;
    } else if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at + 4);
      at = end === -1 ? html.length : end + 3;
    } else if (tag !== null) {
      const name = tag[2]!.toLowerCase();
      const closing = tag[1] === "/";
      pieces.push({
        kind: "tag",
        tag: { name, closing, attributes: attributesOf(tag[3]!) },
        line: lineAt(at),
      });
      at += tag[0].length;
      if (!closing && RAW_TEXT.has(name)) {
        const end = lower.indexOf(`</${name}`, at);
        const stop = end === -1 ? html.length : end;
        pieces.push({
          kind: "text",
          text: html.slice(at, stop),
          raw: name,
          line: lineAt(at),
        });
        at = stop;
      }
    } else {
      const next = html.indexOf("<", at + 1);
      const stop = next === -1 ? html.length : next;
      pieces.push({
        kind: "text",
        text: html.slice(at, stop),
        raw: null,
        line: lineAt(at),
      });
      at = stop;
    }
  }
  return pieces;
};

export const pageIdsOf = (html: string): readonly string[] =>
  piecesOf(html)
    .flatMap((piece) =>
      piece.kind === "tag" && !piece.tag.closing
        ? [piece.tag.attributes.get("id") ?? ""]
        : [],
    )
    .filter((id) => id !== "");

const LOADED_BY: Readonly<Record<string, readonly string[]>> = {
  script: ["src"],
  link: ["href"],
  img: ["src", "srcset"],
  source: ["src", "srcset"],
  video: ["src", "poster"],
  audio: ["src"],
  track: ["src"],
  iframe: ["src"],
  frame: ["src"],
  object: ["data"],
  embed: ["src"],
  input: ["src"],
  use: ["href", "xlink:href"],
  image: ["href", "xlink:href"],
  feimage: ["href", "xlink:href"],
};

const inFile = (address: string): boolean =>
  address === "" || /^(?:data:|blob:|about:|#)/i.test(address);

const isSpace = (letter: string | undefined): boolean =>
  letter === " " ||
  letter === "\n" ||
  letter === "\t" ||
  letter === "\r" ||
  letter === "\f";

const RAW_ELEMENTS = new Set([
  "style",
  "script",
  "template",
  "textarea",
  "title",
]);

type Scanning = { at: number; steps: number; readonly found: string[] };

const searched = (
  text: string,
  needle: string,
  from: number,
  scan: { steps: number },
): number => {
  const found = text.indexOf(needle, from);
  scan.steps += (found === -1 ? text.length : found) - from;
  return found;
};

const moved = (scan: Scanning, to: number): void => {
  scan.steps += Math.max(1, to - scan.at);
  scan.at = to;
};

const spaceSkipped = (text: string, scan: Scanning): void => {
  let to = scan.at;
  while (to < text.length && isSpace(text[to])) to += 1;
  moved(scan, to);
};

const quotedTo = (text: string, scan: Scanning): string | null => {
  const quote = text[scan.at]!;
  const end = searched(text, quote, scan.at + 1, scan);
  if (end === -1) return null;
  const value = text.slice(scan.at + 1, end);
  moved(scan, end + 1);
  return value;
};

const ADDRESS_ENDS = new Set([")", "(", "'", '"']);

const cssScanned = (css: string, into: Scanning): void => {
  const lower = css.toLowerCase();
  const scan: Scanning = { at: 0, steps: 0, found: into.found };
  let url = searched(lower, "url(", 0, scan);
  let imported = searched(lower, "@import", 0, scan);
  while (url !== -1 || imported !== -1) {
    const isUrl = url !== -1 && (imported === -1 || url < imported);
    moved(scan, isUrl ? url + 4 : imported + 7);
    spaceSkipped(css, scan);
    const opens = css[scan.at];
    if (opens === '"' || opens === "'") {
      const value = quotedTo(css, scan);
      if (value === null) break;
      if (isUrl) spaceSkipped(css, scan);
      if (!isUrl || css[scan.at] === ")") scan.found.push(value.trim());
    } else if (isUrl) {
      let to = scan.at;
      while (
        to < css.length &&
        !ADDRESS_ENDS.has(css[to]!) &&
        !isSpace(css[to])
      )
        to += 1;
      const value = css.slice(scan.at, to);
      moved(scan, to);
      spaceSkipped(css, scan);
      if (css[scan.at] === ")") scan.found.push(value);
    }
    if (url !== -1 && url < scan.at)
      url = searched(lower, "url(", scan.at, scan);
    if (imported !== -1 && imported < scan.at)
      imported = searched(lower, "@import", scan.at, scan);
  }
  into.steps += scan.steps;
};

const tagAddresses = (
  name: string,
  attributes: ReadonlyMap<string, string>,
): readonly string[] =>
  (LOADED_BY[name] ?? []).flatMap((attribute) => {
    const value = attributes.get(attribute);
    if (value === undefined) return [];
    return attribute === "srcset"
      ? value.split(/,\s+/).map((one) => one.trim().split(/\s+/)[0] ?? "")
      : [value.trim()];
  });

const NAME_LETTER = /[a-zA-Z0-9:-]/;

const endsName = (letter: string): boolean =>
  isSpace(letter) || letter === "=" || letter === ">" || letter === "/";

const tagScanned = (
  html: string,
  lower: string,
  scan: Scanning,
): string | null => {
  let to = scan.at + 1;
  while (to < html.length && NAME_LETTER.test(html[to]!)) to += 1;
  const name = lower.slice(scan.at + 1, to);
  moved(scan, to);
  const attributes = new Map<string, string>();
  for (;;) {
    spaceSkipped(html, scan);
    const next = html[scan.at];
    if (next === undefined) return null;
    if (next === ">") {
      moved(scan, scan.at + 1);
      break;
    }
    if (next === "/") {
      moved(scan, scan.at + 1);
      continue;
    }
    let end = scan.at;
    while (end < html.length && !endsName(html[end]!)) end += 1;
    const attribute = lower.slice(scan.at, end);
    moved(scan, end);
    spaceSkipped(html, scan);
    if (html[scan.at] !== "=") {
      attributes.set(attribute, "");
      continue;
    }
    moved(scan, scan.at + 1);
    spaceSkipped(html, scan);
    const opens = html[scan.at];
    if (opens === '"' || opens === "'") {
      const value = quotedTo(html, scan);
      if (value === null) return null;
      attributes.set(attribute, decoded(value));
    } else {
      let stop = scan.at;
      while (stop < html.length && html[stop] !== ">" && !isSpace(html[stop]))
        stop += 1;
      attributes.set(attribute, decoded(html.slice(scan.at, stop)));
      moved(scan, stop);
    }
  }
  for (const address of tagAddresses(name, attributes))
    scan.found.push(address);
  const style = attributes.get("style");
  if (style !== undefined) cssScanned(style, scan);
  return name;
};

export const addressScan = (
  html: string,
): { readonly addresses: readonly string[]; readonly steps: number } => {
  const lower = html.toLowerCase();
  const scan: Scanning = { at: 0, steps: 0, found: [] };
  for (;;) {
    const opens = searched(html, "<", scan.at, scan);
    if (opens === -1) break;
    moved(scan, opens);
    if (html.startsWith("<!--", opens)) {
      const end = searched(html, "-->", opens + 4, scan);
      if (end === -1) break;
      moved(scan, end + 3);
      continue;
    }
    const after = html[opens + 1] ?? "";
    if (after === "/") {
      const end = searched(html, ">", opens, scan);
      if (end === -1) break;
      moved(scan, end + 1);
      continue;
    }
    if (!/[a-zA-Z]/.test(after)) {
      moved(scan, opens + 1);
      continue;
    }
    const name = tagScanned(html, lower, scan);
    if (name === null) break;
    if (RAW_ELEMENTS.has(name)) {
      const end = searched(lower, `</${name}`, scan.at, scan);
      const stop = end === -1 ? html.length : end;
      if (name === "style") cssScanned(html.slice(scan.at, stop), scan);
      moved(scan, stop);
    }
  }
  return {
    addresses: [...new Set(scan.found.filter((address) => !inFile(address)))],
    steps: scan.steps,
  };
};

export const outsideAddressesIn = (html: string): readonly string[] =>
  addressScan(html).addresses;

type Fold = { readonly closed: boolean; summary: boolean };

type Run = {
  words: number;
  showing: number;
  readonly first: string[];
  kind: string;
};

type Count = {
  prose: number;
  all: number;
  readonly run: Run;
  longest: Run;
  readonly outside: Finding[];
  readonly open: string[];
  readonly classes: ReadonlySet<string>;
};

const KINDS: Readonly<Record<string, string>> = {
  p: "paragraph",
  li: "list item",
  dd: "list item",
  dt: "list item",
  td: "table cell",
  th: "table cell",
  pre: "code block",
  blockquote: "quote",
  h1: "heading",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  h5: "heading",
  h6: "heading",
  summary: "summary",
  caption: "caption",
  figcaption: "caption",
};

const VOID = new Set(["br", "hr"]);

const FIRST_WORDS = 6;

const wordsOf = (text: string): readonly string[] =>
  decoded(text)
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));

const hidden = (folds: readonly Fold[]): boolean =>
  folds.some(
    (fold, at) => fold.closed && !(at === folds.length - 1 && fold.summary),
  );

const tagOutside = (
  tag: Tag,
  line: number,
  classes: ReadonlySet<string>,
): readonly Finding[] =>
  [...tag.attributes].flatMap(([name, value]): readonly Finding[] => {
    if (name === "style")
      return declarationsOutside(value, "a style attribute", () => line);
    if (name === "class")
      return value
        .split(/\s+/)
        .filter((one) => one !== "" && !classes.has(one))
        .map((one) => ({ line, what: `class "${one}"`, rule: "type" }));
    if (COLOUR_ATTRIBUTES.has(name))
      return literalsIn(value).length === 0
        ? []
        : [{ line, what: `${name}="${value}"`, rule: "colours" }];
    return [];
  });

const kindOf = (open: readonly string[]): string =>
  KINDS[[...open].reverse().find((name) => name in KINDS) ?? ""] ??
  "block of text";

const ended = (count: Count): void => {
  if (count.run.words > PAGE_PROSE_RUN) count.prose += count.run.showing;
  if (count.run.words > count.longest.words)
    count.longest = {
      words: count.run.words,
      showing: count.run.showing,
      first: [...count.run.first],
      kind: count.run.kind,
    };
  count.run.words = 0;
  count.run.showing = 0;
  count.run.first.length = 0;
};

const closedTo = (open: string[], name: string): void => {
  const at = open.lastIndexOf(name);
  if (at !== -1) open.length = at;
};

const tagged = (count: Count, folds: Fold[], tag: Tag, line: number): void => {
  if (BLOCKS.has(tag.name)) ended(count);
  if (tag.closing && tag.name === "details") folds.pop();
  if (tag.closing && tag.name === "summary" && folds.length > 0)
    folds[folds.length - 1]!.summary = false;
  if (tag.closing) return closedTo(count.open, tag.name);
  if (BLOCKS.has(tag.name) && !VOID.has(tag.name)) count.open.push(tag.name);
  count.outside.push(...tagOutside(tag, line, count.classes));
  if (tag.name === "details")
    folds.push({ closed: !tag.attributes.has("open"), summary: false });
  if (tag.name === "summary" && folds.length > 0)
    folds[folds.length - 1]!.summary = true;
};

const worded = (count: Count, folds: readonly Fold[], text: string): void => {
  const words = wordsOf(text);
  if (words.length === 0) return;
  if (count.run.words === 0) count.run.kind = kindOf(count.open);
  count.run.first.push(...words.slice(0, FIRST_WORDS - count.run.first.length));
  count.all += words.length;
  count.run.words += words.length;
  if (!hidden(folds)) count.run.showing += words.length;
};

const counted = (html: string): Count => {
  const pieces = piecesOf(html);
  const classes = new Set([
    ...PAGE_CLASSES,
    ...pieces.flatMap((piece) =>
      piece.kind === "text" && piece.raw === "style"
        ? classesDefinedIn(piece.text)
        : [],
    ),
  ]);
  const count: Count = {
    prose: 0,
    all: 0,
    run: { words: 0, showing: 0, first: [], kind: "" },
    longest: { words: 0, showing: 0, first: [], kind: "" },
    outside: [],
    open: [],
    classes,
  };
  const folds: Fold[] = [];
  pieces.forEach((piece) => {
    if (piece.kind === "tag")
      return tagged(count, folds, piece.tag, piece.line);
    if (piece.raw === "style")
      return void count.outside.push(
        ...stylesheetOutside(piece.text, piece.line),
      );
    if (piece.raw !== null && UNSHOWN.has(piece.raw)) return;
    worded(count, folds, piece.text);
  });
  ended(count);
  return count;
};

const escaped = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const itemHtml = (item: ListItem): string =>
  `<li>${item.map((part) => (part.kind === "text" ? escaped(part.text) : `<pre>${escaped(part.lines.join("\n"))}</pre>`)).join("")}</li>`;

const blockHtml = (block: MarkdownBlock): string => {
  switch (block.kind) {
    case "code":
      return `<pre>${escaped(block.lines.join("\n"))}</pre>`;
    case "heading":
      return `<h${block.level}>${escaped(block.text)}</h${block.level}>`;
    case "list":
      return `<ul>${block.items.map(itemHtml).join("")}</ul>`;
    case "quote":
      return `<blockquote>${escaped(block.lines.join(" "))}</blockquote>`;
    case "table":
      return `<table>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${escaped(cell)}</td>`).join("")}</tr>`).join("")}</table>`;
    case "paragraph":
      return `<p>${escaped(block.lines.join(" "))}</p>`;
    case "fold":
      return `<details><summary>${escaped(block.summary)}</summary>${block.blocks.map(blockHtml).join("")}</details>`;
  }
};

const htmlOf = (body: Exclude<PageBody, { readonly kind: "file" }>): string =>
  body.kind === "markdown"
    ? parseMarkdownBlocks(body.markdown).map(blockHtml).join("")
    : body.html;

const BOARD_IS =
  "A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again";

const ADVICE: Readonly<Record<string, string>> = {
  "table cell": "a cell holds a word or a short line",
  "code block":
    "a listing that long is reference, so put it behind <details> or give it as a file",
  summary: "a summary says in a few words what is inside",
};

const numbered = (count: number): string => count.toLocaleString("en-US");

const runOver = (run: Run): string =>
  `has a ${run.kind} of ${numbered(run.words)} words, starting "${run.first.join(" ")}…", and one holds at most ${PAGE_RUN_WORDS}: ${ADVICE[run.kind] ?? "say it in one short line"}`;

const overBounds = (count: Count): readonly string[] => [
  ...(count.prose > PAGE_SHOWING_WORDS
    ? [
        `shows ${numbered(count.prose)} words of prose before anything is pressed, and a page shows at most ${PAGE_SHOWING_WORDS} words in runs longer than ${PAGE_PROSE_RUN}`,
      ]
    : []),
  ...(count.all > PAGE_ALL_WORDS
    ? [
        `holds ${numbered(count.all)} words in all, and a page holds at most ${numbered(PAGE_ALL_WORDS)}`,
      ]
    : []),
  ...(count.longest.words > PAGE_RUN_WORDS ? [runOver(count.longest)] : []),
];

export const PAGE_CHARS = 131_072;

export const pageBodyRefusal = (
  page: string,
  body: PageBody | PageGiven,
): string | null => {
  if (body.kind === "file") return null;
  const chars =
    body.kind === "markdown" ? body.markdown.length : body.html.length;
  if (chars > PAGE_CHARS)
    return `page ${page} has ${chars} characters, and a page holds at most ${PAGE_CHARS}: keep on it only what is true now and what still runs or waits; an answered question is kept with its ask and a finished piece of work with its result, so neither is written on a page`;
  const count = counted(htmlOf(body));
  if (count.outside.length > 0) {
    const rules = (Object.keys(RULES) as Rule[])
      .filter((rule) => count.outside.some((found) => found.rule === rule))
      .map((rule) => RULES[rule]);
    return `page ${page} styles outside Tend's look: ${count.outside
      .slice(0, 3)
      .map((found) => `line ${found.line}: ${found.what}`)
      .join("; ")}. ${rules.join(". ")}`;
  }
  const over = overBounds(count);
  if (over.length === 0) return null;
  return `page ${page} ${over.join("; it ")}. ${BOARD_IS}`;
};
