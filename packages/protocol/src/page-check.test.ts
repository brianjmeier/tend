import { describe, expect, test } from "bun:test";

import {
  PAGE_ALL_WORDS,
  PAGE_COLOURS,
  PAGE_PROSE_RUN,
  PAGE_RUN_WORDS,
  PAGE_SHOWING_WORDS,
  PAGE_TYPE,
  type PageBody,
} from "./index";
import { addressScan, outsideAddressesIn, pageBodyRefusal } from "./page-check";

const html = (written: string): PageBody => ({ kind: "html", html: written });
const markdown = (written: string): PageBody => ({
  kind: "markdown",
  markdown: written,
});
const scripted = (written: string): PageBody => ({
  kind: "scripted",
  html: written,
  presses: [],
  tells: false,
});

const sentence = (words: number, word = "alder"): string =>
  Array.from({ length: words }, () => word).join(" ");

const lines = (count: number, words: number): string =>
  Array.from({ length: count }, () => `<li>${sentence(words)}</li>`).join("");

const paragraphs = (count: number, words: number): string =>
  Array.from({ length: count }, () => `<p>${sentence(words)}</p>`).join("");

const label = (words: number, at: number): string =>
  [`Rowan${at}`, ...Array.from({ length: words - 1 }, () => "pine")].join(" ");

const chips = (count: number, words: number, from: number): string =>
  Array.from(
    { length: count },
    (_, at) => `<span class="tone-plain">${label(words, from + at)}</span>`,
  ).join("");

const HUB = [
  `<div class="tone-plain">${label(10, 0)}</div>`,
  ...Array.from(
    { length: 6 },
    (_, at) => `<div class="tone-plain">${label(10, at + 1)}</div>`,
  ),
  ...Array.from(
    { length: 6 },
    (_, at) =>
      `<section><h3>${label(8, 10 + at)}</h3><div><span class="tone-good">closes</span>${chips(3, 3, 20 + at * 10)}</div><div><span class="tone-waits">blocked on</span>${chips(2, 3, 25 + at * 10)}</div></section>`,
  ),
  ...Array.from(
    { length: 7 },
    (_, at) =>
      `<section><h3>${label(2, 100 + at)}</h3><div>${chips(12, 6, 200 + at * 20)}</div></section>`,
  ),
].join("");

const labelsOf = (page: string): readonly string[] =>
  [...page.matchAll(/>([^<>]+)</g)].map((match) => match[1]!);

describe("a page that names its own colours is refused, with what to write instead", () => {
  test("a hex, an rgb(), an hsl() and a named colour in a style attribute are each refused, naming the colour and where it is", () => {
    const refusals = [
      "#f4e3c1",
      "#fff",
      "rgb(20 30 40)",
      "rgba(0,0,0,0.5)",
      "hsl(120 40% 50%)",
      "white",
      "Black",
    ].map((colour) =>
      pageBodyRefusal(
        "plan",
        html(`<div style="background: ${colour}; padding: 4px">Alder</div>`),
      ),
    );
    expect(refusals).toEqual(
      [
        "#f4e3c1",
        "#fff",
        "rgb(20 30 40)",
        "rgba(0,0,0,0.5)",
        "hsl(120 40% 50%)",
        "white",
        "Black",
      ].map(
        (colour) =>
          `page plan styles outside Tend's look: line 1: ${colour} in a style attribute. ${PAGE_COLOURS}`,
      ),
    );
  });

  test("a colour in a <style> element and in an svg presentation attribute is refused, and the refusal names the first three it found", () => {
    const page = `<style>.lane { border: 1px solid #c0ffee; color: navy }</style><svg><rect fill="lightyellow" stroke="none"/><stop stop-color="red"/></svg><table bgcolor="#eee"></table>`;
    expect(pageBodyRefusal("plan", html(page))).toBe(
      `page plan styles outside Tend's look: line 1: #c0ffee in a <style> element; line 1: navy in a <style> element; line 1: fill="lightyellow". ${PAGE_COLOURS}`,
    );
  });

  test("a scripted page is held to the same colours", () => {
    expect(
      pageBodyRefusal(
        "plan",
        scripted(
          `<p style="color:#333">Birch</p><script>document.body.style.color = "red"</script>`,
        ),
      ),
    ).toBe(
      `page plan styles outside Tend's look: line 1: #333 in a style attribute. ${PAGE_COLOURS}`,
    );
  });

  test("Tend's custom properties, the tone classes, currentColor, transparent, inherit and none pass, as do words that only look like colours", () => {
    const page = [
      `<style>.lane { border: 1px solid var(--line); background: var(--tone-good-fill); color: var(--ink) } .tan-label:hover { color: currentColor } #ab12 { outline: none }</style>`,
      `<div class="tone-warn" style="border-color: var(--tone-warn-edge); background: transparent; color: inherit">Cedar waits on red tape</div>`,
      `<svg><rect class="tone-good" fill="currentColor" stroke="none"/><path fill="url(#fade)" stroke="var(--line)"/><text font-family="'Snow White'">Alder</text></svg>`,
      `<p>The #1 colour is green, and white paper is fine to mention.</p>`,
    ].join("");
    expect(pageBodyRefusal("plan", html(page))).toBeNull();
  });

  test("an entity-written colour is decoded before it is checked and named, and svg animation, the body's colour attributes and the system colours are refused", () => {
    const page = (written: string) => pageBodyRefusal("plan", html(written));
    expect([
      page(`<div style="color:&#35;f00">Alder</div>`),
      page(`<div style="color:&#x72;ed">Alder</div>`),
      page(
        `<svg><animate attributeName="fill" values="red;blue"/><set attributeName="fill" to="navy"/></svg>`,
      ),
      page(`<body text="black" link="blue"><p>Alder</p></body>`),
      page(`<p style="color: Highlight; background: -webkit-link">Alder</p>`),
      page(`<p style="transition: background 1s">Alder</p>`),
    ]).toEqual([
      `page plan styles outside Tend's look: line 1: #f00 in a style attribute. ${PAGE_COLOURS}`,
      `page plan styles outside Tend's look: line 1: red in a style attribute. ${PAGE_COLOURS}`,
      `page plan styles outside Tend's look: line 1: values="red;blue"; line 1: to="navy". ${PAGE_COLOURS}`,
      `page plan styles outside Tend's look: line 1: text="black"; line 1: link="blue". ${PAGE_COLOURS}`,
      `page plan styles outside Tend's look: line 1: Highlight in a style attribute; line 1: -webkit-link in a style attribute. ${PAGE_COLOURS}`,
      null,
    ]);
  });

  test("markdown lets no html through, so html written in it names no colour", () => {
    expect(
      pageBodyRefusal("plan", markdown(`<span style="color:red">Alder</span>`)),
    ).toBeNull();
  });
});

describe("a page that sets its own type or uses a class nothing defines is refused, naming the line and what Tend gives instead", () => {
  test("a font-size, font-family or font written out, in a style attribute or a <style> element, is refused at its line", () => {
    const page = [
      `<p>Alder</p>`,
      `<p style="font-size: 13px">Birch</p>`,
      `<style>`,
      `.lane { display: grid }`,
      `.lane h3 { font-family: Helvetica, sans-serif }`,
      `pre { font: 11px/1.4 monospace }`,
      `</style>`,
    ].join("\n");
    expect(pageBodyRefusal("plan", html(page))).toBe(
      `page plan styles outside Tend's look: line 2: font-size:13px in a style attribute; line 5: font-family:Helvetica, sans-serif in a <style> element; line 6: font:11px/1.4 monospace in a <style> element. ${PAGE_TYPE}`,
    );
  });

  test("Tend's type and font variables and inherit pass, and a variable Tend does not give is refused", () => {
    const kept = [
      `<p style="font-size: var(--meta)">Alder</p>`,
      `<style>code { font-family: var(--mono) } .lane { font: inherit; font-size: var(--heading) !important }</style>`,
      `<p class="lane">Birch</p>`,
    ].join("\n");
    expect([
      pageBodyRefusal("plan", html(kept)),
      pageBodyRefusal(
        "plan",
        html(`<p style="font-size: var(--big)">Alder</p>`),
      ),
    ]).toEqual([
      null,
      `page plan styles outside Tend's look: line 1: font-size:var(--big) in a style attribute. ${PAGE_TYPE}`,
    ]);
  });

  test("font takes only inherit: a font made of Tend's own variables is refused, with the rule that sets size and family apart", () => {
    expect(
      pageBodyRefusal(
        "plan",
        html(`<p style="font: var(--meta) var(--mono)">Alder</p>`),
      ),
    ).toBe(
      `page plan styles outside Tend's look: line 1: font:var(--meta) var(--mono) in a style attribute. ${PAGE_TYPE}`,
    );
    expect(PAGE_TYPE).toContain("font takes only inherit");
  });

  test("a property that only shares a name with something every object has, such as constructor, is no type and passes", () => {
    expect(
      pageBodyRefusal(
        "plan",
        html(
          [
            `<p style="constructor: 1">Alder</p>`,
            `<style>.constructor:hover { toString: 2 }</style>`,
          ].join("\n"),
        ),
      ),
    ).toBeNull();
  });

  test("a class that is not a tone, not quiet and not defined by the page's own <style>, wherever that <style> stands, is refused at its line", () => {
    const page = [
      `<div class="lane tone-good">Alder</div>`,
      `<p class="quiet">Birch</p>`,
      `<span class="text-sm  bg-gray-100">Cedar</span>`,
      `<svg><rect class="node"/></svg>`,
      `<style>.lane { display: grid } svg .node { stroke: var(--line) }</style>`,
    ].join("\n");
    expect(pageBodyRefusal("plan", html(page))).toBe(
      `page plan styles outside Tend's look: line 3: class "text-sm"; line 3: class "bg-gray-100". ${PAGE_TYPE}`,
    );
  });

  test("a page that names its own colours and its own type is told both rules, with the first three it found in the order they stand", () => {
    const page = [
      `<div class="card">Alder</div>`,
      `<p style="color: #fff; font-family: Georgia">Birch</p>`,
      `<p class="pill">Cedar</p>`,
    ].join("\n");
    expect(pageBodyRefusal("plan", html(page))).toBe(
      `page plan styles outside Tend's look: line 1: class "card"; line 2: #fff in a style attribute; line 2: font-family:Georgia in a style attribute. ${PAGE_COLOURS}. ${PAGE_TYPE}`,
    );
  });

  test("a scripted page's markup is held to the same classes, and a class only its script names is not read", () => {
    const page = `<p class="hint">Alder</p><script>document.body.className = "anything"</script>`;
    expect(pageBodyRefusal("plan", scripted(page))).toBe(
      `page plan styles outside Tend's look: line 1: class "hint". ${PAGE_TYPE}`,
    );
  });
});

describe("a page is not an essay", () => {
  const PROSE = `a page shows at most ${PAGE_SHOWING_WORDS} words in runs longer than ${PAGE_PROSE_RUN}`;

  test(`a page showing ${PAGE_SHOWING_WORDS} words of prose is kept, and one more is refused with the count against the bound and what a board is for`, () => {
    const at = html(paragraphs(10, 20));
    const over = html(`${paragraphs(9, 20)}<p>${sentence(21)}</p>`);
    expect([
      pageBodyRefusal("notes", at),
      pageBodyRefusal("notes", over),
    ]).toEqual([
      null,
      `page notes shows ${PAGE_SHOWING_WORDS + 1} words of prose before anything is pressed, and ${PROSE}. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
    ]);
  });

  test(`a map of labels, cards and chips showing hundreds of words in runs of ${PAGE_PROSE_RUN} or fewer is kept, and the same words written as paragraphs are refused`, () => {
    const words = labelsOf(HUB).join(" ").split(" ");
    const asParagraphs = Array.from(
      { length: Math.ceil(words.length / 30) },
      (_, at) => `<p>${words.slice(at * 30, at * 30 + 30).join(" ")}</p>`,
    ).join("");
    expect([
      words.length,
      pageBodyRefusal("notes", html(HUB)),
      pageBodyRefusal("notes", html(asParagraphs)),
    ]).toEqual([
      744,
      null,
      `page notes shows 744 words of prose before anything is pressed, and ${PROSE}. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
    ]);
  });

  test(`an essay cut into ${PAGE_PROSE_RUN}-word paragraphs passes the prose bound and is stopped only by the ceiling of ${PAGE_ALL_WORDS.toLocaleString("en-US")} words in all`, () => {
    expect([
      pageBodyRefusal("notes", html(paragraphs(100, PAGE_PROSE_RUN))),
      pageBodyRefusal("notes", html(paragraphs(101, PAGE_PROSE_RUN))),
    ]).toEqual([
      null,
      `page notes holds 1,212 words in all, and a page holds at most ${PAGE_ALL_WORDS.toLocaleString("en-US")}. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
    ]);
  });

  test("prose inside a closed fold does not show, its summary does, and an open fold's prose shows", () => {
    const folded = (open: string) =>
      html(
        `<p>Alder</p><details${open}><summary>Birch notes</summary>${paragraphs(15, 20)}</details>`,
      );
    expect([
      pageBodyRefusal("notes", folded("")),
      pageBodyRefusal("notes", folded(" open"))?.startsWith(
        "page notes shows 300 words of prose before anything is pressed",
      ),
    ]).toEqual([null, true]);
  });

  test(`a page holding more than ${PAGE_ALL_WORDS.toLocaleString("en-US")} words, folds and labels included, is refused`, () => {
    const fold = (index: number) =>
      `<details><summary>Part ${index}</summary><ul>${lines(10, 10)}</ul></details>`;
    const page = html(
      Array.from({ length: 13 }, (_, index) => fold(index)).join(""),
    );
    expect(pageBodyRefusal("notes", page)).toBe(
      `page notes holds 1,326 words in all, and a page holds at most ${PAGE_ALL_WORDS.toLocaleString("en-US")}. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
    );
  });

  test(`a block of text over ${PAGE_RUN_WORDS} words is refused, even in a fold, naming its kind and first words and what to do with that kind, and a table's cells count each on their own`, () => {
    const code = [
      "```",
      ...Array.from({ length: 60 }, (_, at) => `row ${at} ok`),
      "```",
    ].join("\n");
    const refusals = [
      html(`<p>${sentence(PAGE_RUN_WORDS)}</p>`),
      html(
        `<details><summary>More</summary><ul><li>${sentence(PAGE_RUN_WORDS + 1, "birch")}</li></ul></details>`,
      ),
      html(
        `<table><tr><td>${sentence(30)}</td><td>${sentence(30)}</td></tr></table>`,
      ),
      html(`<table><tr><td>${sentence(45, "cedar")}</td></tr></table>`),
      markdown(code),
    ].map((page) => pageBodyRefusal("notes", page));
    expect(refusals).toEqual([
      null,
      `page notes has a list item of ${PAGE_RUN_WORDS + 1} words, starting "birch birch birch birch birch birch…", and one holds at most ${PAGE_RUN_WORDS}: say it in one short line. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
      null,
      `page notes has a table cell of 45 words, starting "cedar cedar cedar cedar cedar cedar…", and one holds at most ${PAGE_RUN_WORDS}: a cell holds a word or a short line. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
      `page notes has a code block of 180 words, starting "row 0 ok row 1 ok…", and one holds at most ${PAGE_RUN_WORDS}: a listing that long is reference, so put it behind <details> or give it as a file. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
    ]);
  });

  test("a table of sixty rows of short cells is labels and is kept", () => {
    const rows = Array.from(
      { length: 60 },
      (_, at) => `<tr><td>Alder ${at}</td><td>ok</td><td>3 min</td></tr>`,
    ).join("");
    expect(
      pageBodyRefusal("notes", html(`<p>Sixty runs</p><table>${rows}</table>`)),
    ).toBeNull();
  });

  test("over several bounds at once, the refusal names each", () => {
    expect(pageBodyRefusal("notes", html(`<p>${sentence(250)}</p>`))).toBe(
      `page notes shows 250 words of prose before anything is pressed, and ${PROSE}; it has a paragraph of 250 words, starting "alder alder alder alder alder alder…", and one holds at most ${PAGE_RUN_WORDS}: say it in one short line. A board is a picture, a table, or one short line per item: put reference behind <details> with a <summary> that says what is inside, and draw the page again`,
    );
  });

  test("a <textarea>'s words show and count, and words joined by entity spaces are words apart", () => {
    const spaced = "alder&#32;birch&ensp;cedar&emsp;".repeat(20);
    expect([
      pageBodyRefusal(
        "notes",
        html(`<textarea>${sentence(250)}</textarea>`),
      )?.startsWith("page notes shows 250 words of prose"),
      pageBodyRefusal("notes", html(`<p>${spaced}</p>`))?.startsWith(
        `page notes has a paragraph of 60 words, starting "alder birch cedar alder birch cedar…"`,
      ),
    ]).toEqual([true, true]);
  });

  test("a scripted page counts the words its html holds as written, and not its scripts", () => {
    const script = `<script>const said = "${sentence(400)}"</script>`;
    expect([
      pageBodyRefusal("notes", scripted(`<p>Alder</p>${script}`)),
      pageBodyRefusal("notes", scripted(`<p>${sentence(201)}</p>`))?.startsWith(
        "page notes shows 201 words of prose",
      ),
    ]).toEqual([null, true]);
  });

  test("markdown is counted as it is drawn, and holds a fold written as <details> with a <summary> line", () => {
    const list = Array.from(
      { length: 30 },
      (_, index) => `- ${sentence(13)} ${index}`,
    ).join("\n");
    const folded = `# Twelve tickets\n\nAll twelve are read.\n\n<details>\n<summary>What each one says</summary>\n\n${list}\n\n</details>\n`;
    const unfolded = `# Twelve tickets\n\n${list}\n`;
    expect([
      pageBodyRefusal("notes", markdown(folded)),
      pageBodyRefusal("notes", markdown(unfolded))?.startsWith(
        "page notes shows 420 words of prose before anything is pressed",
      ),
    ]).toEqual([null, true]);
  });
});

test("a page of 131,072 characters made of nothing but tags is read in one pass", () => {
  const started = performance.now();
  pageBodyRefusal("notes", html("<b>".repeat(131_072 / 3)));
  pageBodyRefusal("notes", html(`<style>${"<".repeat(131_000)}`));
  expect(performance.now() - started).toBeLessThan(500);
});

test("a page of 131,072 characters whose tags never close, as '<a\"' or \"<a '\" over and over, is read in one pass", () => {
  const started = performance.now();
  pageBodyRefusal("notes", html(`<a"`.repeat(131_072 / 3)));
  pageBodyRefusal("notes", html(`<a '`.repeat(131_072 / 4)));
  expect(performance.now() - started).toBeLessThan(2000);
});

describe("what a page drawn from a file asks for from outside it", () => {
  test("names each address outside the file once, in the order it is written, from tags, styles and style attributes", () => {
    const html = `<!doctype html><html><head>
<link rel="stylesheet" href="https://fonts.example/juniper.css">
<script src="/vendor/app.js"></script>
<style>@import url("theme.css"); nav { background: url('img/leaf.png') } .x { background: url(data:image/png;base64,AAAA) }</style>
</head><body>
<img src="logo.png" srcset="logo@2x.png 2x, data:image/png;base64,AA 3x">
<div style="background-image: url(https://cdn.example/bg.jpg)"></div>
<a href="https://juniper.example/help">Help</a><a href="#orders">Orders</a>
<img src="data:image/png;base64,AAAA"><img src="logo.png">
<iframe src="https://maps.example/embed"></iframe>
<svg><use href="#leaf"></use><image href="tree.svg"></image></svg>
</body></html>`;
    expect(outsideAddressesIn(html)).toEqual([
      "https://fonts.example/juniper.css",
      "/vendor/app.js",
      "theme.css",
      "img/leaf.png",
      "logo.png",
      "logo@2x.png",
      "https://cdn.example/bg.jpg",
      "https://maps.example/embed",
      "tree.svg",
    ]);
  });

  test("a file with everything written into it asks for nothing", () => {
    expect(
      outsideAddressesIn(
        `<style>@font-face{src:url(data:font/woff2;base64,AAAA)}</style><img src="data:image/png;base64,AA"><a href="#top">Top</a><a href="https://juniper.example">site</a>`,
      ),
    ).toEqual([]);
  });
});

describe("the scan for outside addresses, on files of 8 KiB and 8 MiB", () => {
  const worst = (most: number): Readonly<Record<string, string>> => {
    const filled = (head: string, unit: string, tail: string): string =>
      head +
      unit.repeat(
        Math.floor((most - head.length - tail.length) / unit.length),
      ) +
      tail;
    return {
      "url( and spaces with no end": filled("<style>url(", " ", ""),
      "url( over and over": filled("<style>", "url(", ""),
      "url(' over and over": filled("<style>", "url('", ""),
      "@import over and over": filled("<style>", "@import ", ""),
      "a tag that never closes": filled("<a", "x", ""),
      "an attribute quote that never closes": filled('<img src="', "x", ""),
      "tags that never close, over and over": filled("", "<a", ""),
      "quoted attributes, over and over": filled("<a ", 'b="c" ', ">"),
      "a style attribute of url( and spaces": filled(
        '<div style="url(',
        " ",
        '">',
      ),
      "comments that never close": filled("<!--", "<a", ""),
    };
  };

  const overSix = (most: number): readonly string[] =>
    Object.entries(worst(most)).flatMap(([name, html]) =>
      addressScan(html).steps <= 6 * html.length ? [] : [name],
    );

  test("at 8 KiB each worst case takes at most six steps per character, counting every character a search passes, found or not, so a search that walks back over what it passed fails here at once", () => {
    expect(overSix(8 * 1024)).toEqual([]);
  });

  test("at 8 MiB each worst case still takes at most six steps per character", () => {
    expect(overSix(8 * 1024 * 1024)).toEqual([]);
  });

  test("a srcset of a million candidates is read without running out of stack", () => {
    const candidates = Array.from(
      { length: 1_000_000 },
      (_, at) => `p${at}.png 1x`,
    );
    expect(
      outsideAddressesIn(`<img srcset="${candidates.join(", ")}">`).length,
    ).toBe(1_000_000);
  });

  test("an address after a long stretch of spaces inside url( is still found", () => {
    expect(
      outsideAddressesIn(
        `<style>url(${" ".repeat(20_000)}https://fonts.example/a.css${" ".repeat(20_000)})</style>`,
      ),
    ).toEqual(["https://fonts.example/a.css"]);
  });
});
