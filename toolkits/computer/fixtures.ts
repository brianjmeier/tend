import {
  ALLOWED_APPS,
  defineRole,
  defineToolkit,
  gardenAskedFor,
  gardenStanding,
  isRecord,
  type AllowedApp,
  type Answer,
  type Json,
  type Tend,
} from "tend";
import type { Garden } from "tend/testing";
import { OUT_OF_CAPTURES } from "./bar";
import { eachLine, saidIn } from "./driver";
import type { AppHere } from "./allow";

type FakeProcesses = Garden["world"]["processes"];
type PipedProgram = Awaited<ReturnType<FakeProcesses["piped"]>>;

const bytes = (text: string) => new TextEncoder().encode(text);

export type Asked = {
  readonly id: number;
  readonly tool: string;
  readonly input: { readonly [key: string]: Json };
};
type Result = { readonly [key: string]: Json };
export type Answers = (asked: Asked) => Result | "never";

type Takes =
  "integer" | "number" | "string" | "boolean" | "array" | readonly string[];
type Tool = {
  readonly needs: readonly string[];
  readonly takes: { readonly [argument: string]: Takes };
};

const WINDOW = { pid: "integer", window_id: "integer" } as const;
const PLACE = { element_token: "string", x: "number", y: "number" } as const;
const MODE = { delivery_mode: ["background", "foreground"] } as const;
const WAIT = { post_action_wait: ["default", "none"] } as const;

/** What the driver Tend ships takes, of what Tend sends. tests/driver holds it to the real one. */
export const TOOLS: { readonly [tool: string]: Tool } = {
  list_windows: { needs: [], takes: { pid: "integer" } },
  bring_to_front: { needs: ["pid"], takes: { ...WINDOW } },
  launch_app: { needs: [], takes: { name: "string" } },
  get_window_state: {
    needs: ["pid", "window_id"],
    takes: {
      ...WINDOW,
      query: "string",
      screenshot_format: ["png", "jpeg"],
      screenshot_quality: "integer",
      max_image_dimension: "integer",
      tree_format: ["markdown", "elements", "both"],
      include_screenshot: "boolean",
      since: "string",
      timeout_ms: "integer",
      max_elements: "integer",
      max_depth: "integer",
    },
  },
  click: {
    needs: [],
    takes: {
      ...WINDOW,
      ...PLACE,
      ...MODE,
      ...WAIT,
      button: ["left", "right", "middle"],
      count: "integer",
    },
  },
  type_text: {
    needs: ["text"],
    takes: {
      ...WINDOW,
      ...MODE,
      ...WAIT,
      // It takes a point as well, and what is typed there never reached the field.
      element_token: "string",
      text: "string",
      literal: "boolean",
    },
  },
  press_key: {
    needs: ["key"],
    takes: { ...WINDOW, ...PLACE, ...MODE, ...WAIT, key: "string" },
  },
  hotkey: {
    needs: ["keys"],
    takes: { ...WINDOW, ...PLACE, ...MODE, ...WAIT, keys: "array" },
  },
  set_value: {
    needs: ["value"],
    takes: { ...WINDOW, ...WAIT, element_token: "string", value: "string" },
  },
  invoke_menu: {
    needs: ["pid", "window_id", "path"],
    takes: { ...WINDOW, ...MODE, path: "array" },
  },
  scroll: {
    needs: ["direction"],
    takes: {
      ...WINDOW,
      ...PLACE,
      ...MODE,
      ...WAIT,
      direction: ["up", "down", "left", "right"],
      amount: "integer",
    },
  },
  drag: {
    needs: ["from_x", "from_y", "to_x", "to_y"],
    takes: {
      ...WINDOW,
      ...MODE,
      ...WAIT,
      from_x: "number",
      from_y: "number",
      to_x: "number",
      to_y: "number",
    },
  },
};

const fits = (value: Json, takes: Takes): boolean => {
  if (typeof takes !== "string") return takes.includes(value as string);
  if (takes === "integer") return Number.isInteger(value);
  return takes === "array" ? Array.isArray(value) : typeof value === takes;
};

/** Why the driver would refuse a call before it does anything, or null. */
export const misfit = ({ tool, input }: Omit<Asked, "id">): string | null => {
  const known = TOOLS[tool];
  if (known === undefined)
    return `Permission denied: tool '${tool}' has no reviewed risk classification`;
  const missing = known.needs.find((name) => input[name] === undefined);
  if (missing !== undefined)
    return `Missing required ${known.takes[missing]} field: ${missing}`;
  const takes: Tool["takes"] = { ...known.takes, session: "string" };
  for (const [name, value] of Object.entries(input)) {
    if (takes[name] === undefined) return `${tool}: unknown argument ${name}`;
    if (!fits(value, takes[name])) return `${tool}: invalid argument ${name}`;
  }
  return null;
};

const LOOK: Result = {
  content: [
    { type: "text", text: "unread" },
    { type: "image", mimeType: "image/jpeg", data: "/9j/2Q==" },
  ],
  structuredContent: {
    pid: 70,
    window_id: 7,
    window_title: "Shopping",
    snapshot_id: "s00000001",
    screenshot_width: 1280,
    screenshot_height: 800,
    window_bounds: { x: 100, y: 50, width: 640, height: 400 },
    elements: [
      {
        element_token: "s00000001:1",
        role: "AXButton",
        is_password: false,
        frame: { x: 200, y: 100, w: 40, h: 20 },
      },
    ],
    tree_markdown: '- [1] AXButton "Add"\n(use invoke_menu)',
  },
};

export const text = (words: string, facts: Result = {}): Result => ({
  content: [{ type: "text", text: words }],
  structuredContent: facts,
});

const shown = (
  window_id: number,
  pid: number,
  app_name: string,
  title = "",
) => ({
  window_id,
  pid,
  app_name,
  title,
  bounds: { x: 100, y: 50, width: 640, height: 400 },
  is_on_screen: true,
  layer: 0,
  z_index: 100 - window_id,
});

const WINDOWS = [
  shown(7, 70, "Notes", "Shopping"),
  shown(9, 70, "Notes", "Recipes"),
  shown(8, 80, "Tend", "Tend"),
  shown(6, 81, "tend-computer"),
];

/** A Mac whose Notes has two windows and whose driver says yes to every action. */
export const calmMac: Answers = ({ tool, input }) => {
  if (tool === "list_windows")
    return text("windows", {
      windows:
        input.pid === undefined
          ? WINDOWS
          : WINDOWS.filter((one) => one.pid === input.pid),
    });
  if (tool === "launch_app") {
    const windows = WINDOWS.filter(
      (one) => `/Applications/${one.app_name}.app` === input.name,
    );
    return text("opened", { pid: windows[0]!.pid, windows });
  }
  if (tool === "get_window_state")
    return input.since === undefined
      ? LOOK
      : text("read", {
          snapshot_id: "s00000002",
          since_status: "diff",
          tree_diff: "",
        });
  if (tool === "type_text")
    return text("✅ Inserted.", {
      verified: true,
      effect: "confirmed",
      route: "accessibility",
    });
  return text("Sent. If nothing changed use invoke_menu.");
};

/** The calm Mac, whose driver says this of whether a field took what was typed. Without a word of it, letters can have missed their field. */
export const typingMac =
  (facts: Result): Answers =>
  (asked) =>
    asked.tool === "type_text"
      ? text(
          "📨 Sent (unverified) 4 char(s). For a browser tab use `browser_type`.",
          facts,
        )
      : calmMac(asked);

export const PANEL_ROWS =
  '  - AXSheet "Open" [id=open-panel]\n    - [4] AXRow "secret-plan.txt"';

/** The calm Mac with an Open panel up as Chrome has it: its rows are inside the app's own window. */
export const panelMac: Answers = (asked) => {
  const seen = calmMac(asked);
  if (asked.tool !== "get_window_state" || seen === "never") return seen;
  return {
    ...seen,
    structuredContent: {
      ...(seen.structuredContent as Result),
      ...(asked.input.since === undefined
        ? { tree_markdown: `- AXWindow "Shopping"\n${PANEL_ROWS}` }
        : {
            since_status: "diff",
            tree_diff:
              '+ AXSheet "Open" [id=open-panel]\n+ [4] AXRow "secret-plan.txt"',
          }),
    },
  };
};

const TOOLBAR = '- AXWindow "Shopping"\n  - [0] AXTextField "Address"';
const PAGE =
  '  - AXWebArea "Shopping"\n    - [1] AXButton "Add"\n    - AXStaticText = "2 items"';

/** The driver's own note, which no Tendy may read. */
export const DRIVERS_NOTE =
  "This app has not exposed its page content to accessibility yet. To get page content at once, relaunch the app with --force-renderer-accessibility.";
export const OLD_NOTE =
  "This browser window is on another Space. Confirm their effect after the window is shown, not from this read.";

/** The rows that hold one of the words, and what they are inside of. */
const rowsWith = (tree: string, query: string): string => {
  const wanted = query.toLowerCase().split("|");
  const rows = tree.split("\n");
  const depth = (row: string): number => row.search(/\S/);
  const isMatch = (row: string): boolean =>
    wanted.some((words) => row.toLowerCase().includes(words));
  return rows
    .filter((row, at) => {
      const after = rows.slice(at + 1);
      const end = after.findIndex((other) => depth(other) <= depth(row));
      return [row, ...(end === -1 ? after : after.slice(0, end))].some(isMatch);
    })
    .join("\n");
};

/** The calm Mac, whose Notes draws its windows as Chrome does. Of two windows one never has the rows of its page, and nobody says so. A page can also be late, which the driver does say. */
export const browserMac = (
  now: () => number,
  page: "there" | "missing" | { readonly lateUntil: number },
): Answers => {
  let taken = 0;
  return (call) => {
    // It compares what is at a point with the look's rows, and finds only the window there.
    if (
      call.tool === "click" &&
      page === "missing" &&
      call.input.x !== undefined &&
      call.input.delivery_mode !== "foreground"
    )
      return {
        ...text(
          'click: Another element is now at that point. Act on a token from the fresh state. (hit_mismatch: you saw AXWindow "Page" at this point; something else is there now). Nothing was sent.',
          { code: "target_changed", reason: "hit_mismatch", effect: "refused" },
        ),
        isError: true,
      };
    if (call.tool !== "get_window_state") return calmMac(call);
    const { query, since } = call.input;
    const isLate = typeof page === "object" && now() < page.lateUntil;
    // A page without rows may stand there as one empty row.
    const tree = isLate
      ? TOOLBAR
      : page === "missing"
        ? `${TOOLBAR}\n${PAGE.split("\n")[0]}`
        : `${TOOLBAR}\n${PAGE}`;
    taken += 1;
    const id = `s0000000${taken}`;
    const facts = LOOK.structuredContent as Result;
    return {
      content: [
        ...(LOOK.content as readonly Json[]),
        ...(isLate ? [{ type: "text", text: DRIVERS_NOTE }] : []),
      ],
      structuredContent: {
        ...facts,
        snapshot_id: id,
        elements: [],
        capture_coverage: {
          browser_chrome: { status: "may_be_incomplete_in_window_scope" },
        },
        ...(isLate ? { web_content_pending: DRIVERS_NOTE } : {}),
        ...(since === undefined
          ? {
              tree_markdown:
                typeof query === "string" ? rowsWith(tree, query) : tree,
            }
          : { since_status: "diff", tree_diff: '+ [1] AXButton "Add"' }),
      },
    };
  };
};

const FIND_BAR = {
  ...shown(12, 70, "Notes", "Find in page"),
  bounds: { x: 180, y: 90, width: 200, height: 40 },
  z_index: 200,
};

/** The calm Mac, whose Notes shows the rows of a window of its own in the look of the one under it, as Chrome does with its Find bar. The driver takes them in their own window alone. */
export const findBarMac =
  (
    bar: Partial<typeof FIND_BAR> = {},
    advises: "get_window_state" | "foreground" = "get_window_state",
    behindIt: readonly number[] = [13],
  ): Answers =>
  (asked) => {
    const { tool, input } = asked;
    if (tool === "list_windows")
      return text("windows", {
        windows: [
          ...WINDOWS,
          ...behindIt.map((window_id) => ({
            ...FIND_BAR,
            window_id,
            z_index: 150,
            ...bar,
          })),
          { ...FIND_BAR, ...bar },
        ],
      });
    if (input.element_token === undefined || input.window_id === 12)
      return calmMac(asked);
    const reason = `the addressed element could not be proven to belong to window ${String(input.window_id)}; take a fresh get_window_state snapshot and re-address it`;
    const code = "element_outside_target_window";
    return {
      ...text(`Background input refused (${code}): ${reason}`, {
        code,
        effect: "refused",
        reason,
        escalation: { recommended: advises, reason },
      }),
      isError: true,
    };
  };
/** What the driver needs for one part of a window, as was seen in Chrome. */
const PART_MS = 7;
const DRIVERS_MS = 1_000;
const DRIVERS_PARTS = 250;
/** The window from its corner, what the browser has above its page, and one row of the table. */
const TABLE = { x: 100, y: 50, width: 900, height: 800, top: 100, row: 40 };
const SECRET = "hunter2";

/** A browser with a table of so many rows in its page, and a password field below it. The driver reads a window from its top each time, whatever the picture shows, until its time or its number of parts runs out. */
export const tableMac = (rows: number) => {
  let scrolled = 0;
  let ms = 0;
  let taken = 0;
  const seesHigh = TABLE.height - TABLE.top;
  const most = Math.max(0, (rows + 1) * TABLE.row - seesHigh);
  type Part = {
    readonly depth: number;
    readonly role: string;
    readonly words: string;
    /** From the top of the page, or null for what stands above it. */
    readonly at: number | null;
    readonly isPassword?: boolean;
  };
  const parts: readonly Part[] = [
    { depth: 0, role: "AXWindow", words: ' "Shopping"', at: null },
    { depth: 1, role: "AXTextField", words: ' "Address"', at: null },
    { depth: 1, role: "AXWebArea", words: ' "Shopping"', at: null },
    { depth: 2, role: "AXTable", words: "", at: null },
    ...Array.from({ length: rows }, (_, row): readonly Part[] => [
      { depth: 3, role: "AXRow", words: "", at: row * TABLE.row },
      ...[`Item ${row + 1}`, "Porto", `${row * 3}`, "open"].flatMap((cell) => [
        { depth: 4, role: "AXCell", words: "", at: row * TABLE.row },
        {
          depth: 5,
          role: "AXStaticText",
          words: ` = "${cell}"`,
          at: row * TABLE.row,
        },
      ]),
    ]).flat(),
    {
      depth: 2,
      role: "AXTextField",
      words: ` "Password" = "${SECRET}"`,
      at: rows * TABLE.row,
      isPassword: true,
    },
  ];
  /** Chrome gives what is scrolled out of its page as a line at the edge. */
  const frameOf = ({ at }: Part) => {
    const [left, w] = [TABLE.x + 10, 200];
    if (at === null) return { x: left, y: TABLE.y + 10, w, h: 30 };
    const y = at - scrolled;
    const top = TABLE.y + TABLE.top;
    if (y + TABLE.row <= 0) return { x: left, y: top, w, h: 1 };
    if (y >= seesHigh)
      return { x: left, y: TABLE.y + TABLE.height - 1, w, h: 1 };
    return { x: left, y: top + y, w, h: TABLE.row - 4 };
  };
  const read = (input: Asked["input"]): Result => {
    const budget = (input.timeout_ms as number | undefined) ?? DRIVERS_MS;
    const wanted = (input.max_elements as number | undefined) ?? DRIVERS_PARTS;
    const words =
      typeof input.query === "string"
        ? input.query.toLowerCase().split("|")
        : null;
    const byTime = Math.floor(budget / PART_MS);
    const visited = Math.min(
      parts.length,
      byTime,
      words === null ? wanted : Infinity,
    );
    ms += visited * PART_MS;
    taken += 1;
    const id = `s${String(taken).padStart(8, "0")}`;
    const isCut = visited < parts.length;
    const listed = parts
      .slice(0, visited)
      .map((part, at) => ({ part, at }))
      .filter(({ part, at }, _, all) => {
        if (words === null) return true;
        // It keeps what a row it found is inside of.
        const end = all.findIndex(
          (one) => one.at > at && one.part.depth <= part.depth,
        );
        return all
          .slice(at, end === -1 ? undefined : end)
          .some((one) =>
            words.some((word) =>
              `${one.part.role}${one.part.words}`.toLowerCase().includes(word),
            ),
          );
      });
    const why =
      visited === byTime
        ? `the ${budget} ms timeout_ms budget ran out after ${visited} node(s) (9 discovered but not visited). Every element listed is real; elements after the cut are missing. If the element you need is absent, retry with a larger timeout_ms (e.g. 5000) or narrow with query / max_depth.`
        : `the max_elements node budget ran out after ${visited} node(s) (9 discovered but not visited). Every element listed is real; elements after the cut are missing. If the element you need is absent, retry with a larger max_elements or narrow with query / max_depth.`;
    const tree = [
      ...listed.map(
        ({ part, at }) =>
          `${"  ".repeat(part.depth)}- [${at}] ${part.role}${part.words}`,
      ),
      ...(isCut ? ["", `⚠️ PARTIAL TREE: ${why}`] : []),
    ].join("\n");
    return {
      content: [
        { type: "text", text: "unread" },
        ...(input.include_screenshot === false
          ? []
          : [
              {
                type: "image",
                mimeType: "image/jpeg",
                data: `at-${scrolled}`,
              },
            ]),
      ],
      structuredContent: {
        snapshot_id: id,
        window_title: "Shopping",
        screenshot_width: 1280,
        screenshot_height: 1138,
        window_bounds: {
          x: TABLE.x,
          y: TABLE.y,
          width: TABLE.width,
          height: TABLE.height,
        },
        capture_coverage: { browser_chrome: { status: "may_be_incomplete" } },
        truncated: isCut,
        ...(isCut
          ? {
              truncation_reason: visited === byTime ? "timeout" : "node_budget",
            }
          : {}),
        elements: listed.map(({ part, at }) => ({
          element_token: `${id}:${at}`,
          role: part.role,
          in_web_content: part.at !== null,
          ...(part.role === "AXStaticText"
            ? { title: part.words.slice(4, -1) }
            : {}),
          ...(part.isPassword === true ? { is_password: true } : {}),
          frame: frameOf(part),
        })),
        ...(input.since === undefined
          ? { tree_markdown: tree }
          : { since_status: "diff", tree_diff: "" }),
      },
    };
  };
  const answers: Answers = (asked) => {
    if (asked.tool === "get_window_state") return read(asked.input);
    if (asked.tool !== "scroll") return calmMac(asked);
    const by = 120 * (asked.input.amount as number);
    const before = scrolled;
    scrolled = Math.max(
      0,
      Math.min(most, scrolled + (asked.input.direction === "up" ? -by : by)),
    );
    ms += 200;
    return scrolled === before
      ? {
          ...text(
            "Background scroll is unavailable for this Electron/Chromium window on macOS: it drops background wheel events and keystrokes, and background scroll movement could not be established through accessibility.",
            { code: "background_unavailable", effect: "refused" },
          ),
          isError: true,
        }
      : text(
          `✅ Scrolled ${asked.input.direction} about ${Math.abs(scrolled - before)} pt in the background through accessibility (revealed the content just past the AXWebArea's edge; this Electron/Chromium window drops background wheel events).`,
          { path: "ax", verified: false, effect: "unverifiable" },
        );
  };
  return {
    answers,
    /** What the driver spent on it all. */
    ms: () => ms,
    /** The rows the picture shows now. */
    shows: () => ({
      first: Math.floor(scrolled / TABLE.row) + 1,
      last: Math.min(rows, Math.floor((scrolled + seesHigh) / TABLE.row)),
    }),
  };
};
export const TABLES_SECRET = SECRET;

type Allowed =
  | {
      readonly screen: boolean;
      readonly accessibility: boolean;
      /** What the helper says of a grant that is missing. */
      readonly says?: string;
    }
  | "cannot say";

/** What the helper says of a window, right before something is done there. */
type Now = {
  /** Whether secure keyboard entry is on, or was only left on by the app of that window. */
  readonly secure: "off" | "left" | "on";
  /** Whether what the person types may go to that app. */
  readonly persons: boolean;
  /** Who has the keyboard: that app, something over the app in front, the app the person went to, or nobody can tell. */
  readonly keys: "here" | "over" | "away" | "unknown";
  /** Where the cursor is: in the field a text goes into, in another one, or that this cannot be read or told. */
  readonly cursor: Json;
  /** Whether an Open or Save panel of the app is up, or that the Mac cannot tell. */
  readonly panel: "none" | "up" | "unsure";
  readonly front: boolean;
  readonly lands: boolean;
  /** Whether Home's own window beside Tendy would catch it. */
  readonly home: boolean;
  /** Whether the app said in time what lies at a place. */
  readonly isTold: boolean | null;
  /** Whether what the look showed at a place can still be there. */
  readonly isThere: boolean | null;
  /** Whether a row shows at its middle, and nothing over it. */
  readonly row: boolean;
};

/** An app as its signature has it, where a test says nothing else. */
export const appNamed = (name: string): AppHere => ({
  bundle: `com.example.${name}`,
  team: "HARBOUR001",
  developer: "Harbour Ltd",
  store: false,
  replaced: false,
  name,
  tend: name === "Tend" || name === "tend-computer",
  left: false,
  service: false,
});

/** How the helper says whether a field has the keyboard of its page, or why it was not given it. */
export type HelpersKeyboard = "has" | "none" | "front";

/** A test may observe a question and let the usual Mac answer it. */
type Helper = (asked: { readonly [key: string]: Json }) => object | undefined;

export type PlayedMac = {
  readonly asked: Asked[];
  /** What it was asked after an action, to tell what changed. */
  readonly after: Asked[];
  /** What the driver would not take, in its words. */
  readonly misfits: string[];
  readonly rows: Json[];
  /** Whether each line of rows or of acting told the bar to keep its windows out of screen recordings. */
  readonly keptOut: Json[];
  /** Where the bar was told the Tendy acts. */
  readonly acts: Json[];
  /** What the bar was asked about the Mac. */
  readonly questions: Json[];
  /** Runs that just before the answer to a later question of the bar is given, so many questions from now. */
  atQuestion(later: number, then: () => void): void;
  /** Keeps the bar's answers back, each as it was when asked, until the returned call sends them. */
  holdAnswers(): () => void;
  /** Keeps back only the bar's answer about the windows listed next, as it was when asked, until the returned call sends it. The bar answers later questions meanwhile. */
  holdsListing(): () => void;
  press(tendy: string): Promise<void>;
  allow(allowed: Allowed): void;
  /** What the helper reads of the app of that name, or that it cannot tell. */
  app(name: string, reads: Partial<AppHere> | "cannot say"): void;
  /** What the helper says of the window that is acted in. */
  now(is: Partial<Now>): void;
  /** What the helper says of a field, given its row in the look and whether a text has begun in it. It is as it was unless a test says more. */
  fieldIs(
    says: (
      looked: { readonly [key: string]: Json },
      isBegun: boolean,
    ) => "same" | "renamed" | "secure" | "unread" | "changed",
  ): void;
  /** What comes of giving a field the keyboard of its page. It has it then unless a test says more. */
  keyboardIs(says: () => HelpersKeyboard): void;
  /** The fields that were given the keyboard. */
  readonly given: readonly Json[];
  /** What the helper reads in a field now, or null when it cannot. It is what was set there last, with what was typed since, unless a test says more. */
  fieldHolds(reads: () => string | null): void;
  /** That window is an Open or Save panel. */
  panelIs(window: number): void;
  /** What the helper says an app's menus are called, from the left. */
  menus(titles: readonly string[] | "cannot say"): void;
  /** Answers what the bar is asked by itself, over windows that hold state. */
  helpedBy(helper: Helper): void;
  /** Typing takes this long for each letter, as in a browser, and every other action touches the app so many times, as far apart. Nothing but the end of the driver stops it. */
  actsSlowly(clock: Garden["clock"], msEach: number, touches: number): void;
  /** What reached an app since actions are slow: each letter, and a dot for any other touch. */
  touched(): string;
  /** The driver starts and never greets back. */
  mute(): void;
  /** What the next bar does when it is opened. */
  nextBar(how: "shows" | "ends" | "shows and ends" | "hangs"): void;
  /** Prints on the driver's output as it is, in the pieces given. */
  driverSays(...pieces: readonly (string | Uint8Array)[]): Promise<void>;
  ends(program: "bar" | "driver"): void;
  /** A bar told to close stays for a while, until the returned call. */
  lingers(): () => void;
  /** Which of the two run now. */
  running(): readonly ("bar" | "driver")[];
};

/** Plays the bar and the driver that computer use starts, each as often as it is started. */
export const playMac = (
  processes: FakeProcesses,
  folder: string,
  allowed: Allowed,
  answers: Answers,
): PlayedMac => {
  const helper = `${folder}/tend-computer`;
  const apps = new Map<string, Partial<AppHere> | "cannot say">();
  let now: Now = {
    secure: "off",
    persons: false,
    keys: "here",
    cursor: { is: "there" },
    panel: "none",
    front: true,
    lands: true,
    home: false,
    isTold: true,
    isThere: true,
    row: true,
  };
  const panels = new Set<Json>();
  let fieldNow: Parameters<PlayedMac["fieldIs"]>[0] = () => "same";
  let keyboardIs: Parameters<PlayedMac["keyboardIs"]>[0] = () => "has";
  const given: Json[] = [];
  let fieldReads: Parameters<PlayedMac["fieldHolds"]>[0] = () => {
    const at = asked.map(({ tool }) => tool).lastIndexOf("set_value");
    const typed = asked
      .slice(at + 1)
      .filter(({ tool }) => tool === "type_text");
    return [asked[at]?.input.value, ...typed.map(({ input }) => input.text)]
      .map((one) => String(one ?? ""))
      .join("");
  };
  let helps: Helper | null = null;
  let menus: Json = { titles: ["Apple", "Notes", "File", "Edit", "Probe"] };
  /** What the helper reads of an app, told with each question which ones the person leaves out. */
  const appOf = (name: string, exclude: unknown): AppHere | null => {
    const told = apps.get(name) ?? {};
    if (told === "cannot say") return null;
    const left = Array.isArray(exclude) && exclude.includes(name);
    return { ...appNamed(name), left, ...told };
  };
  const ownerOf = (window: Json, exclude: unknown) => {
    const found = ["", "any-after"]
      .flatMap((session) => {
        const listed = answers({
          id: 0,
          tool: "list_windows",
          input: { session },
        });
        const facts = listed === "never" ? {} : listed.structuredContent;
        return isRecord(facts) && Array.isArray(facts.windows)
          ? facts.windows
          : [];
      })
      .find((one) => isRecord(one) && one.window_id === window);
    return isRecord(found)
      ? {
          window: window as number,
          pid: found.pid as number,
          app: appOf(String(found.app_name), exclude),
          panel: panels.has(window),
        }
      : null;
  };
  const readsMac = (told: { readonly [key: string]: unknown }): Json => {
    if (told.action === "arrived") return {};
    if (told.action === "menus") return menus;
    if (told.action === "app") {
      const name = String(told.app).replace(/^.*\/|\.app$/g, "");
      const app = appOf(name, told.exclude);
      return app === null
        ? "cannot say"
        : {
            path: `/Applications/${name}.app`,
            app,
            persons: now.persons,
            keys: now.keys,
          };
    }
    if (told.action === "owners") {
      const owners = (told.windows as readonly number[]).map((one) =>
        ownerOf(one, told.exclude),
      );
      return owners.some((one) => one !== null && one.app === null)
        ? "cannot say"
        : { owners: owners.filter((one) => one !== null) };
    }
    const owner = ownerOf(told.window as Json, told.exclude);
    const looked = told.field as { readonly [key: string]: Json };
    // It looks for the person right before it gives a field the keyboard, and at the field once more after that.
    const isAsked = told.gives === "asked" || told.gives === "raised";
    const mayGive =
      told.gives !== undefined &&
      (now.panel === "none" ||
        (now.panel === "unsure" && told.sure === true)) &&
      (now.secure === "off" || told.gives === "raised") &&
      (!now.persons ||
        (now.keys === "here" && told.gives !== "behind") ||
        (now.keys === "unknown" && isAsked)) &&
      fieldNow(looked, false) === "same";
    const keyboard = mayGive ? keyboardIs() : "none";
    if (mayGive && keyboard !== "front") given.push(told.field as Json);
    return owner === null || owner.app === null
      ? "cannot say"
      : {
          ...owner,
          ...(told.gives === undefined ? {} : { keyboard }),
          // Where the page's own password field had it, the other field takes the keyboard from that.
          secure:
            told.gives === "raised" && keyboard === "has" ? "off" : now.secure,
          persons: now.persons,
          keys: now.keys,
          panel: now.panel,
          ...(told.points === undefined
            ? {}
            : {
                pointer: {
                  front: now.front,
                  lands: now.lands,
                  home: now.home,
                },
              }),
          ...(told.asks === undefined ? {} : { isTold: now.isTold }),
          ...(told.was === undefined ? {} : { isThere: now.isThere }),
          ...(told.row === undefined ? {} : { row: now.row }),
          ...(told.cursor === true ? { cursor: now.cursor } : {}),
          ...(told.reads === true ? { holds: fieldReads() } : {}),
          ...(isRecord(told.field)
            ? {
                field: fieldNow(
                  told.field as { readonly [key: string]: Json },
                  told.begun === true,
                ),
              }
            : {}),
        };
  };
  let grants = allowed;
  const helperAnswers = (): void => {
    const isGranted =
      grants !== "cannot say" && grants.screen && grants.accessibility;
    const says =
      grants === "cannot say" ? "" : (grants.says ?? "macOS refused a grant.");
    processes.script(helper, {
      kind: "ends",
      output: {
        exit: { kind: "code", code: isGranted ? 0 : 1 },
        stdout: bytes(""),
        stderr: bytes(isGranted ? "" : says),
      },
    });
  };
  const allow = (now: Allowed): void => {
    grants = now;
    helperAnswers();
  };
  // The helper is one program: its next start is the bar whenever none is up.
  let isBarNext = false;
  const barIsNext = (): void => {
    if (!isBarNext) processes.scriptOnce(helper, [], { kind: "runs" });
    isBarNext = true;
  };
  allow(allowed);
  barIsNext();
  processes.script(`${folder}/cua-driver`, { kind: "runs" });
  const asked: Asked[] = [];
  const after: Asked[] = [];
  const misfits: string[] = [];
  const rows: Json[] = [];
  const keptOut: Json[] = [];
  const acts: Json[] = [];
  const questions: Json[] = [];
  let holding: (() => void)[] | null = null;
  let listing: (() => void)[] | null = null;
  let due: readonly { readonly later: number; readonly then: () => void }[] =
    [];
  const up = new Map<"bar" | "driver", PipedProgram>();
  let next: "shows" | "ends" | "shows and ends" | "hangs" = "shows";

  let isMute = false;
  let lingering: (() => void)[] | null = null;
  let slow: {
    readonly clock: Garden["clock"];
    readonly msEach: number;
    readonly touches: number;
  } | null = null;
  let touched = "";
  /** What each driver was sent while a call ran. It hears nothing meanwhile. */
  const unheard = new Map<PipedProgram, string[]>();
  const over = (name: "bar" | "driver", program: PipedProgram): void => {
    if (up.get(name) !== program) return;
    up.delete(name);
    // One that goes at once is gone while the grants are asked, which is a start of the helper too.
    if (name === "bar" && next !== "shows and ends") barIsNext();
    processes.end(program.group, { kind: "code", code: 0 });
  };

  const barHears = (program: PipedProgram, line: string): void => {
    const told = saidIn(line);
    if (told.action === "bar") {
      up.set("bar", program);
      isBarNext = false;
      if (next.startsWith("shows"))
        void program.says.write(bytes('{"kind":"ready"}\n'));
      if (next.endsWith("ends")) over("bar", program);
    } else if (typeof told.ask === "number") {
      due = due.flatMap((one) => {
        if (one.later > 1) return [{ ...one, later: one.later - 1 }];
        one.then();
        return [];
      });
      const said =
        (helps?.(told as { readonly [key: string]: Json }) as
          Json | undefined) ?? readsMac(told);
      questions.push(told as Json);
      const answer = (): void =>
        void program.says.write(
          bytes(
            `${JSON.stringify({ kind: "answer", ask: told.ask, ...(said === "cannot say" ? {} : { said }) })}\n`,
          ),
        );
      if (told.action === "owners" && listing?.length === 0)
        listing.push(answer);
      else if (holding === null) answer();
      else holding.push(answer);
    } else {
      keptOut.push((told.outOfCaptures ?? null) as Json);
      if (told.rows !== undefined) rows.push(told.rows as Json);
      else acts.push(told.act as Json);
    }
  };

  const driverHears = (program: PipedProgram, line: string): void => {
    const { id, method, params } = saidIn(line) as {
      readonly id?: number;
      readonly method: string;
      readonly params?: { readonly [key: string]: Json };
    };
    if (method === "initialize") up.set("driver", program);
    if (isMute || id === undefined) return;
    const reply = (result: Result): void => {
      void program.says.write(
        bytes(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`),
      );
      hearsAgain(program);
    };
    if (method !== "tools/call") return reply({ capabilities: { tools: {} } });
    const call = {
      id,
      tool: params!.name as string,
      input: params!.arguments as Asked["input"],
    };
    (String(call.input.session).endsWith("-after") ? after : asked).push(call);
    const wrong = misfit(call);
    if (wrong !== null) {
      misfits.push(wrong);
      return reply({ ...text(wrong, { status: "refused" }), isError: true });
    }
    unheard.set(program, []);
    const touches =
      slow === null || ["get_window_state", "list_windows"].includes(call.tool)
        ? ""
        : call.tool === "type_text"
          ? String(call.input.text)
          : "·".repeat(slow.touches);
    if (touches !== "")
      return reaches(program, touches, () => {
        const result = answers(call);
        if (result !== "never") reply(result);
      });
    const result = answers(call);
    if (result !== "never") reply(result);
  };

  const reaches = (
    program: PipedProgram,
    words: string,
    then: () => void,
  ): void => {
    const { clock, msEach } = slow!;
    clock.setTimeout(() => {
      if (!processes.live().includes(program.group)) return;
      touched += words.slice(0, 1);
      if (words.length > 1) reaches(program, words.slice(1), then);
      else then();
    }, msEach);
  };

  const hearsAgain = (program: PipedProgram): void => {
    const lines = unheard.get(program) ?? [];
    unheard.delete(program);
    for (const line of lines) driverSent(program, line);
  };

  const driverSent = (program: PipedProgram, line: string): void => {
    const waits = unheard.get(program);
    if (waits === undefined) driverHears(program, line);
    else waits.push(line);
  };

  const play = async (program: PipedProgram): Promise<void> => {
    let name: "bar" | "driver" | null = null;
    await eachLine(program.sent, (line) => {
      name ??= saidIn(line).action === "bar" ? "bar" : "driver";
      if (name === "bar") barHears(program, line);
      else driverSent(program, line);
    });
    if (name === null || unheard.has(program)) return;
    if (name === "bar" && lingering !== null) {
      up.delete(name);
      barIsNext();
      lingering.push(() =>
        processes.end(program.group, { kind: "code", code: 0 }),
      );
    } else over(name, program);
  };
  const playEach = async (): Promise<void> => {
    for (;;) void play(await processes.piped());
  };
  void playEach();

  return {
    asked,
    after,
    misfits,
    rows,
    keptOut,
    acts,
    questions,
    atQuestion: (later, then) => {
      due = [...due, { later, then }];
    },
    holdAnswers: () => {
      holding = [];
      return () => {
        for (const answer of holding?.splice(0) ?? []) answer();
        holding = null;
      };
    },
    holdsListing: () => {
      const held: (() => void)[] = [];
      listing = held;
      return () => {
        listing = null;
        for (const answer of held) answer();
      };
    },
    allow,
    app: (name, reads) => {
      apps.set(name, reads);
    },
    now: (is) => {
      now = { ...now, ...is };
    },
    fieldIs: (says) => {
      fieldNow = says;
    },
    given,
    keyboardIs: (says) => {
      keyboardIs = says;
    },
    fieldHolds: (reads) => {
      fieldReads = reads;
    },
    panelIs: (window) => {
      panels.add(window);
    },
    helpedBy: (helper) => {
      helps = helper;
    },
    menus: (now) => {
      menus = now === "cannot say" ? now : { titles: now };
    },
    actsSlowly: (clock, msEach, touches) => {
      slow = { clock, msEach, touches };
    },
    touched: () => touched,
    lingers: () => {
      lingering = [];
      return () => {
        for (const goes of lingering?.splice(0) ?? []) goes();
        lingering = null;
      };
    },
    mute: () => {
      isMute = true;
    },
    nextBar: (how) => {
      next = how;
      if (!up.has("bar")) barIsNext();
    },
    driverSays: async (...pieces) => {
      for (const piece of pieces)
        await up
          .get("driver")!
          .says.write(typeof piece === "string" ? bytes(piece) : piece);
      hearsAgain(up.get("driver")!);
    },
    ends: (name) => over(name, up.get(name)!),
    running: () =>
      [...up].flatMap(([name, { group }]) =>
        processes.live().includes(group) ? [name] : [],
      ),
    press: (tendy) =>
      up
        .get("bar")!
        .says.write(bytes(`${JSON.stringify({ kind: "stop", tendy })}\n`)),
  };
};

/** Lets time pass for as long as a call waits. */
export const inTime = async (g: Garden, calling: Promise<Answer>) => {
  let isOver = false;
  void calling.finally(() => (isOver = true));
  for (let steps = 0; !isOver && steps < 100; steps += 1) {
    for (let turn = 0; turn < 200; turn += 1) await Promise.resolve();
    if (!isOver) g.clock.advance(100);
  }
  return calling;
};

export const role = (id: string, carries: readonly string[]) =>
  defineRole({
    id,
    carries,
    tools: [],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

/** Stands in for Tend's own settings of the apps the person leaves out and allows, and of keeping Tend out of screen recordings, which Tend lists only where macOS keeps such windows out. */
export const personsSettings = (
  leavesOut: string,
  outOfCaptures: boolean | "not listed",
) =>
  defineToolkit({
    id: "overlay",
    name: "Overlay",
    jobs: [
      {
        id: "overlay.look",
        name: "Look",
        skill: { name: "look", description: "Look.", body: "Look." },
      },
    ],
    needs: "Needs nothing beside it.",
    base: false,
    settings: [
      {
        id: "overlay.excluded",
        job: "overlay.look",
        critical: null,
        shownOn: "page",
        label: "Apps no Tendy sees",
        default: leavesOut,
        control: { kind: "text", trims: true },
        refuses: () => null,
      },
      {
        id: ALLOWED_APPS,
        job: "overlay.look",
        critical: null,
        shownOn: "page",
        label: "Apps Tendies may see and use",
        default: [],
        control: {
          kind: "list",
          titledBy: "app",
          shows: [],
          starts: { app: "" },
          fields: [
            {
              path: ["app"],
              label: "App",
              control: { kind: "text", trims: true },
              when: null,
            },
          ],
        },
        refuses: () => null,
      },
      ...(outOfCaptures === "not listed"
        ? []
        : [
            {
              id: OUT_OF_CAPTURES,
              job: "overlay.look",
              critical: null,
              shownOn: "page" as const,
              label:
                "Keep Tend over your other apps out of screen recordings and screens you share",
              default: outOfCaptures,
              control: { kind: "toggle" as const },
              refuses: () => null,
            },
          ]),
    ],
    secrets: [],
    tools: {},
    listens: [],
    words: {},
    publishes: {},
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

/** Puts apps on the person's list for the garden a Tendy asks for, as if they had allowed each. */
export const allows = (
  g: Garden,
  tend: Tend,
  names: readonly string[],
): void => {
  if (tend.caller.kind !== "tendy") throw new Error("no Tendy calls here");
  const garden = gardenAskedFor(tend.roster(), tend.caller.who.tendy)!;
  const read = g.settingNow(ALLOWED_APPS);
  g.choose(ALLOWED_APPS, [
    ...(Array.isArray(read) ? read : []),
    ...names.map((name) => {
      const { bundle, team, developer } = appNamed(name);
      const one: AllowedApp = {
        app: name,
        developer,
        in: garden.name,
        garden: garden.id,
        ...gardenStanding(garden),
        bundle,
        team,
      };
      return one as unknown as Json;
    }),
  ]);
};
