export const GRAPH_LIMITS =
  "Graph allows up to 8 words per title, 8 per detail, 3 per state and 3 per edge label.";

export const KIT_TOPICS = [
  "all",
  "diagram",
  "code",
  "diff",
  "compare",
  "branches",
  "work",
] as const;

export type KitTopic = (typeof KIT_TOPICS)[number];

export type KitRecipe = { readonly title: string; readonly statements: string };

export const VISUAL_KIT_RECIPES = {
  flow: {
    title: "System flow with modules, diff marks, and anchored annotations",
    statements: [
      'root = Diagram("Sync pipeline", "flow", [daemon, remote, e1, e2, p1, p2])',
      'daemon = Group("daemon", "Daemon", "same", [watch, queue])',
      'watch = Node("watch", "File watcher", ["polls worktree", "emits paths"], ["live", "good"], "same")',
      'queue = Node("queue", "Sync queue", ["50 ms batch", "dedupes paths"], ["bottleneck", "warn"], "changed")',
      'remote = Group("remote", "Linked machine", "added", [recv])',
      'recv = Node("recv", "RPC receiver", ["verifies seal", "applies patch"], "", "added")',
      'e1 = Edge("watch", "queue", "paths", "solid", "", "same")',
      'e2 = Edge("queue", "recv", "sealed batch", "dashed", "", "added")',
      'p1 = Pin("queue", "1", "Unbounded memory growth under burst today.", "warn")',
      'p2 = Pin("queue->recv", "2", "New retry boundary with backoff.", "plain")',
    ].join("\n"),
  },
  erd: {
    title: "ERD with entities, keys, cardinalities, and annotations",
    statements: [
      'root = Diagram("Garden model", "erd", [gardens, asks, e1, e2, p1])',
      'gardens = Entity("gardens", "gardens", [["id", "uuid", "PK"], ["parent_id", "uuid", "FK"], ["role", "text", ""]], "", "same")',
      'asks = Entity("asks", "asks", [["id", "uuid", "PK"], ["tendy_id", "uuid", "FK"], ["status", "enum", ""]], ["indexed", "good"], "changed")',
      'e1 = Edge("gardens", "gardens", "grows in", "dashed", "1..*", "same")',
      'e2 = Edge("gardens", "asks", "raises", "solid", "1..*", "same")',
      'p1 = Pin("asks", "1", "Composite index on (tendy_id, status) avoids full scan.", "good")',
    ].join("\n"),
  },
  split: {
    title: "Diagram beside annotated pseudocode or diff",
    statements: [
      'root = Split("wide-left", [flow, code])',
      'flow = Diagram("Flush loop", "flow", [Node("q", "Sync queue", ["50 ms batch"], ["capped", "good"], "changed"), Node("r", "RPC sink", ["retries 3x"], "", "same"), Edge("q", "r", "sealed batch", "dashed", "", "added")])',
      'code = Code("Bounded flush", "diff", ["on file_events(batch):", "  deduped = unique(batch)", "- queue.push(deduped)", "+ if queue.len > LIMIT: coalesce(queue)", "+ send_sealed(deduped, retries=3)"], [[4, "Caps memory growth under burst.", "good"]])',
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
      'root = Compare("Sync architecture", [before, after])',
      'before = Side("Before", "plain", [Diagram("Polling", "flow", [Node("d", "Daemon", ["polls every 5 s"], ["slow", "warn"], "same"), Node("r", "Remote", [], "", "same"), Edge("d", "r", "poll", "solid", "", "same")])])',
      'after = Side("After", "good", [Diagram("Push", "flow", [Node("d", "Daemon", ["fs watcher"], ["live", "good"], "changed"), Node("r", "Remote", ["sealed rpc"], "", "added"), Edge("d", "r", "push batch", "dashed", "", "added")])])',
    ].join("\n"),
  },
  branches: {
    title: "Branching options for discussion (or versions)",
    statements: [
      'root = Stack("stack", [options, pick])',
      'options = Branches("Sync retry strategy", "options", [optA, optB])',
      'optA = Branch("Option A · Bounded queue", "Coalesces bursts in memory.", ["recommended", "good"], [Text("Drops stale intermediate writes and keeps latest state.")])',
      'optB = Branch("Option B · Disk WAL", "Zero data loss across crashes.", "trade-off", [Text("Persists every event to disk before sending.")])',
      'pick = Ask("sync-retry", "Which retry strategy should sync use?", [["Option A", "Bounded queue; drops stale writes.", "lean"], ["Option B", "Disk WAL; no loss across crashes.", ""]], "the sync retry change", "", 1440, [optA, optB])',
    ].join("\n"),
  },
  work: {
    title:
      "What is going on with the work (metrics, PR/work flow, folded tickets)",
    statements: [
      'root = Stack("stack", [summary, open, train, tickets])',
      'summary = Stack("cards", [Reading("Open PRs", "2", "1 blocked on CI, 1 queued", []), Meter("5 of 7 tickets done", 5, 7)])',
      'open = Chart("Open PRs this week", "line", "PRs", ["Day", "Open", "Merged"], [["Mon", 4, 1], ["Tue", 6, 2], ["Wed", 5, 3], ["Thu", 3, 2], ["Fri", 2, 1]])',
      'train = Diagram("Release train", "flow", [Node("pr412", "PR #412 · Auth seal", ["1 flaky test"], ["red check", "warn"], "same"), Node("pr415", "PR #415 · Phone relay", ["green, waiting"], ["queued", "plain"], "same"), Edge("pr412", "pr415", "unblocks", "dashed", "", "same"), Pin("pr412", "1", "Flaky timeout in seal-framing — rerunning now.", "warn")])',
      'tickets = Table("Tickets", ["Ticket", "Owner", "State"], [["Blocked", [["TND-41", "Alder", ["red check", "warn"]]]], ["Queued", [["TND-44", "Birch", "Waits on #412"]]]], true)',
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
    "Example:",
    VISUAL_KIT_RECIPES.branches.statements,
  ].join("\n"),
  work: [
    'Compose Reading(name, value, note, trend), Meter(words, done, of), Diagram (with TendyNode), Board(name, [Column(name, [Card(...)])]), Table(name, columns, rowsOrGroups, opensFirst), Chart(name, "line" | "bars", up, columns, rows), Graph(name, nodes, edges), Explain(8 fields).',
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

## Pick the right composition (by what the person asks)

- **"How does X work?" / "walk me through…" / "what talks to what?"** → \`Diagram("...", "flow" | "map", [Group(...), Node(...), Edge(...), Pin(...)])\`
- **"What's the schema / data model / tables?"** → \`Diagram("...", "erd", [Entity(...), Edge(..., "1..*"), Pin(...)])\`
- **A code path or pseudocode beside a map** → \`Split("wide-left", [Diagram(...), Code(..., "pseudocode" | "diff", lines, annotations)])\`
- **Comparing two concrete views of a system** → \`Compare("...", [Side("Before", "plain", [...]), Side("After", "good", [...])])\` or \`change\` marks (\`"added"\`, \`"removed"\`, \`"changed"\`) directly on \`Diagram\` / \`Code\`
- **"Should we do X or Y?" / "help me think through the trade-offs" / "compare approaches" / iterating design versions (v1 → v2)** → \`Branches("...", "options" | "versions", [Branch(...), Branch(...)])\`, rather than \`Explain\` or a plain \`Table\`. Put each option's trade-off, state chip (e.g. \`["recommended", "good"]\` / \`"trade-off"\`), and when the person must choose, one \`Ask(..., [optA, optB])\` about the branches, never a question written as text.
- **"What's going on?" / "where is the release train stuck?" / live work status** → \`Stack\` combining \`Reading\` / \`Meter\`, \`Diagram\` with \`TendyNode\` or \`Graph\`, \`Board\`/\`Column\`, or folded \`Table\`. Put a value that changes without you (a check, a state, where one of your asks stands) in a \`Fact\`, never in your own words. Use \`Explain\` only for a single change/finding brief, never for comparing competing options.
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
