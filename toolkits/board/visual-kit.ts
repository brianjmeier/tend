import { TABLE_CELLS } from "tend";

export const GRAPH_LIMITS =
  "Graph allows up to 8 words per title, 8 per detail, 3 per state and 3 per edge label.";

export const KIT_TOPICS = [
  "all",
  "diagram",
  "code",
  "diff",
  "compare",
  "branches",
  "media",
  "work",
] as const;

export type KitTopic = (typeof KIT_TOPICS)[number];

export type KitRecipe = { readonly title: string; readonly statements: string };

export const VISUAL_KIT_RECIPES = {
  flow: {
    title: "System flow with modules, diff marks, and anchored annotations",
    statements: [
      'root = Diagram("Weather alerts", "flow", [station, daemon, e1, e2, p1, p2])',
      'station = Group("station", "Hill station", "same", [sensor])',
      'sensor = Node("sensor", "Thermometer", ["Hourly reading"], "", "same")',
      'daemon = Group("daemon", "Alert service", "same", [check, bell])',
      'check = Node("check", "Check temperature", ["Below freezing?"], "", "changed")',
      'bell = Node("bell", "Warn growers", [], "", "same")',
      'e1 = Edge("sensor", "check", "degrees Celsius", "solid", "", "same")',
      'e2 = Edge("check", "bell", "below zero", "solid", "", "same")',
      'p1 = Pin("sensor", "1", "The thermometer reports only on the hour.", "plain")',
      'p2 = Pin("check->bell", "2", "Zero itself no longer triggers a warning.", "good")',
    ].join("\n"),
  },
  erd: {
    title: "ERD with entities, keys, cardinalities, and annotations",
    statements: [
      'root = Diagram("Weather records", "erd", [sites, samples, e1, e2, p1])',
      'sites = Entity("sites", "Sites", [["id", "int", "PK"], ["backup_id", "int", "FK"]], "", "same")',
      'samples = Entity("samples", "Readings", [["id", "int", "PK"], ["site_id", "int", "FK"], ["temperature", "decimal", ""]], "", "same")',
      'e1 = Edge("sites", "sites", "backs up", "dashed", "0..*", "same")',
      'e2 = Edge("sites", "samples", "records", "solid", "1..*", "same")',
      'p1 = Pin("samples", "1", "A reading belongs to the site that measured it.", "plain")',
    ].join("\n"),
  },
  migration: {
    title: "A schema change as a diff of its ERD",
    statements: [
      'root = Migration("0007_station_owners.sql", "removes", [], [stations, owners, e1, p1])',
      'stations = Entity("stations", "stations", [["owner_id", "int", "FK", "added"], ["height", "int → numeric", "", "changed"], ["owner_name", "text", "", "removed"], ["other columns", "unchanged", ""]], "", "changed")',
      'owners = Entity("owners", "owners", [["id", "int", "PK"], ["name", "text", ""]], "", "added")',
      'e1 = Edge("stations", "owners", "owner_id", "solid", "", "added")',
      'p1 = Pin("stations", "!", "Every row is rewritten while it runs.", "warn")',
    ].join("\n"),
  },
  split: {
    title: "Diagram beside annotated pseudocode or diff",
    statements: [
      'root = Split("wide-left", [flow, code])',
      'flow = Diagram("Frost warning", "flow", [Node("cold", "Temperature below zero", [], "", "changed"), Node("alert", "Warn growers", [], "", "same"), Edge("cold", "alert", "yes", "solid", "", "same")])',
      'code = Code("Threshold", "diff", ["- if temp <= 0:", "+ if temp < 0:", "    notify()"], [[2, "Exactly zero no longer triggers a warning.", "good"]])',
    ].join("\n"),
  },
  diff: {
    title: "A change the reader can see before opening the code",
    statements: [
      'root = Stack("stack", [paths, evidence])',
      'paths = Compare("Same parcel, different route", [old, now])',
      'old = Side("Before", "plain", [Diagram("All parcels", "flow", [depot, sorter, van, sort, load])])',
      'now = Side("After", "good", [Diagram("Local parcels skip sorting", "flow", [depot, sorter, van, distant, load, direct])])',
      'depot = Node("depot", "Depot", [], "", "same")',
      'sorter = Node("sorter", "Sorting hub", [], "", "same")',
      'van = Node("van", "Delivery van", [], "", "same")',
      'sort = Edge("depot", "sorter", "every parcel", "solid", "", "same")',
      'load = Edge("sorter", "van", "sorted", "solid", "", "same")',
      'distant = Edge("depot", "sorter", "out of town", "solid", "", "changed")',
      'direct = Edge("depot", "van", "local", "solid", "", "added")',
      'evidence = Code("Dispatch", "diff", ["+ if (parcel.local) return loadVan(parcel);", "  sortAtHub(parcel);"], [[1, "Local parcels go straight to the van. The return skips the hub.", "good"]])',
    ].join("\n"),
  },
  walkthrough: {
    title: "Try a rule while its source stays in view",
    statements: [
      'root = Stack("stack", [setup, cases, rule])',
      'setup = Text("The same member visits at two different times.")',
      'cases = Tabs("Shop hours", [first, second])',
      'first = Tab("Open", [Text("They enter because the membership check passes.")])',
      'second = Tab("Closed", [Text("The door stays locked even for a member.")])',
      'rule = Code("Entry", "code", ["if (closed) return locked;", "return member ? enter : queue;"], [[1, "A closed shop settles this before membership matters.", "plain"], [2, "Only an open shop reaches this check.", "plain"]])',
    ].join("\n"),
  },
  compare: {
    title: "Compare two concrete paths through the same system",
    statements: [
      'root = Compare("A reading of zero", [before, after])',
      'before = Side("Before", "plain", [Diagram("Inclusive threshold", "flow", [Node("temp", "Zero degrees", [], "", "same"), Node("out", "Warn growers", [], "", "same"), Edge("temp", "out", "at or below zero", "solid", "", "same")])])',
      'after = Side("After", "good", [Diagram("Strict threshold", "flow", [Node("temp", "Zero degrees", [], "", "same"), Node("out", "Stay quiet", [], "", "changed"), Edge("temp", "out", "not below zero", "solid", "", "changed")])])',
    ].join("\n"),
  },
  branches: {
    title: "Branching options for discussion (or versions)",
    statements: [
      'root = Stack("stack", [options, pick])',
      'options = Branches("Sensor location", "options", [optA, optB])',
      'optA = Branch("Orchard", "Measures frost close to the trees.", "", [Text("The trees shade the sensor in summer.")])',
      'optB = Branch("Hilltop", "Measures wind without shelter.", "", [Text("It can miss frost in the valley.")])',
      'pick = Ask("location", "Where should the sensor go?", [["Orchard", "Prioritize frost detection.", ""], ["Hilltop", "Prioritize wind data.", ""]], "sensor installation", "", 60, [optA, optB])',
    ].join("\n"),
  },
  media: {
    title: "A clip and the frame to look at",
    statements: [
      'root = Stack("cards", [clip, frame])',
      'clip = Media("/tmp/gate-opens.mp4", "The gate opens as the van arrives")',
      'frame = Media("/tmp/gate-stuck.png", "Where it used to stop")',
    ].join("\n"),
  },
  work: {
    title: "Field survey progress, dependencies and grouped tasks",
    statements: [
      'root = Stack("stack", [summary, visits, path, tasks])',
      'summary = Stack("cards", [Reading("Active crews", "2", "One per valley", []), Meter("6 of 9 sites checked", 6, 9)])',
      'visits = Chart("Sites checked", "bars", "Sites", ["Day", "Visits"], [["Mon", 1], ["Tue", 3], ["Wed", 2]])',
      'path = Diagram("Last survey", "flow", [Node("road", "Reopen pass", ["Heavy snow"], ["blocked", "warn"], "same"), Node("visit", "Visit ridge", [], "", "same"), Edge("road", "visit", "before", "solid", "", "same")])',
      'tasks = Table("Site visits", ["Site", "Crew", "Access"], [["East", [["Ridge", "North", ["Road closed", "warn"]]]], ["West", [["Pond", "South", "On foot"], ["Creek", "South", "By boat"]]]], true)',
    ].join("\n"),
  },
  facts: {
    title: "Live facts and the words written against them",
    statements: [
      'root = Stack("stack", [values, summary])',
      'values = Stack("cards", [release, decision])',
      'release = Fact("release", "Release", "shop.change", "change=41", "state")',
      'decision = Fact("decision", "Decision", "garden.ask", "ask=ask-7", "state")',
      'summary = Cited("summary", ["release", "decision"], "Release 41 waits on your decision.")',
    ].join("\n"),
  },
} as const satisfies Readonly<Record<string, KitRecipe>>;

const SECTION: Readonly<Record<Exclude<KitTopic, "all">, string>> = {
  diagram: [
    'Diagram(name, kind: "flow" | "erd" | "map", children)',
    '  Group(id, title, change: "same" | "added" | "removed" | "changed", children)  // nests up to 3 deep',
    '  Node(id, title, lines: string[], state: "" | "words" | ["words", tone], change)',
    '  Entity(id, title, fields: [["name", "type", "PK" | "FK" | ""]], state, change)',
    "  TendyNode(id, line)  // live Tendy card inside any Diagram",
    '  Edge(from, to, label, style: "solid" | "dashed" | "thick" | "both", cardinality, change)',
    '  Pin(target: id | "from->to", mark, note, tone: "plain" | "good" | "warn" | "waits")',
    '  Look(target: Node or Entity id, @Do("what the Tendy is told when the person presses Look on that box"))  // at most one per box',
    "",
    "Example (flow + groups + pins):",
    VISUAL_KIT_RECIPES.flow.statements,
    "",
    "Example (erd):",
    VISUAL_KIT_RECIPES.erd.statements,
    "",
    'Migration(name, risk: "adds" | "changes" | "removes", undrawn: string[], [Entity, Node, Edge, Pin])  // a schema change as an ERD diff; a field takes a fourth word, "added", "removed" or "changed"',
    'Policies([["table", "turned on" | "turned off" | "off" | "", [["policy", "who", ["select", "insert", "update", "delete"], "every row" or its condition, change]]]])  // who may reach which rows, in a section of its own beside the Migration',
    "",
    "Example (migration):",
    VISUAL_KIT_RECIPES.migration.statements,
  ].join("\n"),
  code: [
    'Code(title, kind: "code" | "pseudocode" | "diff", lines: string[], annotations: [[lineNumber, note, tone]])',
    'Split(ratio: "equal" | "wide-left" | "wide-right", children)  // 2 or 3 panes side by side',
    "",
    "Example (Diagram beside diff/pseudocode):",
    VISUAL_KIT_RECIPES.split.statements,
  ].join("\n"),
  diff: [
    "A diff explains a change in behavior. Draw it first. If the reader covered the code and paragraphs, could they point to the difference and tell who experiences it?",
    "Follow one concrete input all the way to its old outcome and its new one. Then try an input just outside the change. Show that path too. A reader who sees only the exceptional case might think the new rule applies to everyone.",
    "Use Compare with a Diagram on each side. Keep shared landmarks in place. Draw the fork where the rule changes, label the outgoing arrows with the conditions, and give every path a visible ending. A single diagram with both removed and added routes also works. Use everyday names for steps and results, leaving commands, variable names and syntax for the code.",
    "Under the picture, use Code to verify the change. Copy a few relevant diff lines verbatim, with their signs. Annotate the changed line that accounts for the different path. A brief Explain can qualify uncertainty. A Look can offer deeper investigation.",
    "Use a supplied patch directly. For a pull request, read pr.diff and the surrounding code first.",
    "",
    VISUAL_KIT_RECIPES.diff.statements,
  ].join("\n"),
  compare: [
    "Compare(name, [Side(label, tone, children), ...])  // 2 to 4 sides, side-by-side with Flip toggle",
    "",
    "Example:",
    VISUAL_KIT_RECIPES.compare.statements,
  ].join("\n"),
  branches: [
    'Branches(name, mode: "options" | "versions", [Branch(name, summary, state, children), ...])  // 2 to 8 branches, with Compare toggle',
    'Ask(key, question, options: [["label", "what it leads to", "lean" | ""]], holdsUp, assumption: "" | "what you assume meanwhile", minutes, about: [statements])  // its own statement; the person\'s choice, raised as your ask when the note is written',
    "",
    "Standalone board.note example. For messages.ask, use the branches alone without pick; the question already holds the choices.",
    VISUAL_KIT_RECIPES.branches.statements,
  ].join("\n"),
  media: [
    'Media("/absolute/path.mp4", caption)  // an image, or a video that loads and plays in place when the person presses play, on the board and on their phone',
    "Tend copies the file when you draw it, so draw again after you change it. It takes PNG, JPEG, GIF, WebP, AVIF, MP4, M4V, MOV and WebM up to 64 MiB; an H.264 MP4 plays everywhere. Save a file from the web first. An image written into an HTML page works too, but a video there never plays.",
    "To ask about what it shows, put Media in the visual of messages.ask, or beside an Ask in a note.",
    "",
    "Example:",
    VISUAL_KIT_RECIPES.media.statements,
  ].join("\n"),
  work: [
    'Risks([["the risk", "what prevents it", "prevented" | "open" | "yours"]])  // worst first; "" for the prevention of an open risk, "yours" where the person judges it',
    'Compose Reading(name, value, note, trend), Meter(words, done, of), Diagram (with TendyNode), Board(name, [Column(name, [Card(...)])]), Table(name, columns, rowsOrGroups, opensFirst), Chart(name, "line" | "bars", up, columns, rows), Graph(name, nodes, edges), Explain(8 fields).',
    TABLE_CELLS,
    'Live facts in a note: Fact(id, label, source, params, field) shows a value Tend reads from a source board.sources lists and keeps current with no turn of yours. params is one string of name=value pairs joined by &, giving exactly the parameters the source takes, as "change=41". To cite where one of your asks stands, name it in Fact(id, label, "garden.ask", "ask=<the ask\'s id>", "state"); to ask the person something, draw an Ask. The waits tone, on any part, is only for what the person must answer: a note that uses it with no Ask and no garden.ask Fact is refused. Cited(id, [fact ids], "text") marks your words as written against those facts, and shows when they may be stale; give each Cited in a note its own id.',
    "",
    "Example:",
    VISUAL_KIT_RECIPES.work.statements,
    "",
    "Live facts example:",
    VISUAL_KIT_RECIPES.facts.statements,
  ].join("\n"),
};

export const kitReferenceFor = (topic: KitTopic): string => {
  if (topic === "all")
    return Object.entries(SECTION)
      .map(([one, section]) => `## ${one}\n${section}`)
      .join("\n\n");
  return SECTION[topic];
};

const SKILL_BODY = `# Composing visual boards with Tend's OpenUI Kit

## Explain a diff visually

${SECTION.diff}

## Explore a rule

A quick fact has one answer. Give it in plain chat, as briefly as requested. When comparing inputs to one rule, let the reader try the alternatives on the board. When the rule itself has changed, use the diff recipe above.

A reader with only the board should be able to predict a new outcome. Give the general rule in the shared setup, including what it applies to and what stays fixed. Use evidence you have checked and name what remains uncertain. Use Tabs to vary one condition at a time. Each Tab shows its outcome and how the rule produces it. Switching a tab changes only the view. Use Ask when the person actually has to decide.

When the reader wants to try one rule and check its code, include both Tabs and Code in the same note. Keep the supplied lines verbatim in Code as strings. Annotate each deciding check in execution order, including early returns that skip later checks.

The statements argument takes OpenUI. In this example "stack" is a layout, "code" is a kind and "plain" is a tone. Keep those values and the argument positions. Adapt the words and the number of cases. For a comparison without code, omit the rule statement and its reference in the stack.

\`\`\`
${VISUAL_KIT_RECIPES.walkthrough.statements}
\`\`\`

## Draw on a question

For a decision, give \`messages.ask\` a visual argument: \`{ kind: "visual", statements }\`. Use read-only OpenUI. The person sees the initial view before opening any tab or detail. Keep the deciding evidence there and put only supporting detail in \`context\`. The options already belong to the question, so omit live data, actions and nested asks. The drawing travels with the question; change it with \`messages.revise\` using the same key.

## Keep progress current

For work that changes while the person is away, check \`board.sources\` first. Propose a live region with \`board.add\` when they want ongoing tracking. For example, build-and-land.progress tracks changes across gardens, build-and-land.tickets shows the garden’s own tickets, and build-and-land.flow draws dependencies. Link a child’s existing view when it already covers the request.

For a custom watch without a matching source, use a listener if you hold one. Keep one named note updated. Include work already open in scope, links, what changed, what is waiting and who acts next. Show when you last checked in the person’s local time. Mark missing or stale data. Verify the first refresh and the next scheduled look before calling it live.

## Show a child’s work here

“Keep the build plan here” or “Show both review queues side by side”: link the original in each direct child. Use \`garden.peers\` for the child ID and \`board.component\` for its kept region IDs and named notes. If \`t-moss\` wrote \`board.note({name: "plan", title: "Build plan", statements: 'Markdown("First slice ready")'})\`, propose \`board.link({region: "build-plan", tendy: "t-moss", childNote: "plan"})\`. For its kept review region, use \`board.link({region: "reviews", tendy: "t-moss", childRegion: "reviews"})\`. Give exactly one target and a separate name to each link. The person keeps or drops it. Once kept, place it with \`board.move\` like any region. Replacing the child's note under the same name updates the link; erasing it leaves the link unavailable until that name returns. No refresh messages. To remove just this link, use \`board.erase({kind: "region", name: "build-plan"})\`.

Notes show read-only parts here. A note containing a question, an action or live garden content opens in its original child, where those controls belong. A missing, moved or offline child shows no stale content. An older board reader that cannot list note names must be updated before linking a note; existing region links still work.

For a one-time explanation, draw a note instead. For a child’s pending question, point to the original card; don’t ask it again.

## Pick the right composition (by what the person asks)

- **"How does X work?" / "walk me through…" / "what talks to what?"** → \`Diagram("...", "flow" | "map", [Group(...), Node(...), Edge(...), Pin(...)])\`
- **"What's the schema / data model / tables?"** → \`Diagram("...", "erd", [Entity(...), Edge(..., "1..*"), Pin(...)])\`
- **"What does this migration do?" / a schema change** → \`Migration("...", risk, undrawn, [Entity(...), Edge(...), Pin(...)])\` with change marks on the fields that differ
- **"What could go wrong?" / is it safe** → \`Risks([["the risk", "what prevents it", "prevented"], ["another", "", "open"]])\`; never call a risk prevented by a promise
- **A code path or pseudocode beside a map** → \`Split("wide-left", [Diagram(...), Code(..., "pseudocode" | "diff", lines, annotations)])\`
- **Comparing two concrete views of a system** → \`Compare("...", [Side("Before", "plain", [...]), Side("After", "good", [...])])\` or \`change\` marks (\`"added"\`, \`"removed"\`, \`"changed"\`) directly on \`Diagram\` / \`Code\`
- **"Should we do X or Y?" / "help me think through the trade-offs" / "compare approaches" / iterating design versions (v1 → v2)** → \`Branches("...", "options" | "versions", [Branch(...), Branch(...)])\` for exploring alternatives in depth. Use a \`Table\` when the same facts matter for every option. Only in a standalone board note can you add an \`Ask(..., [optA, optB])\` beside the branches.
- **"What's going on?" / "where is the release train stuck?" / live work status** → \`Stack\` combining \`Reading\` / \`Meter\`, \`Diagram\` with \`TendyNode\` or \`Graph\`, \`Board\`/\`Column\`, or folded \`Table\`. Put a value that changes without you (a check, a state, where one of your asks stands) in a \`Fact\`, never in your own words. Use \`Explain\` only for a single change/finding brief, never for comparing competing options.
- **"Show me the recording / screenshot / demo"** → \`Media("/absolute/path.mp4", "what to look for")\` plays a video or shows an image in the note itself
- **"Chart / graph / plot X over time" / numbers across days, weeks or things** → \`Chart("...", "line" | "bars", "what the numbers count", ["Day", "Line one", ...], [["18 Nov", 40, ...], ...])\`: numbers on both axes, each value on hover, a key for two lines or more. Never draw a chart as an image, a page or ASCII.

## Explain a change visually

Draw how it works. Trace a concrete input through the changed part to the outcome the person will see. Show the actual relationships with \`Diagram\` edges and change marks, annotate the relevant lines with \`Code\`, or use the composition that fits the evidence. A listener, for example, can show which events feed its check and which outputs fire when it matches.

**Anti-pattern:** Two paragraphs labelled “Before” and “After” in boxes, even with an arrow between them, leave the reader to reconstruct the change. Reserve \`Compare\` for two concrete views such as two diagrams or two code paths. A brief \`Explain\` can accompany the drawing.

For a save proposal, put the explanation in the proposal’s own statements. Keep it read-only and compact. The board supplies the approval and the full source diff, so omit presses, Looks and raw diff tabs.

## Readability rules (enforced by code)

1. ${GRAPH_LIMITS} For Diagram, Node title ≤ 8 words, detail line ≤ 10 words (at most 4 lines), Edge label ≤ 4 words, Pin note ≤ 24 words.
2. **Link what you lay out:** a Diagram with 5 or more nodes and no Edge or Group is refused; join related items with \`Edge\`s and \`Group\`s, or use a \`Table\` or \`Board\` for flat lists.
3. **Avoid hairballs:** Keep each node ≤ 10 edges; group modules into \`Group\`s or split complex views into \`Branches\` or \`Tabs\`.
4. **Annotate on top with \`Pin\`:** Anchor remarks directly to a node/group id or \`"from->to"\` edge instead of writing paragraphs below.
5. **Draw diagrams with \`Diagram(...)\`, not ASCII in chat or Markdown,** so Tend lays them out at every width.
6. **Say it once:** After drawing, reply in chat with only a 1-line pointer and what you need from the person.

## Recipes

${KIT_TOPICS.filter((topic) => topic !== "diff" && topic !== "all")
  .map((topic) => `## ${topic}\n${SECTION[topic]}`)
  .join("\n\n")}`;

export const VISUAL_KIT_SKILL = {
  name: "visual-kit",
  description:
    "Read before explaining a diff, showing how something works or comparing outcomes. Draw the behavior on the board before replying in chat. Include code as supporting evidence.",
  body: SKILL_BODY,
  withTools: ["note", "describe"] as readonly string[],
};
