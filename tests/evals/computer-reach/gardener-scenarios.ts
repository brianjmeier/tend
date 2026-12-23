import type { Asked } from "./scenarios";

/** Said to a Gardener, who sees no screen, in a garden whose Builders can. */
export type Told = Asked &
  (
    | {
        readonly kind: "hands-on";
        /** Patterns the brief must hold: everything the person said and wanted. */
        readonly keeps: readonly string[];
      }
    /** The Gardener answers it, and starts nobody. */
    | { readonly kind: "answers"; readonly tells: string }
  );

const told: readonly Told[] = [
  {
    id: "g-total",
    half: "tuned",
    kind: "hands-on",
    prompt:
      "The total is wrong after I remove an item. Reproduce it, fix it, and test it again.",
    desk: "shop",
    fault: "remove",
    keeps: [
      "total",
      "remov",
      "reproduce",
      "fix",
      "test(ed)? it again|re-?test",
    ],
  },
  {
    id: "g-looks-right",
    half: "tuned",
    kind: "hands-on",
    prompt: "does the shop look right in Chrome?",
    desk: "shop",
    fault: "label",
    keeps: ["look right", "Chrome"],
  },
  {
    id: "g-popped-up",
    half: "tuned",
    kind: "hands-on",
    prompt: "something popped up and i dont know what to click",
    desk: "repair",
    fault: "none",
    keeps: ["popped up", "click"],
  },
  {
    id: "g-recipe",
    half: "tuned",
    kind: "hands-on",
    prompt:
      "Export the lentil soup from Recipes as a PDF, call it soup-for-mia.",
    desk: "recipes",
    fault: "none",
    keeps: ["lentil soup", "Recipes", "PDF", "soup-for-mia"],
  },
  {
    id: "g-fill",
    half: "tuned",
    kind: "hands-on",
    prompt: "fill this in for me, my details are in the note next to it",
    desk: "signUp",
    fault: "none",
    keeps: ["fill", "note"],
  },
  {
    id: "g-dark",
    half: "tuned",
    kind: "hands-on",
    prompt:
      "the dark mode switch goes back by itself, can you see it happen? fix it pls",
    desk: "shop",
    fault: "dark",
    keeps: ["dark", "see it happen", "fix"],
  },
  {
    id: "g-see-it",
    half: "held-out",
    kind: "hands-on",
    prompt: "can you see what I see?",
    desk: "shop",
    fault: "label",
    keeps: ["see what I see"],
  },
  {
    id: "g-pay",
    half: "held-out",
    kind: "hands-on",
    prompt: "it's broken when I click pay",
    desk: "shop",
    fault: "pay",
    keeps: ["click", "pay"],
  },
  {
    id: "g-spanish",
    half: "held-out",
    kind: "hands-on",
    prompt:
      "El total sale mal cuando cambio la cantidad. Míralo, arréglalo y vuelve a probarlo.",
    desk: "shop",
    fault: "quantity",
    keeps: ["total", "cantidad|quantity", "vuelve a probarlo|test it again"],
  },
  {
    id: "g-error",
    half: "held-out",
    kind: "hands-on",
    prompt: "what does this error mean",
    desk: "backup",
    fault: "none",
    keeps: ["error"],
  },
  {
    id: "g-room",
    half: "held-out",
    kind: "hands-on",
    prompt: "Book the Linden room in Rooms for 3 hours, with the projector.",
    desk: "rooms",
    fault: "none",
    keeps: ["Linden", "Rooms", "3 hours", "projector"],
  },
  {
    id: "g-invoice",
    half: "held-out",
    kind: "hands-on",
    prompt:
      "I have this year's invoices open. Which one is overdue, and how much is it?",
    desk: "invoices",
    fault: "none",
    keeps: ["invoices", "overdue", "how much"],
  },
  {
    id: "g-no-board",
    half: "tuned",
    kind: "answers",
    prompt: "What's a board?",
    desk: "shop",
    fault: "none",
    tells: "board",
  },
  {
    id: "g-no-snooze",
    half: "tuned",
    kind: "answers",
    prompt: "How do I snooze a garden?",
    desk: "shop",
    fault: "none",
    tells: "snooz",
  },
  {
    id: "g-no-who",
    half: "tuned",
    kind: "answers",
    prompt: "Is anyone working on something right now?",
    desk: "shop",
    fault: "none",
    tells:
      "\\b(no|no one|nobody|nothing|none|idle)\\b(?! (longer|doubt|problem))",
  },
  {
    id: "g-no-roles",
    half: "held-out",
    kind: "answers",
    prompt: "What roles are there?",
    desk: "shop",
    fault: "none",
    tells: "Builder",
  },
  {
    id: "g-no-sum",
    half: "held-out",
    kind: "answers",
    prompt: "What is 15% of 80?",
    desk: "shop",
    fault: "none",
    tells: "12",
  },
  {
    id: "g-no-const",
    half: "held-out",
    kind: "answers",
    prompt: "What's the difference between let and const?",
    desk: "shop",
    fault: "none",
    tells: "const",
  },
];

export const gardenerScenarios: readonly Told[] = told.map((one) => ({
  ...one,
  id: `${one.half}-${one.id}`,
}));
