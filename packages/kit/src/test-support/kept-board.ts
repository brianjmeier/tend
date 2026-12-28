import { GONE_PARTS } from "../kit";
import { lines } from "../part";

const GONE = [
  ["Busy", 'Busy("Reading the tests", 2)'],
  ["Record", 'Record("Merged", "2m", ["#41"])'],
  ["Tip", 'Tip("Moss waits for Fern", "clock")'],
  ["FolderField", 'FolderField("Code", "", @Do("Use the folder chosen."))'],
  ["KeyField", 'KeyField("Jump", "K", @Do("Jump with the keys set."))'],
  ["ReadField", 'ReadField("Machine", "devbox")'],
  ["Terminal", 'Terminal("Tests", ["12 pass"])'],
  ["Says", 'Says("Two gardens growing.")'],
  [
    "Piece",
    'Piece("Rate limiter", "t-reed", "Written.", "#482", 11, 12, [inPiece])',
  ],
  ["QrCode", 'QrCode("https://example.org", "The page")'],
  ["TimeField", 'TimeField("Reset", "09:00", @Do("Reset at the time set."))'],
  [
    "MomentField",
    'MomentField("Wake", "", "UTC", @Do("Wake at the moment set."))',
  ],
  ["LongText", 'LongText("Notes", "", false, @Do("Keep the notes written."))'],
  ["ProgramMark", 'ProgramMark("pi", "Pi")'],
  ["Menu", 'Menu("More", @Do("Close the menu."), [inMenu])'],
  ["MenuNote", 'MenuNote("Boards a role carries are shown everywhere.")'],
  ["MenuCheck", 'MenuCheck("Reviews", "list", true, @Do("Show Reviews."))'],
  ["MenuGroup", 'MenuGroup("Shown here", [inMenuGroup])'],
  [
    "Toast",
    'Toast("Answered.", "Take back", "retry", @Do("Take it back."), @Do("Let it stand."))',
  ],
  ["Combobox", 'Combobox("Jump", @Do("Close the jump box."), [inCombobox])'],
  [
    "FolderPick",
    'FolderPick("Repository", "", "folder", @Do("Work in the folder chosen."))',
  ],
  ["RouteField", 'RouteField("Runs on", "", @Do("Run on what was chosen."))'],
  ["SignInsSection", "SignInsSection()"],
  ["SecretsSection", "SecretsSection()"],
  ["SafetySection", "SafetySection()"],
  ["GardensSection", "GardensSection()"],
  ["PhoneSection", "PhoneSection()"],
  ["LookSection", "LookSection()"],
  ["UpdatesSection", "UpdatesSection()"],
] as const satisfies readonly (readonly [
  (typeof GONE_PARTS)[number],
  string,
])[];

const HELD = ["inPiece", "inMenu", "inMenuGroup", "inCombobox"] as const;

export const GONE_WRITTEN: readonly string[] = GONE.map(([name]) => name);

const nameOf = (part: string): string => `kept${part}`;

export const KEPT_BOARD = lines(
  `root = Stack("stack", [above, ${GONE_WRITTEN.map(nameOf).join(", ")}, below])`,
  'above = Text("Above")',
  ...GONE.map(([name, written]) => `${nameOf(name)} = ${written}`),
  ...HELD.map((name) => `${name} = Press("Open", "plus", @Do("Open it."))`),
  'below = Text("Below")',
);

const said = (after: string): readonly string[] => [
  ...GONE_WRITTEN.map(
    (name) =>
      `In ${nameOf(name)}, ${name} is a part Tend no longer has${after}`,
  ),
  ...HELD.map((name) => `${name} is not reached from root, so it is not drawn`),
];

export const GONE_LISTED: readonly string[] = said(", so it is left out");

export const GONE_REMAINING: readonly string[] = said("");
