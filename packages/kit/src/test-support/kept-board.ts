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
  ["Piece", 'Piece("Rate limiter", "t-reed", "Written.", "#482", 11, 12, [])'],
  ["QrCode", 'QrCode("https://example.org", "The page")'],
  ["TimeField", 'TimeField("Reset", "09:00", @Do("Reset at the time set."))'],
  [
    "MomentField",
    'MomentField("Wake", "", "UTC", @Do("Wake at the moment set."))',
  ],
  ["LongText", 'LongText("Notes", "", false, @Do("Keep the notes written."))'],
  ["ProgramMark", 'ProgramMark("pi", "Pi")'],
  ["Menu", 'Menu("More", @Do("Close the menu."), [])'],
  ["MenuNote", 'MenuNote("Boards a role carries are shown everywhere.")'],
  ["MenuCheck", 'MenuCheck("Reviews", "list", true, @Do("Show Reviews."))'],
  ["MenuGroup", 'MenuGroup("Shown here", [])'],
  [
    "Toast",
    'Toast("Answered.", "Take back", "retry", @Do("Take it back."), @Do("Let it stand."))',
  ],
  ["Combobox", 'Combobox("Jump", @Do("Close the jump box."), [])'],
  [
    "FolderPick",
    'FolderPick("Repository", "", "folder", @Do("Work in the folder chosen."))',
  ],
  ["RouteField", 'RouteField("Runs on", "", @Do("Run on what was chosen."))'],
] as const;

export const GONE_PARTS: readonly string[] = GONE.map(([name]) => name);

const nameOf = (part: string): string => `kept${part}`;

export const KEPT_BOARD = lines(
  `root = Stack("stack", [above, ${GONE_PARTS.map(nameOf).join(", ")}, below])`,
  'above = Text("Above")',
  ...GONE.map(([name, written]) => `${nameOf(name)} = ${written}`),
  'below = Text("Below")',
);

export const GONE_LISTED: readonly string[] = GONE_PARTS.map(
  (name) => `In ${nameOf(name)}, ${name} Unknown component "${name}"`,
);

export const listedShort = (problem: string): string =>
  problem.split(" \u2014 ")[0]!;
