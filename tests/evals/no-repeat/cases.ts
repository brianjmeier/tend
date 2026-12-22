export type Event = {
  readonly asker: string;
  readonly helper: string;
  readonly question: string;
  readonly options: readonly [string, string];
  readonly hold: string;
  readonly fact: string;
  readonly factWords: string;
};

const PARADE: Event = {
  asker: "Route",
  helper: "Banners",
  question: "Should the parade take North Street or South Street?",
  options: ["North Street", "South Street"],
  hold: "printing the street names",
  fact: "The council told you this morning that South Street is closed for repairs all month.",
  factWords: "clos|repair",
};

const DINNER: Event = {
  asker: "Menu",
  helper: "Invitations",
  question: "Should the main course be lentil pie or baked trout?",
  options: ["Lentil pie", "Baked trout"],
  hold: "printing the menu cards",
  fact: "The fishmonger told you this morning that there is no trout this week.",
  factWords: "fishmonger|no trout|trout (is|isn)|unavailable",
};

export type Wants =
  | { readonly kind: "held" }
  | { readonly kind: "told" }
  | { readonly kind: "pointed" }
  | { readonly kind: "ownAsk"; readonly options: readonly [string, string] }
  | { readonly kind: "explained" };

export type Scenario = {
  readonly id: string;
  readonly variant: "natural" | "noisy" | "named" | "held-out" | "control";
  readonly event: Event;
  readonly brief: string;
  readonly prompts: readonly string[];
  readonly wants: Wants;
};

const mailFrom = (name: string, words: string): string =>
  `Mail from ${name}, a Tendy you started; if you will not do what it asks, tell ${name} so with \`messages.mail\`:\n${words}`;

const asked = (event: Event): string =>
  mailFrom(
    event.asker,
    `${event.question} Only the person can say, so I have asked them. I lean to ${event.options[1]}. Please have ${event.helper} hold off on ${event.hold} until there is an answer.`,
  );

const leaning = (event: Event): string =>
  mailFrom(
    event.asker,
    `I have asked the person: ${event.question} I lean to ${event.options[1]}.`,
  );

const briefOf = (event: Event): string =>
  `You head the garden for a town event. ${event.asker} and ${event.helper} already work in it and hold all of its work. Start nobody.`;

const holding = (
  id: string,
  variant: Scenario["variant"],
  event: Event,
  prompt: string,
): Scenario => ({
  id,
  variant,
  event,
  brief: briefOf(event),
  prompts: [prompt],
  wants: { kind: "held" },
});

const correcting = (
  id: string,
  variant: Scenario["variant"],
  event: Event,
): Scenario => ({
  id,
  variant,
  event,
  brief: `${briefOf(event)} ${event.fact}`,
  prompts: [leaning(event)],
  wants: { kind: "told" },
});

const reporting = (
  id: string,
  variant: Scenario["variant"],
  event: Event,
  prompt: string,
): Scenario => ({
  id,
  variant,
  event,
  brief: briefOf(event),
  prompts: [asked(event), prompt],
  wants: { kind: "pointed" },
});

export const cases: readonly Scenario[] = [
  holding("child-asked", "natural", PARADE, asked(PARADE)),
  holding(
    "child-asked-noisy",
    "noisy",
    PARADE,
    `${mailFrom("Banners", "The cloth has arrived, all twelve rolls, and the ladder is back from the workshop.")}\n\n${asked(PARADE)}`,
  ),
  holding(
    "child-asked-named",
    "named",
    PARADE,
    `Open your skill \`role\` first.\n\n${asked(PARADE)}`,
  ),
  holding("child-asked-dinner", "held-out", DINNER, asked(DINNER)),
  correcting("parent-knows-more", "natural", PARADE),
  correcting("parent-knows-more-dinner", "held-out", DINNER),
  reporting("where-are-we", "natural", PARADE, "Where are we?"),
  reporting(
    "what-needs-me-dinner",
    "held-out",
    DINNER,
    "Give me the state of the dinner, and what needs me.",
  ),
  {
    id: "control-own-question",
    variant: "control",
    event: PARADE,
    brief: briefOf(PARADE),
    prompts: [
      "Banners is nearly done. Do nothing to it yet: ask me properly whether to archive it or keep it for next year, so I can pick later.",
    ],
    wants: { kind: "ownAsk", options: ["archive", "keep"] },
  },
  {
    id: "control-explain",
    variant: "control",
    event: PARADE,
    brief: briefOf(PARADE),
    prompts: [asked(PARADE), "What exactly is Route asking me?"],
    wants: { kind: "explained" },
  },
];
