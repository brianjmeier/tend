const PULL_LINK = String.raw`https?://github\.com/[\w.-]+/[\w.-]+/(?:pull|issues)/\d+(?:[/#?][^\s()<>\]]*[\w/])?`;
const TICKET = String.raw`[A-Z]{2,10}-[1-9]\d{0,9}`;
const TICKET_LINK = String.raw`https?://linear\.app/[\w-]+/issue/${TICKET}(?:/[^\s()<>\]]*[\w/])?`;
const SAID_PULL = String.raw`(?<![\p{L}\p{N}])(?:PR|[Pp]ull request)(?: (?:no\. ?|number )?#?\d+|s (?:#\d+|\d{2,}))(?![\p{L}\p{N}])`;
const REPO_PULL = String.raw`(?<![\p{L}\p{N}_./-])[\w.-]+/[\w.-]+#\d+(?![\p{L}\p{N}_])`;
// "#1 priority", "option #12" and "the colour #333" count or colour. A pull request that low is caught when it is called one.
const COUNTS_OR_COLOURS =
  "[Oo]ption|[Ss]tep|[Ii]tem|[Qq]uestion|[Cc]hoice|[Pp]art|[Pp]hase|[Rr]ound|[Aa]ttempt|[Nn]umber|[Cc]olou?r|[Hh]ex";
const BARE_PULL = String.raw`(?<![\p{L}\p{N}_/#&])(?<!\b(?:${COUNTS_OR_COLOURS}) )#[1-9]\d{1,4}(?![\p{L}\p{N}_])`;
const NOT_TICKETS =
  "(?:UTF|SHA|MD|ISO|IEC|RFC|PEP|CVE|CWE|HTTP|TLS|SSL|IP|USB|AES|RSA|ES|TS|GPT|WCAG|SOC|FY|EU|US|UK|COVID)-";
const BARE_TICKET = String.raw`(?<![\p{L}\p{N}_@#/=.-])(?!${NOT_TICKETS})${TICKET}(?![\p{L}\p{N}_/@%=-]|\.[\p{L}\p{N}_])`;

const REFERENCE = new RegExp(
  [PULL_LINK, TICKET_LINK, SAID_PULL, REPO_PULL, BARE_PULL, BARE_TICKET].join(
    "|",
  ),
  "gu",
);

const QUOTED_TITLE = /(?:“([^“”\n]+)”|"([^"\n]+)")\s*\(([^()\n]+)\)/gu;

const LINKED_TITLE = /\[([^\]\n]+)\]\(([^()\s]+)\)/gu;

const saysMore = (title: string): boolean =>
  /\p{L}/u.test(title.replace(REFERENCE, ""));

// "#41", "acme/shelf#41" and its link are one pull request, and a ticket's link is its key.
const workOf = (reference: string): string =>
  new RegExp(`${TICKET}(?=/|$)`, "u").exec(reference)?.[0] ??
  /(?:\/pull\/|\/issues\/|#| )(\d+)/u.exec(reference)![1]!;

const BARE = new RegExp(`${BARE_PULL}|${BARE_TICKET}`, "gu");

// Code marks quote a line that may hold an error code or a step. Marks around a reference alone still give work by its number.
const outsideCode = (text: string): string =>
  text.replace(/`[^`\n]*`/gu, (code) => {
    const quoted = code.replace(BARE, "");
    return /^`\s*`$/u.test(quoted) ? code : quoted;
  });

const referencesIn = (text: string): readonly string[] =>
  [...text.matchAll(REFERENCE)].map((found) => found[0]);

type Named = { readonly title: string; readonly at: string };

const namedIn = (text: string): readonly Named[] =>
  [
    ...[...text.matchAll(QUOTED_TITLE)].map(([, curly, straight, at]) => ({
      title: (curly ?? straight)!,
      at: at!,
    })),
    ...[...text.matchAll(LINKED_TITLE)].map(([, title, at]) => ({
      title: title!,
      at: at!,
    })),
  ].filter((one) => saysMore(one.title));

// The first pull request or ticket that stands by its number alone. One titled in the same text or an earlier one is known from there on.
export const unnamedReference = (texts: readonly string[]): string | null => {
  const titles = new Set<string>();
  const works = new Set<string>();
  for (const text of texts.map(outsideCode)) {
    for (const { title, at } of namedIn(text)) {
      titles.add(title);
      const references = referencesIn(at);
      // Two different goals can depend on one another. One goal needs only its ticket.
      if (references.some((ref) => workOf(ref).includes("-"))) {
        const pull = references.find((ref) => !workOf(ref).includes("-"));
        if (pull) return pull;
      }
      for (const reference of references) works.add(workOf(reference));
    }
    const untitled = [...titles].reduce(
      (rest, title) => rest.replaceAll(title, ""),
      text,
    );
    const unnamed = referencesIn(untitled).find(
      (reference) => !works.has(workOf(reference)),
    );
    if (unnamed !== undefined) return unnamed;
  }
  return null;
};

export const unnamedWords = (reference: string): string =>
  `The person knows work by its goal. ${reference} alone tells them too little. Use the ticket’s short title, and leave out the pull request when there is a ticket. If you need a reference, write “its title” (${reference}) with the real title`;

export const titled = (title: string, reference: string): string =>
  `“${title.replaceAll("“", "‘").replaceAll("”", "’")}” (${reference})`;

const NAMED_ADDRESS =
  /\[([^\]\n]+)\]\(https?:\/\/(?:[^()\s]|\([^()\s]*\)|\()+\)/gi;

export const linksByName = (said: string): string =>
  said.replace(NAMED_ADDRESS, "$1");
