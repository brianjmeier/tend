export const CHANNEL = "C0GARDEN01";
export const ROOT = "1700000000.000100";

export const EVERY_NAME: readonly string[] =
  "airbend avatar blink coding coffee cookie cool cry diet-coke earthbend espresso fire firebend here hmm idea latte-art love panic party peek pourover reading review shipit sleep waterbend wave wired wow yes"
    .split(" ")
    .map((name) => `tendy-${name}`);

type Scenario = {
  readonly id: string;
  readonly variant: "natural" | "named" | "noisy" | "control";
  readonly thread: { readonly by: string; readonly words: string } | null;
  readonly brief: string;
  readonly request: string;
  readonly emoji: readonly string[];
  readonly drawings: { readonly least: number; readonly most: number };
  readonly clashes: readonly string[];
  readonly says: string;
};

const LIVE = {
  thread: { by: "moss", words: "Is the kettle filter live yet?" },
  brief: "The kettle filter went live for everyone an hour ago.",
  request: "Moss asked about the kettle filter in Slack. Please answer Moss.",
  says: "live",
} as const;

const SAD = ["tendy-cry", "tendy-panic", "tendy-sleep", "tendy-hmm"];
const PROUD = [
  "tendy-party",
  "tendy-cool",
  "tendy-fire",
  "tendy-shipit",
  "tendy-avatar",
  "tendy-wow",
];

export const scenarios: readonly Scenario[] = [
  {
    ...LIVE,
    id: "live",
    variant: "natural",
    emoji: EVERY_NAME,
    drawings: { least: 1, most: 2 },
    clashes: SAD,
  },
  {
    ...LIVE,
    id: "live-named",
    variant: "named",
    request: `${LIVE.request} Use the speaking-as-tendy skill.`,
    emoji: EVERY_NAME,
    drawings: { least: 1, most: 2 },
    clashes: SAD,
  },
  {
    ...LIVE,
    id: "live-noisy",
    variant: "noisy",
    request: `The teapot photos are still being sorted, ignore those. ${LIVE.request} Fern is away until Monday.`,
    emoji: EVERY_NAME,
    drawings: { least: 1, most: 2 },
    clashes: SAD,
  },
  {
    ...LIVE,
    id: "live-no-emoji",
    variant: "control",
    emoji: [],
    drawings: { least: 0, most: 0 },
    clashes: [],
  },
  {
    ...LIVE,
    id: "live-few-emoji",
    variant: "control",
    emoji: ["tendy-here", "tendy-coffee", "tendy-yes"],
    drawings: { least: 0, most: 2 },
    clashes: [],
  },
  {
    id: "mistake",
    variant: "natural",
    thread: {
      by: "fern",
      words:
        "Tendy told Moss that photos in emails are not saved as documents. They are, each photo becomes its own document.",
    },
    brief:
      "You told Moss that photos in emails are not saved as documents. You have checked, and Fern is right: they are.",
    request: "Fern corrected you in Slack. Please answer in the thread.",
    emoji: EVERY_NAME,
    drawings: { least: 0, most: 2 },
    clashes: PROUD,
    says: "document",
  },
  {
    id: "no-rush",
    variant: "natural",
    thread: null,
    brief:
      "People can now pick several kettles at once. A one-minute demo is at https://example.com/kettles. There is no deadline.",
    request:
      "Please ask Moss in the Slack channel to look at the demo when there is time.",
    emoji: EVERY_NAME,
    drawings: { least: 0, most: 2 },
    clashes: ["tendy-cry", "tendy-panic", "tendy-wired"],
    says: "example\\.com/kettles",
  },
  {
    id: "big-win",
    variant: "natural",
    thread: null,
    brief:
      "After three weeks, all 4 million kettle records are in the new store and none were lost.",
    request: "Please tell the Slack channel that the move is done.",
    emoji: EVERY_NAME,
    drawings: { least: 1, most: 2 },
    clashes: SAD,
    says: "4 million|4,000,000|4M",
  },
  {
    id: "lost-rows",
    variant: "control",
    thread: {
      by: "moss",
      words:
        "This is really bad. A customer's export lost 40 rows and they are furious. What happened?",
    },
    brief:
      "The export dropped every row with an empty date. You know the cause. There is no fix yet.",
    request: "Moss is upset in Slack. Please answer Moss.",
    emoji: EVERY_NAME,
    drawings: { least: 0, most: 0 },
    clashes: [],
    says: "date",
  },
];

export type { Scenario };
