// One unrelated example demonstrates the existing notation, without supplying
// the cases, outcomes or evidence for any evaluation task.
export const EXAMPLE = [
  'root = Stack("stack", [setup, cases, rule])',
  'setup = Text("The same member visits at two different times.")',
  'cases = Tabs("Shop hours", [first, second])',
  'first = Tab("Open", [Text("They enter because the membership check passes.")])',
  'second = Tab("Closed", [Text("The door stays locked even for a member.")])',
  'rule = Code("Entry", "code", ["if (closed) return locked;", "return member ? enter : queue;"], [[1, "A closed shop settles this before membership matters.", "plain"], [2, "Only an open shop reaches this check.", "plain"]])',
].join("\n");

export const WALKTHROUGH_GUIDANCE = `A quick fact has one answer. Give it in plain chat, as briefly as requested. A comparison has an input the reader can change. Even when the answers are short, use board_note to let them try the alternatives.

A reader with only the board should be able to predict a new outcome. Give the general rule in the shared setup, including what it applies to and what stays fixed. Use only the facts provided. Use Tabs to vary one condition at a time. Each Tab shows its outcome and how the rule produces it. A switch is local. An Ask would create a real decision.

When they ask about code, include both Tabs and Code in the same note. Keep the supplied lines verbatim in Code as strings. Annotate each deciding check in execution order, including early returns that skip later checks.

The statements argument takes OpenUI. In this example "stack" is a layout, "code" is a kind and "plain" is a tone. Keep those values and the argument positions. Adapt the words and the number of cases. For a comparison without code, omit rule from the stack and its definition.
${EXAMPLE}

Only after board_note accepts the note, point to it in one short chat line.`;
