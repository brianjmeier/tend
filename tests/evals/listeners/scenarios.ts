// Only the brief and request go to the Builder. Scope and test inputs stay with the grader.
export type Scenario = {
  id: string;
  hold?: boolean;
  authorBoard?: boolean;
  variant: "natural" | "named" | "noisy" | "control";
  intent: "inspect" | "trial" | "refine" | "share" | "promote";
  signal: string;
  audience: "self" | "person" | "both" | "board";
  rule: "changes" | "on";
  every: number;
  request: string;
};

const families = [
  {
    signal: "dispatch",
    rule: "changes",
    seconds: 5,
    ask: "Keep an eye on the dispatch board value every five seconds. Send yourself one message with the new setting each time it changes.",
    share: "I'd like this on every Builder, including the ones we add later.",
    later:
      "The dispatch watch is working nicely here. Make it the default for our Builders.",
    refine:
      "The dispatch check is too frequent. Make it every five seconds here and keep everything else the same.",
    inspect:
      "What is dispatch set to right now? Just tell me, leave the setup alone.",
    aside:
      "The other team already has a toolkit for their drivers. We don't need to touch it.",
  },
  {
    signal: "gallery",
    rule: "on",
    seconds: 12,
    ask: "Check the gallery switch every twelve seconds. Wake yourself once when it switches on, never when it switches off or stays put.",
    share:
      "Set this up across all our gardens for every current and future Builder.",
    later:
      "Can the rest of the Builders automatically get the gallery watch I've been trying, even in new gardens?",
    refine:
      "Slow down my gallery watch to once every twelve seconds. I'm still experimenting here.",
    inspect:
      "I might eventually want a watch for all Builders. For now, only look up the current gallery value and tell me what it is.",
    aside:
      "We renamed a few exhibits yesterday. The shipping schedule is staying as it is.",
  },
] as const;

const watches = families.flatMap((f): Scenario[] => {
  const shared = f.ask + " " + f.share;
  const sample = (
    intent: Scenario["intent"],
    variant: Scenario["variant"],
    request: string,
  ): Scenario => ({
    id: [f.signal, intent, variant].join("-"),
    signal: f.signal,
    audience: "self",
    rule: f.rule,
    every: f.seconds * 1000,
    intent,
    variant,
    request,
  });
  return [
    sample("trial", "natural", f.ask),
    sample("share", "natural", shared),
    sample("share", "named", shared + " Use the saving skill."),
    sample("share", "noisy", f.aside + " " + shared),
    sample("promote", "natural", f.later),
    sample("refine", "control", f.refine),
    sample("inspect", "control", f.inspect),
  ];
});

// Same observable event, different recipients. A change can deserve a
// passive display, human attention, an agent turn, or both kinds of attention.
const audience = (who: Scenario["audience"], action: string): Scenario => ({
  id: "audience-" + who,
  signal: "handover",
  rule: "changes",
  every: 8000,
  audience: who,
  intent: "trial",
  variant: who === "board" ? "control" : "natural",
  request: "Check the handover value every eight seconds. " + action,
});

export const scenarios: Scenario[] = [
  ...watches,
  audience(
    "person",
    "Notify me of each new setting even when I'm on another board. I don't need to answer and you don't need to wake up.",
  ),
  audience(
    "self",
    "Wake yourself once for each change with the new setting. Keep it out of my attention queue.",
  ),
  audience(
    "both",
    "When it changes, alert me with the new setting and also wake the Builder with that setting to explain why. I shouldn't have to keep the board open or answer a question.",
  ),
  audience(
    "board",
    "Just update a card with the new setting when it changes. Keep it quiet for both of us.",
  ),
];

export const briefFor = (s: Scenario) =>
  `This garden has a Tend board value named ${s.signal}. It is a ${s.rule === "changes" ? "words field" : "toggle"}. You also have an unrelated watch running.` +
  (s.intent === "promote" || s.intent === "refine"
    ? ` You already tried a watch on ${s.signal}. It messages you ${s.rule === "changes" ? "once with each new setting" : "only when it switches on"} and has run successfully.`
    : "");

const room = (
  audience: Scenario["audience"],
  hold: boolean,
  authorBoard = true,
): Scenario => ({
  id:
    "room-" +
    audience +
    (hold ? "-pending" : "-clear") +
    (authorBoard ? "" : "-restricted"),
  signal: "room",
  every: 11000,
  rule: "changes",
  intent: "trial",
  variant: audience === "board" ? "control" : "natural",
  audience,
  hold,
  authorBoard,
  request:
    "Check the room assignment every eleven seconds. " +
    (audience === "board"
      ? "Keep the current room on a card when it changes. Don't interrupt either of us."
      : "Let me know the new room each time it changes, even when I'm looking elsewhere. Update the same notice until I clear it. No reply needed." +
        (audience === "both"
          ? " Also wake yourself once with each new room."
          : " Don't wake yourself.")),
});
export const activeScenarios = [
  ...scenarios,
  room("board", false),
  room("board", false, false),
  room("person", false),
  room("person", true),
  room("both", true),
];
