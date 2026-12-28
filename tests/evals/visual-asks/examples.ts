import { questionGarden } from "../runner/question-server";

type Example = {
  id: string;
  subject: string;
  statements: string;
  context: string;
  question: string;
  options: [string, string][];
};

export const examples: Example[] = [
  {
    id: "rollout",
    subject: "Rename the shipped status",
    statements: [
      'root = Stack("stack", [path, proof, risk])',
      'path = Graph("Safe rollout order", [["old", "Today", "Only “sent” is recognized", "", "", ""], ["read", "Update readers", "Accept “sent” and “shipped”", ["tested", "good"], "", ""], ["write", "Rewrite orders", "Replace “sent” with “shipped”", ["not yet", "warn"], "", ""]], [["old", "read", "first"], ["read", "write", "then"]])',
      'proof = Table("Rollback rehearsal", ["Reader", "Before rewrite", "After rewrite"], [["Updated", "120 of 120 visible", "120 of 120 visible"], ["Old", "120 of 120 visible", ["18 hidden", "warn"]]], false)',
      'risk = Text("The orders are still there. Rolling back to the old reader after the rewrite hides 18 of them.")',
    ].join("\n"),
    context:
      "The rehearsal used a copy of 120 orders. No production rows were changed.",
    question: "What should we release today?",
    options: [
      ["Readers only", "Keep rollback safe. Leave stored orders unchanged."],
      [
        "Both steps",
        "Finish the rename. A rollback would also need to undo the rewrite.",
      ],
    ],
  },
  {
    id: "schedule",
    subject: "Refund notifications",
    statements: [
      'root = Stack("stack", [trial, example])',
      'trial = Table("One week of orders", ["Schedule", "Longest wait", "Weekly cost", "Fits $40 budget"], [["Hourly", "1 hour", "$84", ["$44 over", "warn"]], ["Every 4 hours", "4 hours", "$28", ["Yes", "good"]], ["Nightly", "24 hours", "$7", ["Yes", "good"]]], false)',
      'example = Section("A refund arrives at 09:05", "cards", [Card([Label("Hourly"), Title("10:00")]), Card([Label("Every 4 hours"), Title("12:00")]), Card([Label("Nightly"), Title("00:00 tomorrow")])])',
    ].join("\n"),
    context:
      "The trial replayed one week of orders. Schedules start at midnight, local time. Costs can change with volume.",
    question: "How often should we send refund notices?",
    options: [
      ["Hourly", "Spend $44 over budget for the shortest waits."],
      ["Every 4 hours", "Spend $28 a week. Nobody waits more than four hours."],
      ["Nightly", "Spend $7 a week. Some customers wait until tomorrow."],
    ],
  },
  {
    id: "storage",
    subject: "Draft recovery after a crash",
    statements: [
      'root = Stack("stack", [compare, limit])',
      'compare = Compare("Same crash, two outcomes", [memory, disk])',
      'memory = Side("Memory only", "plain", [Diagram("No local copy", "flow", [Node("a", "Type a draft", ["Ready in 2 ms"], "", "same"), Node("b", "Reopen the app", ["Draft is gone"], ["lost", "warn"], "same"), Edge("a", "b", "crash", "solid", "", "same")])])',
      'disk = Side("Save on device", "good", [Diagram("Local copy", "flow", [Node("c", "Type a draft", ["Saved in 35 ms"], "", "same"), Node("d", "Reopen the app", ["Draft is restored"], ["kept", "good"], "same"), Edge("c", "d", "crash", "solid", "", "same")])])',
      'limit = Text("In 20 restart trials, local drafts came back every time. They remain on this device until sent or discarded. Neither option syncs drafts.")',
    ].join("\n"),
    context:
      "We closed the app after it reported the draft ready. A crash during a write was not tested.",
    question: "Should drafts survive an app restart?",
    options: [
      ["Memory only", "Leave no draft on disk. Lose it on restart."],
      ["Save on device", "Recover unfinished work on this device."],
    ],
  },
];

export async function exampleAsk(example: Example) {
  const { actor, snapshot } = questionGarden();
  const answer = await actor.call("messages.ask", {
    key: example.id,
    subject: example.subject,
    context: example.context,
    holdsUp: example.subject,
    wait: { kind: "blocks" },
    answerWithinMinutes: 60,
    argument: { kind: "visual", statements: example.statements },
    questions: [
      {
        question: example.question,
        options: example.options.map(([label, consequence]) => ({
          label,
          consequence,
          lean: false,
          whole: null,
        })),
      },
    ],
  });
  if (answer.kind !== "queued") throw new Error(JSON.stringify(answer));
  return snapshot().asks[0]!;
}
