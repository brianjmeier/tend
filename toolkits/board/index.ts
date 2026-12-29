import {
  statements,
  ambiguousTendy,
  own,
  BOARD_COMPONENTS,
  CANVAS_REGION,
  RESOURCES_REGION,
  ComponentId,
  COMPONENTS,
  CORE_SOURCES,
  decodeView,
  decodeWith,
  DRAWN_KINDS,
  defineToolkit,
  findTendy,
  list,
  nullable,
  PAGE_BOUNDS,
  TABLE_CELLS,
  PAGE_COLOURS,
  PAGE_FILE_BYTES,
  PAGE_WINDOW_MOST,
  pageSide,
  PAGE_TOLD,
  PAGE_TYPE,
  press,
  PRESS_LABEL_CHARS,
  text,
  union,
  VIEW_DEPTH,
  viewTooDeep,
  done,
  doneAll,
  getTendy,
  isListed,
  aboutOnWords,
  commentAboutWords,
  markSelector,
  othersAboutWords,
  refused,
  unreadIn,
  type Answer,
  type ComponentName,
  type Hand,
  type Json,
  type PageGiven,
  type Press,
  type Region,
  type Roster,
  type PublishedSource,
  type Shape,
  type ThreadId,
  type View,
  type BoardScope,
} from "tend";
import {
  GRAPH_LIMITS,
  KIT_TOPICS,
  kitReferenceFor,
  VISUAL_KIT_SKILL,
  type KitTopic,
} from "./visual-kit";

const CARD_KINDS = ["page", "region", "part", "ask", "board"] as const;

const CARD_FIELD: Readonly<
  Record<Exclude<(typeof CARD_KINDS)[number], "board">, string>
> = { page: "page", region: "region", part: "name", ask: "ask" };

export const HOME_TEMPLATE = statements(
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  'asks = Asks("own")',
  'waiting = Proposals("asks")',
  'talk = Conversation("Talk", [asks, waiting, gardens, resources, databases, safety, regions, comments])',
  'gardens = Plots("Growing here", "cards")',
  'resources = Listed("resources")',
  'databases = Listed("databases")',
  'safety = Listed("safety")',
  "regions = Regions()",
  'comments = Comments("right")',
);

export const LEAD_TEMPLATE = statements(
  'root = Stack("stack", [head, talk])',
  "head = Head([strips, details])",
  "strips = Strips()",
  'details = More("Details", "list", [databases, safety])',
  'asks = Asks("own")',
  'waiting = Proposals("asks")',
  'talk = Conversation("Talk", [asks, waiting, regions, work, held, comments])',
  'work = Tendies("Working here")',
  'held = Holds("Held here")',
  'databases = Listed("databases")',
  'safety = Listed("safety")',
  "regions = Regions()",
  'comments = Comments("right")',
);

export const SNOOZED_TEMPLATE = statements(
  'root = Stack("stack", [head, talk])',
  "head = Head([strips])",
  "strips = Strips()",
  'asks = Asks("inside")',
  'waiting = Proposals("asks")',
  'talk = Conversation("Talk", [asks, waiting, gardens, regions, comments])',
  'gardens = Tendies("Snoozed here")',
  "regions = Regions()",
  'comments = Comments("right")',
);

export const GARDEN_TEMPLATE = statements(
  'root = Stack("stack", [head, talk])',
  "head = Head([strips, details])",
  "strips = Strips()",
  'details = More("Details", "list", [databases])',
  'asks = Asks("inside")',
  'waiting = Proposals("asks")',
  'talk = Conversation("Talk", [asks, waiting, page, regions, held, comments])',
  'page = Page("canvas")',
  'held = Holds("Held here")',
  'databases = Listed("databases")',
  "regions = Regions()",
  'comments = Comments("right")',
);

type WrittenBody = Extract<
  PageGiven,
  { readonly kind: "html" | "markdown" | "file" }
>;

const writtenBody = union<WrittenBody>({
  html: { html: text },
  markdown: { markdown: text },
  file: { file: text, width: pageSide, height: pageSide },
});

type Elements = BoardScope;

const elementsOf = union<Elements>({
  whole: {},
  some: { elements: list(text) },
});

const ELEMENTS_SCHEMA: Json = {
  oneOf: [
    {
      type: "object",
      properties: { kind: { const: "whole" } },
      required: ["kind"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        kind: { const: "some" },
        elements: { type: "array", items: { type: "string" } },
      },
      required: ["kind", "elements"],
      additionalProperties: false,
    },
  ],
};

const maybeText = nullable(text);

const COMPONENT_NAMES = Object.keys(COMPONENTS) as ComponentName[];

const coreShown = (component: ComponentName): readonly string[] =>
  Object.keys(CORE_SOURCES).filter(
    (source) => CORE_SOURCES[source]!.shape === COMPONENTS[component],
  );

const ownNamed = (component: ComponentName): boolean =>
  coreShown(component).join() === `garden.${component}`;

const SHOWS = `A component shows the source of its own name, as canvas shows garden.canvas, except: ${COMPONENT_NAMES.filter(
  (component) => !ownNamed(component),
)
  .map(
    (component) =>
      `${component} shows ${coreShown(component).join(" or ") || "a source a toolkit publishes, written <toolkit>.<name>"}`,
  )
  .join("; ")}`;

const NEEDS = Object.keys(CORE_SOURCES)
  .flatMap((source) =>
    CORE_SOURCES[source]!.params.map(
      (param) => `${source} needs ${param}=<a name of yours>`,
    ),
  )
  .join("; ");

const ID_TAKEN = "An id a region of your board already has is refused.";

const ROWS_ARE_A_SOURCE =
  "A page is words; rows that change are a source: for anything that is rows of data, read board.sources and add a region that shows one with board.add.";

const LIST_ROWS =
  "a list of rows, each with an id, a title, a line of facts, a status word and its tone, a group it stands in, tags, a link, a progress, a garden it opens and presses";

const CARRIES: { readonly [S in Shape]: string } = {
  list: LIST_ROWS,
  graph:
    "a graph of steps, each with its words and state, and the arrows between them",
  tendy: "a Tendy's header",
  asks: "the questions waiting on the person",
  tendies: "Tendies",
  running: "what always runs",
  drawing: "a drawing",
  conversation: "a conversation",
  canvas: "a page",
  holds: "what is held here",
  resources:
    "every leased resource by the machine it is on, with that machine's load, memory and disk",
};

const namedAll = (params: readonly string[]): string =>
  params.length === 1
    ? params[0]!
    : `every one of ${params.slice(0, -1).join(", ")} and ${params.at(-1)!}`;

const paramsWords = (params: readonly string[]): string =>
  params.length === 0
    ? "none"
    : `needs ${namedAll(params)}, written ${params.map((param) => `${param}=<a value>`).join("&")}`;

const sourceShown = (one: PublishedSource): Json => ({
  source: one.source,
  toolkit: one.toolkit,
  params: paramsWords(one.params),
  rows: CARRIES[one.shape],
  drawnBy: COMPONENT_NAMES.filter(
    (component) => COMPONENTS[component] === one.shape,
  ),
});

const COLUMNS_DRAW =
  "bound-columns draws its rows as cards in a column for each group, in the order the source gives its groups, bound-gardens draws them so too but each row as the garden it opens, with a row that opens none and is titled as its press as that press alone, and bound-list draws them as rows";

const PAGED_IN =
  "region is a region of your board whose source is garden.canvas or garden.drawing";

type Params =
  | {
      readonly kind: "params";
      readonly params: Readonly<Record<string, string>>;
    }
  | { readonly kind: "twice"; readonly name: string };

const paramsOf = (written: string): Params => {
  const pairs = [...new URLSearchParams(written)];
  const names = pairs.map(([name]) => name);
  const twice = names.find((name, at) => names.indexOf(name) !== at);
  return twice === undefined
    ? { kind: "params", params: Object.fromEntries(pairs) }
    : { kind: "twice", name: twice };
};

const givenTwice = (name: string): Answer =>
  refused(
    "invalid",
    `params names ${name} twice: give each parameter once, as name=value pairs joined by &`,
  );

const TITLE_WORDS = "the region's title, or null for none";

const PARAMS_WORDS =
  "its parameters as name=value pairs joined by &, or null when it takes none";

type Proposed =
  | {
      readonly kind: "proposed";
      readonly title: string | null;
      readonly params: Readonly<Record<string, string>>;
    }
  | { readonly kind: "refused"; readonly answer: Answer };

const proposedOf = (title: Json, params: Json): Proposed => {
  const titled = decodeWith(maybeText, title);
  if (titled.kind === "refused")
    return {
      kind: "refused",
      answer: refused("invalid", `title is ${TITLE_WORDS}: ${titled.why}`),
    };
  const given = decodeWith(maybeText, params);
  if (given.kind === "refused")
    return {
      kind: "refused",
      answer: refused("invalid", `params is ${PARAMS_WORDS}: ${given.why}`),
    };
  if (given.value === null)
    return { kind: "proposed", title: titled.value, params: {} };
  if (given.value.trim() === "")
    return {
      kind: "refused",
      answer: refused(
        "invalid",
        `params is ${PARAMS_WORDS}: write null, not an empty string, when it takes none`,
      ),
    };
  const read = paramsOf(given.value);
  return read.kind === "twice"
    ? { kind: "refused", answer: givenTwice(read.name) }
    : { kind: "proposed", title: titled.value, params: read.params };
};

const handName = (roster: Roster, hand: Hand): string => {
  if (hand.kind === "tendy")
    return getTendy(roster, hand.tendy)?.name ?? hand.tendy;
  if (hand.kind === "person") return "the person";
  return "Tend";
};

const BODY_WORDS =
  '{ kind: "html", html }, { kind: "markdown", markdown } or { kind: "file", file, width, height }';

const FROM_A_FILE = `A finished design or mock in its own colours, type, logo and pictures is drawn from a file: { kind: "file", file, width, height } names one .html document in your folder, at most ${PAGE_FILE_BYTES / (1024 * 1024)} MiB, with its styles, scripts, fonts and pictures written into it as data: addresses, and the window it was made for in pixels, at most ${PAGE_WINDOW_MOST} each way, as 1280 by 800, or 390 by 844 for a phone. Tend keeps a copy of it as it is when drawn: draw it again after you change the file. Its scripts run, and the rules above on colours, type and words do not hold for it. It is sealed: nothing loads from an address, and the draw names each address outside the file it asks for; a link to one of its own #ids moves within it and no other link leaves it; and it has no tend.press or tend.tell, so it reaches nothing outside its frame. Its inline handlers, as onclick, and its javascript: links run as written; one a script adds later as an attribute does not, so add those with addEventListener. It is shown under a band that says it is your design, where the person clicks through it and comments on it; on an iPhone, an iPad and an Android phone its scripts run as they do here, except on an Android phone whose web view cannot keep them sealed, where it shows as it first draws, without its scripts. Never serve it on a port or open a tunnel for it.`;

const ELEMENTS_WORDS = '{ kind: "whole" } or { kind: "some", elements: [...] }';

const ROWS_EXAMPLE =
  'status = Table("Where the work stands", ["Work", "Where it stands"], [["Relay", ["lands today", "good"]], ["Phone build", "not started"]], false)';

const GROUPS_EXAMPLE =
  'tickets = Table("Tickets", ["Ticket", "What happens"], [["Kitchen", [["KIT-1", ["lands today", "good"]], ["KIT-2", "Next week"]]], ["Garden", [["GDN-1", ["blocked", "warn"]]]]], true)';

const GRAPH_EXAMPLE =
  'work = Graph("How the work moves", [["cut", "Cut the branch", "From main", ["merged", "good"], "Alder", ""], ["tests", "Write the tests", "Waits on the page", ["blocked", "warn"], "Alder", ""], ["page", "Wire the page", "Needs the branch", "", "Birch", ""]], [["cut", "tests", ""], ["cut", "page", "branch"], ["tests", "cut", "red again"]])';

const FIELDS_OF: { readonly [K in (typeof DRAWN_KINDS)[number]]: string } = {
  stack: "{items}",
  row: "{items}",
  card: "{items}",
  heading: "{text, level}",
  prose: "{markdown}",
  list: "{items}",
  word: "{words, tone}",
  note: "{by, at, text}",
  chip: "{state}",
  progress: "{value, max}",
  timeLeft: "{startedAt, ms}",
  opens: "{label, subject}",
  press: "{label, tool, input, open, glyph}",
  grid: "{columns, rows}, a grid's column {label, beside} and a grid's row {header, beside, cells, press, menu}",
};

const VIEW_FIELDS = DRAWN_KINDS.map(
  (kind) => `${kind} ${FIELDS_OF[kind]}`,
).join(", ");

const EXPLAIN_EXAMPLE =
  'moss = Explain(["Rows in Moss now hang by their number, so none hangs out of turn.", "tested"], [["Does Fern see it?", "Only in the order of her rows.", "read in code"]], [], [["A crew hangs rows in the order shown.", "tested"]], [["Rows hung as they came.", "Rows hung by number.", "tested"]], [], [["A crew on an old app", "Sees the old order until it updates.", "unseen", "assumed"]], ["A garden of over forty rows."])';

const ASK_EXAMPLE =
  'first = Ask("first-dashboard", "Which dashboard is built first?", [["K&E report", "Built this cycle.", "lean"], ["Ops overview", "Waits on two tickets.", ""]], "the cycle plan", "", 1440, [ke, ops])';

export const DATA_EXAMPLES: readonly string[] = [
  ROWS_EXAMPLE,
  GROUPS_EXAMPLE,
  GRAPH_EXAMPLE,
  EXPLAIN_EXAMPLE,
];

export const SETTINGS_EXAMPLE =
  'merging = Card([Title("Merging, in every garden"), SettingRow("home", "pr.landNeedsApproval"), SettingRow("home", "pr.botNudgeAfter")])';

const SETTINGS_PARTS = `Settings are drawn with the parts the Settings page draws with, each read live, as ${SETTINGS_EXAMPLE}: SettingRow(garden, id) is one setting, GardenSettings(garden, shows) a garden's, with shows "set here" or "all", JobSection(job) one job's section, job a job's id such as safety or one a toolkit declares, ToolkitJobs() a section for each job toolkits declare, and SettingsPage([...]) holds sections with a press down the side for each job; garden is home or a garden's id. What the person presses there is written as theirs, a critical setting once they confirm it.`;

const POINT =
  "then say in chat, in one line, only what you need from the person, and nothing of what is drawn again";

const calledIn = (example: string): string =>
  example.slice(example.indexOf(" = ") + 3);

const dataSentences = (shown: (example: string) => string): string =>
  [
    `A Table is rows of short cells under headings, as ${shown(ROWS_EXAMPLE)}, or rows in groups that fold behind their name and a count Tend keeps, as ${shown(GROUPS_EXAMPLE)}. The last argument is true to open the first group, false to keep every group folded, and false for plain rows. ${TABLE_CELLS} A Table never shows what stacks on or waits on what: that is a Graph.`,
    `When things lead to, hand to or wait on one another, as pull requests stacked on others, Tendies handing work on, or steps that wait on other steps, draw a Graph, not a Table: boxes joined by arrows, as ${shown(GRAPH_EXAMPLE)}. ${GRAPH_LIMITS} A node is its id, title, one short line or "", its state or "", its lane or "" (when one node has a lane, all do), and the http or https address its title opens or ""; an edge is the id it comes from, the id it goes to, and at most three words or "". A Tendy kept here stands as a node written ["tendy", "its id", "lane"]. Give only nodes and edges: Tend places every box and draws every arrow, and an edge may go back round.`,
    `For a diff, lead with the paths before and after in Diagram and put supporting Code below. A single finding or a brief accompanying the drawing can use Explain, as ${shown(EXPLAIN_EXAMPLE)}: eight fields in this order, each a list, [] when it has nothing, and one row alone still in its own brackets: finding, ["one sentence", mark]; questions, the person's own, [["question", "answer in a line", mark]]; context, at most three, [["sentence", mark]]; uses, what it does for a user, [["line", mark]]; change, [["before", "after", mark]]; open, what is still open, ["line", "line"]; risks, [["who meets it", "what happens to them", "seen" or "unseen", mark]]; untested, ["line"]. A mark says how you know the claim: "read in code", "tested" or "assumed". Every row is one short sentence; Tend refuses an essay, naming each row too long. Steps, or what waits on what, are a Graph and many like things a Table, not an Explain; compare options on the same criteria in a Table, or explore alternatives in depth with Branches, not an Explain; a request to change code is done, not explained. After drawing, ${POINT}: not your recommendation, not your reasons.`,
    `A question only the person can answer is an Ask, its own statement beside what it is about, as ${shown(ASK_EXAMPLE)}: its key, the question, options [["label", "what it leads to", "lean" or ""]], what waiting holds up, "" when it blocks you or else the assumption you work on meanwhile, the minutes the person has, and the statements it is about, or []. Writing the note raises it as your ask, as messages.ask would. The person answers it there or at the top of your board, and both places, and every part it is about, show the answer. The same key in a later note keeps the same ask; messages.revise changes its words. A question is never words inside another part.`,
    `A state is one to three words, never more, on the cell or node it belongs to, as "merged", "blocked" or "your call", given as ["merged", "good"] with a tone of plain, good, warn or waits and drawn as a chip in that tone; a tone never stands alone, so every colour carries its words, and what blocks it is an edge or the line, never more words in the state. waits is only for what the person must answer, and stands beside the Ask that asks it or a Fact(id, label, "garden.ask", "ask=<its id>", "state") showing an ask you raised: a note with a waits state and neither is refused.`,
  ].join(" ");

const SHOWN_FROM_DATA = `For a state, a plan or many like things, hand Tend the data and it draws it, in its own colours and at every width: never write html for it. Write each part as a statement, name = Part(...), statements joined by line breaks. ${dataSentences((example) => example)}`;

const NOTE_NAME_WORDS =
  "The name is only a handle and never shown: small letters and digits, its words joined by -, the first begun with a letter, as plan or pr-482-reads; the same name again rewrites that card where it stands.";

export const DRAWN_BY_A_TENDY =
  "board.draw draws on the board of the Tendy that calls it, so only a Tendy calls it; a toolkit's own code draws with tend.draw: nothing was drawn";

const NOTE_SHOWN =
  "Drawn on your board. Reply in chat in 1-2 short lines pointing to it; do not repeat the diagram, list its nodes, or write arrows in chat.";

const LASTING =
  "A proposal is for a change that should last beyond this piece of work, such as a new way to show a review; a list, a table or a note for the work at hand is shown with board.note instead.";
const RULE =
  "What you draw is this garden's. Before making a new one, look for a kept component or a tool that draws it; keeping one is the person's to ask for.";

type Read =
  | { readonly kind: "view"; readonly view: View }
  | { readonly kind: "refused"; readonly answer: Answer };

const parsed = (written: string): Json | undefined => {
  try {
    return JSON.parse(written) as Json;
  } catch {
    return undefined;
  }
};

const viewOf = (written: string): Read => {
  const value = parsed(written);
  if (value === undefined)
    return {
      kind: "refused",
      answer: refused(
        "invalid",
        'view is not JSON: write the view as one JSON value, as in {"kind":"prose","markdown":"Ready"}',
      ),
    };
  if (viewTooDeep(value))
    return {
      kind: "refused",
      answer: refused(
        "invalid",
        `view is nested more than ${VIEW_DEPTH} views deep, and the board reads none deeper: draw it flatter`,
      ),
    };
  const drawn = decodeView(value);
  const [unread] = unreadIn(drawn);
  if (unread === undefined) return { kind: "view", view: drawn };
  return {
    kind: "refused",
    answer: refused(
      "invalid",
      `view is not a view the board reads: ${JSON.stringify(unread).slice(0, 200)} names no kind it knows, or lacks a field its kind needs`,
    ),
  };
};

const said = (value: Json): string => JSON.stringify(value);

const regionText = (region: Region): string => {
  const head = `{ id: ${said(region.id)}, title: ${said(region.title)}, component: ${said(region.component)}`;
  if ("source" in region)
    return `${head}, source: { name: ${said(region.source.name)}, params: ${said(region.source.params)} } }`;
  if ("params" in region) return `${head}, params: ${said(region.params)} }`;
  return `${head} }`;
};

export const componentText = (regions: readonly Region[]): string =>
  `[\n${regions.map((region) => `  ${regionText(region)},\n`).join("")}]`;

const NO_TENDY = (name: string): string =>
  `no Tendy you can see is called ${name}: name one as garden.peers lists it, or yourself`;

type Presses =
  | { readonly kind: "presses"; readonly presses: readonly Press[] }
  | { readonly kind: "refused"; readonly answer: Answer };

const pressesWritten = (written: string): Presses => {
  const value = parsed(written);
  if (value === undefined)
    return {
      kind: "refused",
      answer: refused(
        "invalid",
        'presses is not JSON: write them as one JSON array of presses, as in [{"label":"Ship it","tool":"pr.merge","input":{"pr":42},"open":[],"glyph":null}], or [] for none',
      ),
    };
  const read = decodeWith(list(press), value);
  return read.kind === "decoded"
    ? { kind: "presses", presses: read.value }
    : {
        kind: "refused",
        answer: refused(
          "invalid",
          `presses is not a list of presses the page can ask for: ${read.why}`,
        ),
      };
};

// shortcut: the board toolkit binds safety-rules.refused itself, so it loads only beside the safety-rules toolkit and a board locked before this keeps no Safety region; upgrade when a toolkit can declare a region for the gardens that hold its rows.
export const SAFETY_ON: Region = {
  id: "safety",
  title: "Safety",
  component: "bound-list",
  source: own("safety-rules.refused"),
};

const HOME_WITH_SETUP: readonly Region[] = [
  ...BOARD_COMPONENTS.home,
  SAFETY_ON,
];

const PAGE_LAST =
  'A page is the last resort: short lines are drawn with board.draw, as {"kind":"stack","items":[{"kind":"heading","text":"Birch","level":2},{"kind":"list","items":[{"kind":"prose","markdown":"Order seed: waits on the budget"}]}]}, in Tend\'s own parts. Boxes with arrows are a Graph, columns of cards a Board and many like things a Table, drawn with board.note, since a page\'s own drawing is wider than a phone, which sees it only zoomed out; a page is for what none of them can show.';

const PAGE_WIDE =
  "as wide as it needs: its words wrap at 720 pixels or less, and an svg keeps its own width, or its viewBox's when it gives none, widening the card rather than shrinking";

const SHOWN_TALL =
  "shown to its end up to a ceiling the app keeps; an html page taller than that, or one that grows with its own frame as one whose height is 100vh does, stops there until the person presses to see the rest";

const PAGE_HELD = `${PAGE_WIDE}, and ${SHOWN_TALL}; the person comments on its elements; ${PAGED_IN}. ${ROWS_ARE_A_SOURCE} ${PAGE_LAST} ${PAGE_COLOURS}; ${PAGE_TYPE}; ${PAGE_BOUNDS}.`;

export default defineToolkit({
  id: "board",
  name: "Board",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    page: {
      says: `Draws a page you wrote, its body ${BODY_WORDS}, in a region of your board, ${PAGE_HELD} An html page's scripts do not run: a page whose scripts run in Tend's look, and may ask for a press or tell you, is drawn with board.scripted. ${FROM_A_FILE} ${RULE}`,
      input: {
        region: "string",
        page: "string",
        body: {
          type: "schema",
          schema: writtenBody.schema,
          description: `the page, ${BODY_WORDS}`,
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const body = decodeWith(writtenBody, input.body);
        return body.kind === "decoded"
          ? tend.pageAsCaller(input.region, input.page, body.value)
          : refused("invalid", `body is ${BODY_WORDS}: ${body.why}`);
      },
    },
    scripted: {
      says: `Draws a page you wrote as html whose own scripts run in a region of your board, ${PAGE_HELD} presses is a JSON array of the presses its script may ask the person for, each a label, a tool, the input you fix, the fields you leave open and a glyph (trash, play, on, off or null), as a press in board.draw, or [] for none; tells says whether its script may send you words. ${PAGE_TOLD} A finished design in its own look is drawn with board.page from a file. ${RULE}`,
      input: {
        region: "string",
        page: "string",
        html: "string",
        presses: "string",
        tells: "boolean",
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const read = pressesWritten(input.presses);
        return read.kind === "refused"
          ? read.answer
          : tend.pageAsCaller(input.region, input.page, {
              kind: "scripted",
              html: input.html,
              presses: read.presses,
              tells: input.tells,
            });
      },
    },
    draw: {
      says: `Draws a view into a region of your own board, written as one JSON view of a kind the board draws (${DRAWN_KINDS.join(", ")}): its fields by kind are ${VIEW_FIELDS}; a stack, row, card or list holds views in items, and a press calls a tool with the input you fix when the person presses it, and may leave named fields of that input open, as open: ["field"], for the person to fill in; a field is fixed or left open, never both, and a press's label holds at most ${PRESS_LABEL_CHARS} characters. ${ROWS_ARE_A_SOURCE} ${RULE}`,
      input: { region: "string", view: "string" },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        if (tend.caller.kind !== "tendy")
          return refused("denied", DRAWN_BY_A_TENDY);
        const read = viewOf(input.view);
        return read.kind === "view"
          ? tend.draw(input.region, read.view, "caller")
          : read.answer;
      },
    },
    describe: {
      says: `Writes your garden's description in OpenUI Lang. Read your visual-kit skill before composing the board. Write one statement per line as name = Part(...), with root = ... the entry, from the parts of Tend's kit, and a press written Press(\"word\", \"glyph\", @Do(\"what\")). Statements are merged by name into what your garden shows now, its role's template until you write your own: a name sent again replaces its statement, a new one is added, name = null takes one out, and a statement root no longer reaches is dropped and named in the answer; so sending everything rewrites the garden, and sending two lines changes two. A description with any problem is refused whole, each problem named by its statement, and your garden keeps what it said. When the person presses a press, you are told which. Your garden is yours to write; no lock is asked for. ${SHOWN_FROM_DATA} ${SETTINGS_PARTS}`,
      input: { statements: "string" },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.describe(input.statements),
    },
    note: {
      says: `Draws a visual card on your own board for the work at hand. Draw first when explaining a system, walking through code, comparing options or reporting progress, without waiting to be asked. For a choice you ask with messages.ask, put the comparison in its visual argument instead of making a separate note. Use chat alone for quick clarifications and one-line answers. Write one OpenUI Lang part or several statements starting with \`root =\`. Read your visual-kit skill to choose a layout. Call board.kit for exact signatures and examples. Use a Diagram for flows and architecture. Trace the path through the parts a change affects. Avoid paired Before and After text boxes. Never draw ASCII diagrams in chat or Markdown. ${dataSentences(calledIn)} ${NOTE_NAME_WORDS} A change that should last beyond this piece of work, such as a new way to show every review from now on, is a proposal, made with board.add or board.show. Take a note off with board.erase when the work it was for is done.`,
      input: { name: "string", title: "string", statements: "string" },
      onlyReads: false,
      reachesTendies: false,
      calledUnasked: true,
      calledBy: "anyone",
      call: async (tend, input) => {
        const answer = await tend.note(
          input.name,
          input.title,
          input.statements,
        );
        return answer.kind === "done"
          ? doneAll({ ...answer.done, shown: NOTE_SHOWN })
          : answer;
      },
    },
    export: {
      says: `Export your board as a standalone HTML file, a Mermaid flowchart or both. Tend returns each path with its rendered preview for you to check. elements is { kind: "whole" } for the whole board, or { kind: "some", elements } listing card titles, note names, statement names, page names or region ids. Use plan/start for node start in note plan and report#totals for element totals on HTML page report.`,
      input: {
        format: { type: "string", enum: ["html", "mermaid", "both"] },
        elements: {
          type: "schema",
          schema: ELEMENTS_SCHEMA,
          description: `what to export, ${ELEMENTS_WORDS}`,
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: (tend, input) => {
        const read = decodeWith(elementsOf, input.elements);
        if (read.kind === "refused")
          return Promise.resolve(
            refused("invalid", `elements is ${ELEMENTS_WORDS}: ${read.why}`),
          );
        return tend.exportBoard(input.format, read.value);
      },
    },
    kit: {
      says: `Answers concise OpenUI Lang signatures and copy-pasteable recipes for composing visual notes with board.note, by topic (${KIT_TOPICS.join(", ")}). Call it whenever you need exact argument order for Diagram, Code, Compare, Branches, Split, or live work-status parts.`,
      input: { topic: { type: "string", enum: KIT_TOPICS } },
      onlyReads: true,
      calledBy: "anyone",
      call: async (_tend, input) =>
        done("kit", kitReferenceFor(input.topic as KitTopic)),
    },
    erase: {
      says: `Erases a card of your own board at once, with no proposal and nothing for the person to keep: a note, a page, a drawing or a region. kind note erases the note of that name, as board.note gave it; take a note off when the work it was for is done. kind drawn erases what was drawn in the region of that name, a page or a drawing, and the region stays to draw in again. kind region takes a region that holds nothing drawn off the board. kind note and kind region refuse a name your board does not have with the names it has. The person erases the same cards with Delete on their bar, and the garden's history says who erased each.`,
      input: {
        kind: { type: "string", enum: ["note", "drawn", "region"] },
        name: "string",
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.erase(input.kind, input.name),
    },
    move: {
      says: `Places a card of your own board at once, with no proposal: a note or a region, x and y whole pixels from the board's top left at full size, negative to its left or above it. kind note places the note of that name, as board.note gave it; kind region places the region of that name with what is drawn in it. Placed again, a card moves; a card nobody placed stands where Tend lays it out. A name your board does not have is refused with the names it has. The person moves the same cards by dragging their bar.`,
      input: {
        kind: { type: "string", enum: ["note", "region"] },
        name: "string",
        x: "number",
        y: "number",
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.place(input.kind, input.name, input.x, input.y),
    },
    description: {
      says: "Answers the description your garden shows now, with the kit version it was written against: yours once you write one, until then the template your role's board ships, or that it shows none. When your notes hold Facts, live lists what each one shows now and each Cited passage that may be stale.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => tend.description(),
    },
    add: {
      says: `Proposes adding a region to your board that a component Tend draws shows: an id, a title or null for none, the component (${COMPONENT_NAMES.join(", ")}), the source it shows, and its parameters, written as name=value pairs joined by &, as in drawing=plan, or null when it takes none. ${ID_TAKEN} ${SHOWS}. ${COLUMNS_DRAW}: read the sources toolkits publish, with what they take, with board.sources. ${NEEDS}. A component a toolkit declares is shown with board.show instead. The person keeps or drops it; you may fill a garden.canvas or garden.drawing region you added with board.page while it waits. ${LASTING} ${RULE}`,
      input: {
        region: "string",
        title: {
          type: "schema",
          schema: maybeText.schema,
          description: TITLE_WORDS,
        },
        component: { type: "string", enum: COMPONENT_NAMES },
        source: "string",
        params: {
          type: "schema",
          schema: maybeText.schema,
          description: PARAMS_WORDS,
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const proposed = proposedOf(input.title, input.params);
        if (proposed.kind === "refused") return proposed.answer;
        return tend.propose({
          kind: "add",
          region: {
            id: input.region,
            title: proposed.title,
            component: input.component,
            source: { name: input.source, params: proposed.params },
          },
        });
      },
    },
    show: {
      says: `Proposes adding a region to your board that shows a component a toolkit declares, by its name written <toolkit>.<name>, as board.garden: an id, a title or null for none, the component, and the parameters it takes, written as name=value pairs joined by &, as in which=review, or null when it takes none; no source, since the component's own regions bind theirs. ${ID_TAKEN} A component Tend draws, with the source it shows, is added with board.add instead. The person keeps or drops it. ${LASTING} ${RULE}`,
      input: {
        region: "string",
        title: {
          type: "schema",
          schema: maybeText.schema,
          description: TITLE_WORDS,
        },
        component: "string",
        params: {
          type: "schema",
          schema: maybeText.schema,
          description: PARAMS_WORDS,
        },
      },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const named = ComponentId.parse(input.component);
        if (named.kind === "refused")
          return refused(
            "invalid",
            `component ${JSON.stringify(input.component)} names no toolkit: a component a toolkit declares is written <toolkit>.<name>, as board.garden`,
          );
        if (named.id === "board.link" || named.id === "board.note-link")
          return refused(
            "invalid",
            "Use board.link with a direct child ID and its kept region ID or named note.",
          );
        const proposed = proposedOf(input.title, input.params);
        if (proposed.kind === "refused") return proposed.answer;
        const shown = {
          id: input.region,
          title: proposed.title,
          component: named.id,
        };
        return tend.propose({
          kind: "add",
          region:
            Object.keys(proposed.params).length === 0
              ? shown
              : { ...shown, params: proposed.params },
        });
      },
    },
    sources: {
      says: "Answers every source a board can show that a toolkit publishes: its name, its toolkit's name, the parameters a region gives it, written as board.add's params, what its rows carry, and the components that draw it. Call it before board.add whenever you want to show data on your board: a region that shows a source is kept true by Tend, read again on the source's own clock, and within seconds of a change its toolkit keeps when it shows only what Tend itself holds, with no turn of yours.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => done("sources", tend.sources().map(sourceShown)),
    },
    link: {
      says: 'Proposes showing a direct child\'s live region or named note on your board. Find its tendy ID with garden.peers and its kept region IDs and note names with board.component. Give region a new ID on your board and exactly one of childRegion or childNote. For board.note named build-plan, use {region: "progress", tendy: "t-moss", childNote: "build-plan"}. The person keeps or drops the link. Replacing the child\'s note under the same name updates the link. Notes show read-only parts; open the original child for notes containing questions, actions or live garden controls. Lists, graphs and drawings follow the child. Missing content, a moved child or an offline machine stays unavailable until it returns. To unlink, call board.erase with kind region and name set to your link ID.',
      input: {
        region: "string",
        tendy: "string",
        childRegion: { type: "string", optional: true },
        childNote: { type: "string", optional: true },
      },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) => {
        if (tend.caller.kind !== "tendy")
          return refused(
            "denied",
            "Only a Tendy proposes a link on its own board.",
          );
        const parent = tend.caller.who.tendy;
        const child = tend
          .roster()
          .entries.find((one) => one.id === input.tendy);
        if (
          child === undefined ||
          child.id === parent ||
          child.parent !== parent ||
          !isListed(child)
        )
          return refused(
            "invalid",
            "tendy must be the ID of a direct child garden: find its ID with garden.peers.",
          );
        const read = tend.board(child.id);
        if (read.kind !== "board") return refused("unreachable", read.why);
        if (
          (input.childRegion === undefined) ===
          (input.childNote === undefined)
        )
          return refused(
            "invalid",
            "Give exactly one of childRegion or childNote, as board.component lists it.",
          );
        if (input.childNote !== undefined) {
          if (read.notes === undefined)
            return refused(
              "unreachable",
              "This board reader does not list named notes. Update Tend there before linking a note; kept region links still work.",
            );
          if (!read.notes.includes(input.childNote))
            return refused(
              "invalid",
              `No named note ${input.childNote}; read board.component for ${child.id}. Its note names are ${read.notes.join(", ") || "none"}.`,
            );
          return tend.propose({
            kind: "add",
            region: {
              id: input.region,
              title: null,
              component: ComponentId.spelled("board.note-link"),
              params: { garden: child.id, note: input.childNote },
            },
          });
        }
        const region = read.kept.find((one) => one.id === input.childRegion);
        if (region === undefined)
          return refused(
            "invalid",
            `No kept region ${input.childRegion}; read board.component for ${child.id}. Its kept region IDs are ${read.kept.map((one) => one.id).join(", ")}.`,
          );
        if (
          region.component === "board.link" ||
          region.component === "board.note-link"
        )
          return refused(
            "invalid",
            "A link cannot target another link. Choose the child's own kept region.",
          );
        return tend.propose({
          kind: "add",
          region: {
            id: input.region,
            title: null,
            component: ComponentId.spelled("board.link"),
            params: { garden: child.id, region: region.id },
          },
        });
      },
    },
    component: {
      says: "Answers the kept regions of a board and its named notes: call it naming yourself before you propose a change to your own board. component is the text of the regions, each with its id, title and what it shows; notes lists the names board.note gave its cards, or null when an older board reader cannot list them. Name the Tendy as garden.peers lists it, or yourself. Proposals still waiting are not in it. To show a direct child's live progress or reviews, use its ID with board.link and either a childRegion ID or a childNote name. Copying this component does not link its content. Its titles and parameters may name this garden's own things: make each one a parameter of the component before you keep it.",
      input: { tendy: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend, input) => {
        const roster = tend.roster();
        const twice = ambiguousTendy(roster, input.tendy);
        if (twice !== null) return refused("invalid", twice);
        const found = findTendy(roster, input.tendy);
        if (found === null) return refused("invalid", NO_TENDY(input.tendy));
        const read = tend.board(found.id);
        return read.kind === "board"
          ? doneAll({
              component: componentText(read.kept),
              notes: read.notes === undefined ? null : [...read.notes],
            })
          : refused("unreachable", read.why);
      },
    },
    threads: {
      says: "Lists the open comment threads on your pages and cards, and those you opened on another Tendy's with board.comment: each thread's id, the page, region or card it is about, where on it, the words it opened with and the replies so far.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const roster = tend.roster();
        const { reader: me, threads } = tend.threads();
        const open = threads.filter((one) => one.resolved === null);
        const aboutOf = (one: (typeof open)[number]): string =>
          me.kind === "tendy" && one.tendy !== me.tendy
            ? othersAboutWords(
                one.about,
                handName(roster, { kind: "tendy", tendy: one.tendy }),
              )
            : commentAboutWords(one.about);
        return done(
          "threads",
          open.map((one) => ({
            thread: one.id,
            about: aboutOf(one),
            on: aboutOnWords(one.about),
            body: one.body,
            at: one.at,
            replies: one.replies.map((reply) => ({
              from: handName(roster, reply.from),
              body: reply.body,
              at: reply.at,
            })),
          })),
        );
      },
    },
    send: {
      says: "Puts cards from your own board on another Tendy's, with mail that says why you send them. Send one when a drawing says it better than mail can, or to hand over what you found. tendy is who gets it, as garden.peers lists it; cards are the names of notes you wrote with board.note, and words say what they are for. They land as the other Tendy's own cards, under your name, and take no card's place there; sending one again replaces the one you sent before. A card holding a question to the person, or something to press, stays yours.",
      input: {
        tendy: "string",
        cards: { type: "array", items: "string" },
        words: "string",
      },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) => {
        const roster = tend.roster();
        const twice = ambiguousTendy(roster, input.tendy);
        if (twice !== null) return refused("invalid", twice);
        const found = findTendy(roster, input.tendy);
        return found === null
          ? refused("invalid", NO_TENDY(input.tendy))
          : tend.sendCards(found.id, input.cards, input.words);
      },
    },
    comment: {
      says: "Leaves a comment on another Tendy's board. Name the Tendy as garden.peers lists it. For a page, region or ask, give its id as name. For a part, give its visible name. Quote the words or name the element by its mark, such as question 2 or option Per plan of question 2. Leave both empty for the whole card. For empty space, use card board and name x,y in board pixels, with element and quote empty. The Tendy gets your comment and you get replies by letter.",
      input: {
        tendy: "string",
        card: { type: "string", enum: CARD_KINDS },
        name: "string",
        element: "string",
        quote: "string",
        body: "string",
      },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) => {
        const roster = tend.roster();
        const twice = ambiguousTendy(roster, input.tendy);
        if (twice !== null) return refused("invalid", twice);
        const found = findTendy(roster, input.tendy);
        if (found === null) return refused("invalid", NO_TENDY(input.tendy));
        if (input.card === "board") {
          const point = /^(-?\d+)\s*,\s*(-?\d+)$/.exec(input.name.trim());
          if (
            point === null ||
            input.element.trim() !== "" ||
            input.quote.trim() !== ""
          )
            return refused(
              "invalid",
              "Give the board point as x,y in name and leave element and quote empty.",
            );
          return tend.comment(
            found.id,
            {
              kind: "board",
              x: Number(point[1]),
              y: Number(point[2]),
              on: { kind: "page" },
            },
            input.body,
          );
        }
        const selector =
          input.element.trim() === "" ? "" : markSelector(input.element.trim());
        const on: Json =
          selector === "" && input.quote.trim() === ""
            ? { kind: "page" }
            : { kind: "element", selector, quote: input.quote };
        const about: Json = {
          kind: input.card,
          [CARD_FIELD[input.card]]: input.name,
          on,
        };
        return tend.comment(found.id, about, input.body);
      },
    },
    reply: {
      says: "Replies on a comment thread of your pages and cards, or on one you left with board.comment, by the thread id its letter or board.threads names. The person reads it on the card, and the other Tendy in the thread is told.",
      input: { thread: "string", body: "string" },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.reply(input.thread as ThreadId, input.body),
    },
    resolve: {
      says: "Resolves a comment thread of your pages, by its thread id, once it is answered.",
      input: { thread: "string" },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) => tend.resolve(input.thread as ThreadId, true),
    },
    reopen: {
      says: "Reopens a resolved comment thread of your pages, by its thread id, to reply on it again.",
      input: { thread: "string" },
      onlyReads: false,
      reachesTendies: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.resolve(input.thread as ThreadId, false),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [VISUAL_KIT_SKILL],
  components: {
    ...BOARD_COMPONENTS,
    link: { params: ["garden", "region"], regions: [] },
    "note-link": { params: ["garden", "note"], regions: [] },
    home: {
      params: [],
      regions: [...HOME_WITH_SETUP, RESOURCES_REGION],
      template: HOME_TEMPLATE,
    },
    garden: {
      params: [],
      regions: BOARD_COMPONENTS.garden,
      template: GARDEN_TEMPLATE,
    },
    lead: {
      params: [],
      regions: [...HOME_WITH_SETUP, CANVAS_REGION],
      template: LEAD_TEMPLATE,
    },
    snoozed: {
      params: [],
      regions: BOARD_COMPONENTS.snoozed,
      template: SNOOZED_TEMPLATE,
    },
  },
  results: [],
  ended: async () => {},
});
