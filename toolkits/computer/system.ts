import { isRecord, type Json, type World } from "tend";
import type { AppHere } from "./allow";
import { refusedFor, type Told } from "./driver";
import {
  guardedIn,
  numbersIn,
  onlyOf,
  PANEL_MARKS,
  rolesIn,
  rowOfCursor,
  throughLenses,
  type Among,
  type Looked,
  type Spot,
} from "./seen";
import { plain, quoted } from "./words";

type Pairs = readonly (readonly [string, string])[];
type Fields = { readonly [key: string]: Json };
type Said = { readonly [key: string]: unknown };

/** Where an app came from, in the words the person's card and their list say it with. */
export type Origin = { readonly context: string; readonly from: string };

/** Why nothing may be written just now, as the Linux helper says it, for a Tendy from behind and for one that has taken over. */
const WAITS = {
  password: [
    "The person's cursor is in a password field, and nothing goes into any field until it is out of there, so nothing was done. Let the person finish typing, and click nothing until then. Then try again.",
    "A password field has the cursor, so nothing was done. If it is in the window you work in, click the field you want with computer.click first, then try again. Otherwise leave it to the person.",
  ],
  keyboard: [
    "Something else has the keyboard over an app, such as an open menu or a password prompt, so nothing was done. Wait until it is closed, then try again shortly, and click nothing until then.",
    "Something else has the keyboard over an app, such as an open menu or a password prompt, so nothing was done. Wait until it is closed, then try again shortly, and click nothing until then.",
  ],
  untold: [
    "The app the person uses does not say just now whether they type a password, so nothing was done. Try again shortly, and click nothing until then.",
    "The app in front does not say what has its cursor, and that may be a password field, so nothing was done. Click the field you want with computer.click first, then try again. If that changes nothing, tell the person what is left to do.",
  ],
} as const;
/** Null where the helper gives no reason, as the Mac's. */
export const waitsFor = (why: string | null, isOver: boolean): string | null =>
  why === "password" || why === "keyboard" || why === "untold"
    ? WAITS[why][isOver ? 1 : 0]
    : null;

/** Who does a call to the driver: the driver itself, the bar's own process or that before it, or nobody. */
export type First =
  | { readonly kind: "driver" }
  | { readonly kind: "asks"; readonly question: Fields }
  | { readonly kind: "refused"; readonly why: string };

/** What differs from one kind of desktop to another. The rest of the toolkit asks no more than this. */
export type System = {
  readonly driver: { readonly args: readonly string[]; readonly env: Pairs };
  /** An action's input as this system's driver takes it, after what the bar's own process said of it. */
  taken(input: Fields, said: Said | null): Fields;
  /** What the driver's rows call an Open or Save panel, for when the helper cannot tell. Null when they call it nothing. */
  readonly panelMarks: string | null;
  /** Whether the helper judges, right before a value is set, that several lines go only into a text area. Otherwise the rows tell. */
  readonly judgesLines: boolean;
  /** Whether a field of a web page has to have the keyboard of its page before the driver sets it. */
  readonly setsByKeyboard: boolean;
  /** Whether Home's overlay runs here, which watches the apps a person allowed for Home. */
  readonly homeWatches: boolean;
  /** Whether text and keys need the window in front, since only then it can be proven where they go. Otherwise they reach one app alone from behind. */
  readonly typesInFront: boolean;
  /** Whether a click from behind goes to a row alone. At a point the driver would look in every window of the app. */
  readonly clicksRows: boolean;
  /** Whether the helper checks and clicks with the pointer in front, without a driver call. */
  readonly pointerInFront: boolean;
  /** What the driver opens an app with, by the helper's answer about it. Null when there is nothing that could be opened. */
  opens(said: Said | null): Fields | null;
  origin(app: AppHere, name: string): Origin;
  /** Why an app can never be allowed. */
  unknown(app: AppHere, name: string): string;
  /**
   * What the bar's own process does instead of the driver, or looks at before it.
   * `points` are where in the window the action goes: one, or both ends of a drag. `row` is the one it is for, if it is for one.
   */
  first(
    tool: string,
    input: Fields,
    points: readonly Spot[],
    row: Looked | null,
    app: AppHere,
  ): First;
  /** Asked right before anything that can open a window which takes the person's keyboard. Null for what cannot, and where the driver sees to that by itself. */
  keeps(tool: string, input: Fields): Fields | null;
  /** What a Tendy hears of the person's keyboard once that was done. Null when nothing took it. */
  kept(said: Said | null): string | null;
  /** What came of that. Null when the driver goes on. */
  heard(said: Said | null): Told | null;
  /** What a Tendy gets of the driver's answer. Where the driver may copy the screen, none of its pictures is in it, and a look has the one that the bar's own process took of the window alone. */
  shown(
    call: {
      readonly tool: string;
      readonly input: Fields;
      readonly before?: Said | null;
    },
    /** Null when the call is about no one app. */
    app: AppHere | null,
    told: Told,
    ask: (question: Fields) => Promise<Said | null>,
  ): Promise<Told>;
};

const given = (world: World, names: readonly string[]): Pairs =>
  names.flatMap((name) => {
    const value = world.env.var(name);
    return typeof value === "string" ? [[name, value] as const] : [];
  });

/** What this daemon knows of a Linux desktop. One that started before the person signed in knows none, and the helper then asks further. */
export const desktopOf = (world: World): Pairs =>
  given(world, [
    "DISPLAY",
    "XAUTHORITY",
    "WAYLAND_DISPLAY",
    "XDG_SESSION_TYPE",
    "XDG_RUNTIME_DIR",
    "DBUS_SESSION_BUS_ADDRESS",
  ]);

const DRIVER_ARGS = ["mcp", "--direct", "--embedded"] as const;

const QUIET: Pairs = [
  ["CUA_DRIVER_EMBEDDED", "1"],
  ["CUA_DRIVER_RS_TELEMETRY_ENABLED", "false"],
  ["CUA_TELEMETRY_ENABLED", "false"],
  ["CUA_DRIVER_RS_UPDATE_CHECK", "false"],
];

const mac = (world: World): System => ({
  // The driver starts with the environment it is given and nothing else.
  driver: {
    args: DRIVER_ARGS,
    env: [
      ...given(world, ["HOME", "TMPDIR"]),
      ["PATH", "/usr/bin:/bin"],
      ...QUIET,
      ["CUA_DRIVER_DISABLE_SCREENCAPTURE", "1"],
      // Refuses a click in front that another window would catch.
      ["CUA_DRIVER_FAST_PATH", "guard"],
    ],
  },
  taken: (input) => input,
  panelMarks: PANEL_MARKS,
  judgesLines: false,
  typesInFront: false,
  clicksRows: false,
  setsByKeyboard: true,
  homeWatches: true,
  pointerInFront: false,
  opens: (said) =>
    typeof said?.path === "string" ? { name: said.path } : null,
  origin: ({ store }, name) => ({
    context: store
      ? `is from the App Store. Its developer there is ${name}.`
      : `is made by ${name}.`,
    from: store ? `App Store, ${name}` : name,
  }),
  unknown: ({ replaced }, name) =>
    replaced
      ? `${name} changed on disk while it was running, as an app does that updates itself, so Tend cannot tell whose the running program is. Nothing was seen or done. Ask the person to quit it and start it again, and try again when they have. If it says the same after it was started again, install the app again. Do not look for another way.`
      : `${name} has no developer's signature that this computer can check, so it cannot be told from a copy, and the person cannot allow it. Nothing was seen or done. Tell them so, and do not look for another way.`,
  first: () => ({ kind: "driver" }),
  keeps: () => null,
  kept: () => null,
  heard: () => null,
  shown: (_call, _app, told) => Promise.resolve(told),
});

// The Linux driver refuses a call that has a word it does not know. It is asked for no picture either, so it hears of no size for one.
const NOT_ON_LINUX = [
  "post_action_wait",
  "screenshot_format",
  "screenshot_quality",
  "max_image_dimension",
];

/** The two words each point of an action has. */
const POINTS = [
  ["x", "y"],
  ["from_x", "from_y"],
  ["to_x", "to_y"],
] as const;

/** What the person's pointer is to do, in the helper's words, or null for a call that uses none. */
const gestureOf = (tool: string, input: Fields): Fields | null => {
  if (tool === "click")
    return {
      does: "click",
      button: input.button ?? "left",
      count: input.count ?? 1,
    };
  if (tool === "scroll")
    return {
      does: "scroll",
      direction: input.direction!,
      notches: input.amount!,
    };
  return tool === "drag" ? { does: "drag" } : null;
};

/** What a call types or presses, in the helper's words, or null for one that does neither. */
const sendsOf = (tool: string, input: Fields): Fields | null => {
  if (tool === "type_text") return { text: input.text! };
  if (tool === "press_key") return { keys: [input.key!] };
  return tool === "hotkey" ? { keys: input.keys! } : null;
};

/** Whether a call reads a window for its picture as well as its rows. */
const isLook = (tool: string, input: Fields): boolean =>
  tool === "get_window_state" && input.include_screenshot !== false;

const PRIVACY_UNCERTAIN =
  "Tend could not confirm which fields this window hides. Look again.";
const NO_PICTURE =
  "This look has no picture, since the window changed meanwhile or could not be read apart from others. Judge by its rows, or look again.";
const PARTLY_PLAIN =
  "The grey parts of the picture are covered by another window or lie off the screen, and this desktop cannot show them. That is not how the app looks there. The rows tell of the whole window. To see it whole, take over with computer.takeOver: your next click brings the window to the front, and then look again.";
const HIDDEN =
  "Nothing of this window is on the screen, so this look has no picture: other windows cover it completely, or it is minimized or on another workspace.";
const SEE_IT =
  "To see it, ask the person to bring it into sight, or take over with computer.takeOver and click: that brings the window to the front, and nothing is pressed. Then look again.";
const MAY_BE_OLD =
  "What its app says of it meanwhile may be old, so these rows are only to read, and nothing is done by them.";
const MENU_OPEN =
  "A menu or a list of this app is open over the window and is not in the picture. What it holds is among the rows, if the app tells it.";

/** The driver waits that long after what it started has ended, since some apps hand the request to one that runs already. */
const NO_WINDOW_CAME =
  "The app was started, but no window of it came up within 8 seconds. It ended at once, or handed the request to one that runs already. List the windows with computer.windows, and if it is not there, tell the person that it does not start.";

/** What of the app lies over its window, in words, since the picture is of that window alone. */
const besideIn = (beside: unknown): readonly string[] => {
  const all: readonly Said[] = Array.isArray(beside)
    ? beside.filter(isRecord)
    : [];
  return [
    ...all.flatMap(({ kind, window, title }) =>
      kind === "dialog" && typeof window === "number"
        ? [
            `A dialog of this app, ${quoted(plain(String(title), 120))}, lies over the window and is not in the picture. It is window ${window}: look at that one.`,
          ]
        : [],
    ),
    ...(all.some(({ kind }) => kind === "menu") ? [MENU_OPEN] : []),
  ];
};

// The driver gives a row that is scrolled away a place all the same, where something else is.
const SCROLLED_AWAY = /\boff-screen: scroll it into view\b/;
/** The rows as the Mac's driver tells them: what an app calls one is its title, and one that is scrolled away has no place. */
const toldAlike = (elements: unknown): readonly Said[] =>
  (Array.isArray(elements) ? elements : [])
    .filter(isRecord)
    .map(({ description, frame, ...row }) => ({
      ...row,
      title: row.label ?? "",
      ...(SCROLLED_AWAY.test(String(description)) ? {} : { frame }),
    }));

/** Which row has the cursor, or in words where it is when that has none. Keys without a row go there. */
const cursorIn = (
  cursor: unknown,
  elements: unknown,
): { readonly row: number | null; readonly notes: readonly string[] } => {
  if (!isRecord(cursor)) return { row: null, notes: [] };
  const row = rowOfCursor(cursor, elements);
  const called = plain(String(cursor.called), 120);
  return {
    row,
    notes:
      row === null
        ? [`The cursor is in ${called}, which has no row here.`]
        : [],
  };
};

/** The size a window's picture is made in. */
const pictured = ({
  width,
  height,
  most,
}: {
  readonly width: number;
  readonly height: number;
  readonly most: number;
}) => {
  const share = Math.min(1, most / Math.max(width, height));
  return {
    w: Math.max(1, Math.round(width * share)),
    h: Math.max(1, Math.round(height * share)),
  };
};

const asks = (question: Fields): First => ({ kind: "asks", question });
/** Whether an app's own process tells of that window. Of one that does not, the driver would read another program that carries the same name. */
const tells = ({ window_id, pid }: Fields): Fields => ({
  action: "tells",
  window: window_id!,
  pid: pid!,
});
const refusal = (why: string): First => ({ kind: "refused", why });

const NO_ROW =
  "That row has no place in the window now, so nothing was sent. Look again, and name the row of a field.";
/** A key goes to whatever has the cursor, and from behind nothing proves what that is. */
const NO_KEYS =
  "From behind Tend sends no keys on Linux, since nothing proves which field would get them, so nothing was sent. For text use computer.type with the field's element, and to confirm it Return with that element. For a button click its row with computer.click, and for a shortcut choose the same from the app's menu with computer.menu. If only a key will do, take over with computer.takeOver, click where it is to go, and press it then.";

/** How the driver says that it gave the input and then could not give the person's keyboard back, which it takes for a refusal. */
const FOCUS_LOST = /^input may have been sent\b/;
const GIVEN_BACK =
  "A window it opened took the person's keyboard, and Tend gave it back to their window at once.";
const STILL_OVER =
  "The new window still lies over theirs, so tell them where it is.";
const NOT_GIVEN_BACK =
  "A window it opened took the person's keyboard and has it now, since Tend could not give it back. Tell the person if they were typing.";
const KEYBOARD_UNKNOWN =
  "A window it opened took the person's keyboard, and it is not known who has it now.";
/** What can open a window from behind. */
const OPENS = [
  ...["click", "press_key", "set_value", "type_text"],
  ...["invoke_menu", "launch_app"],
];

const UNSURE =
  "The Linux desktop did not answer, so it may or may not have been done. Look before you do it again.";

/** What came of a question to the helper, or null when the driver goes on. */
const heard = (said: Said | null): Told | null => {
  if (said?.goes === true) return null;
  if (isRecord(said?.untold)) {
    const { is_covered, ...facts } = said.untold;
    const degraded_reason = is_covered === true ? "covered" : "untold";
    return {
      kind: "told",
      facts: { ...facts, degraded: true, degraded_reason },
      pieces: [],
    };
  }
  const words = typeof said?.words === "string" ? said.words : UNSURE;
  return said?.sent === true
    ? {
        kind: "told",
        facts: {
          verified: said.verified === true,
          // Whether the app put it in by itself or it went by keys.
          ...(typeof said.route === "string" ? { route: said.route } : {}),
        },
        pieces: [{ type: "text", text: words }],
      }
    : {
        kind: "refused",
        why: words,
        // How many letters of a text came before that.
        facts:
          typeof said?.arrived === "number"
            ? { delivered_chars: said.arrived }
            : {},
      };
};

/** A reading as the helper still stands by it. Of several windows that the driver told together, only the one that was meant is left. */
const kept = (driven: Told, said: Said | null): Told => {
  const instead = heard(said);
  if (instead !== null) return instead;
  if (driven.kind === "refused" || !isRecord(said?.among)) return driven;
  const { tree_diff: _diff, since_status: _status, ...facts } = driven.facts;
  const own = onlyOf(facts, said.among as Among);
  return {
    ...driven,
    facts:
      own === null
        ? {
            ...facts,
            ...{ tree_markdown: "", elements: [] },
            ...{ degraded: true, degraded_reason: "ax_window_unresolved" },
          }
        : { ...facts, ...own, is_cut: true },
  };
};

/** The same with each row where it is drawn, when the app tells that in pixels of its own. */
const placed = (told: Told, said: Said | null): Told =>
  told.kind === "refused" || !isRecord(said?.lenses)
    ? told
    : { ...told, facts: throughLenses(told.facts, said.lenses) };

/** A reading of an app that the helper has to look through as well, since the driver knows no place in it and tells its passwords. */
const guarded = async (
  { input }: { readonly input: Fields },
  told: Told,
  ask: (question: Fields) => Promise<Said | null>,
): Promise<Told> => {
  if (told.kind === "refused") return told;
  const roles = rolesIn(told.facts.elements);
  const said =
    roles.length === 0
      ? null
      : await ask({
          ...{ action: "things", window: input.window_id!, pid: input.pid! },
          roles,
        });
  // Only the structured rows are checked. Do not fall back to the raw text.
  return {
    ...told,
    pieces: [],
    facts: guardedIn(
      told.facts,
      said?.things,
      typeof input.query === "string" ? input.query : null,
    ),
  };
};

/** `session` is what the helper found that the person's session gives its programs. */
const x11 = (world: World, session: Said): System => ({
  driver: {
    args: [...DRIVER_ARGS, "--no-overlay"],
    env: [
      ...given(world, ["HOME", "PATH", "LANG", "XDG_DATA_DIRS"]),
      ...given(world, ["XDG_CURRENT_DESKTOP"]),
      // The apps it opens get these from it, and so look and type as the ones the person opens.
      ...Object.entries(session).map(
        ([name, value]) => [name, String(value)] as const,
      ),
      ...QUIET,
      // On any desktop but KDE the driver may plug in a second keyboard, and Chromium then drops what the person types.
      ["XDG_SESSION_DESKTOP", "KDE"],
    ],
  },
  taken: (input, said) => {
    const places = Array.isArray(said?.places)
      ? said.places.map((one) => numbersIn(one, ["x", "y"]))
      : [];
    const aimed = POINTS.filter(([x]) => input[x] !== undefined).flatMap(
      ([x, y], at) => {
        const place = places[at] ?? null;
        return place === null
          ? []
          : ([
              [x, place.x],
              [y, place.y],
              ["coordinate_frame", "desktop"],
            ] as const);
      },
    );
    return Object.fromEntries([
      ...Object.entries(input).filter(([key]) => !NOT_ON_LINUX.includes(key)),
      // Only a look says how large its picture may be.
      ...(input.max_image_dimension === undefined
        ? []
        : [["include_screenshot", false] as const]),
      ...aimed,
    ]);
  },
  panelMarks: null,
  // The Linux driver calls a line and a text area alike.
  judgesLines: true,
  typesInFront: true,
  clicksRows: true,
  // The helper sets it, by what the page itself offers.
  setsByKeyboard: false,
  homeWatches: false,
  // GTK, Qt and Chromium take a click into a field from no other.
  pointerInFront: true,
  // The driver splits the first at its spaces and hands on the rest word by word. It knows the window of the app by the program it finds
  // there, past env and the names that are set.
  opens: (said) => {
    const command: readonly unknown[] = Array.isArray(said?.command)
      ? said.command
      : [];
    const words = command.filter((word) => typeof word === "string");
    if (words.length === 0) return null;
    // The app must not take the desktop for KDE as well.
    const own = `XDG_SESSION_DESKTOP=${String(session.XDG_SESSION_DESKTOP ?? "")}`;
    const after = words.findIndex((word) => !word.includes("=")) + 1;
    const starts = [own, ...words.slice(0, after)];
    return starts.some((word) => /\s/.test(word))
      ? { launch_path: "env", additional_arguments: [own, ...words] }
      : {
          launch_path: ["env", ...starts].join(" "),
          additional_arguments: words.slice(after),
        };
  },
  origin: ({ team }, name) => ({
    context: `is the program an administrator installed on this computer, in the ${team} package ${name}. Another program running as you could still have put its own code into it. On X11, if the app moves the cursor, a key already sent can land in another field, even a password field.`,
    from: `${team} package ${name}`,
  }),
  unknown: ({ why }, name) =>
    `The person cannot allow ${name}. ${why ?? ""} Nothing was seen or done. Tell them so, and do not look for another way.`,
  first: (tool, input, points, named, { bundle, team }): First => {
    const of = { window: input.window_id!, pid: input.pid! };
    const app = { bundle, team };
    const [at] = points;
    const row = at === undefined ? null : named;
    const isFront = input.delivery_mode === "foreground";
    const what = isFront ? sendsOf(tool, input) : null;
    // One that names a row goes to that row or nowhere.
    if (what !== null && input.element_token !== undefined && row === null)
      return refusal(NO_ROW);
    if (what !== null)
      return asks({ action: "keys", ...of, ...app, row, ...what });
    // The driver presses at a place on the screen, where another window can come up first. The helper looks and presses in one moment.
    const does = isFront ? gestureOf(tool, input) : null;
    if (does !== null)
      return asks({
        ...{ action: "pointer", ...of, ...app },
        points: points.map(({ x, y }) => ({ x, y })),
        // A click at a point stays there. Only an element click can move to another part of its row.
        ...(tool === "click" && input.x !== undefined && row !== null
          ? { was: row, row: null }
          : { row }),
        ...does,
      });
    // The driver aims at a point of its own picture, which it never takes here, or at one of the screen.
    const aimed = POINTS.filter(([x]) => input[x] !== undefined).length;
    if (aimed > 0)
      return asks({
        ...{ action: "places", ...of },
        // With one end of a drag outside the window neither is aimed at, and the driver refuses.
        points:
          points.length === aimed ? points.map(({ x, y }) => ({ x, y })) : [],
      });
    switch (tool) {
      case "type_text":
        return row === null
          ? refusal(NO_ROW)
          : asks({ action: "write", ...of, ...app, row, text: input.text! });
      case "press_key":
        if (input.key !== "return") return refusal(NO_KEYS);
        return row === null
          ? refusal(NO_KEYS)
          : asks({ action: "submit", ...of, ...app, row });
      case "hotkey":
        return refusal(NO_KEYS);
      case "set_value":
        return row === null
          ? refusal(NO_ROW)
          : asks({ action: "set", ...of, ...app, row, value: input.value! });
      case "click":
        return asks({ action: "act", ...of, does: "click" });
      case "scroll":
        return row === null
          ? refusal(NO_ROW)
          : asks({
              ...{ action: "scroll", ...of, ...app, row },
              ...{ direction: input.direction!, notches: input.amount! },
            });
      case "invoke_menu":
        return asks({ action: "act", ...of, does: "menu" });
      case "get_window_state":
        return asks(tells(input));
      default:
        return { kind: "driver" };
    }
  },
  heard,
  keeps: (tool, input) =>
    OPENS.includes(tool) && input.delivery_mode !== "foreground"
      ? { action: "keeps", pid: input.pid ?? null }
      : null,
  kept: (said) => {
    if (said === null) return KEYBOARD_UNKNOWN;
    if (said.taken !== true) return null;
    if (said.keys === "here") return NOT_GIVEN_BACK;
    if (said.keys !== "away") return KEYBOARD_UNKNOWN;
    return said.covered === true ? `${GIVEN_BACK} ${STILL_OVER}` : GIVEN_BACK;
  },
  shown: async ({ tool, input, before }, app, driven, ask) => {
    // A driver error can quote the same unchecked rows as a successful read.
    if (
      tool === "get_window_state" &&
      driven.kind === "refused" &&
      before?.goes === true &&
      before.guarded !== false
    )
      return refusedFor(PRIVACY_UNCERTAIN);
    if (
      driven.kind === "refused" &&
      driven.facts.code === "launch_handoff_timeout"
    )
      return { ...driven, why: NO_WINDOW_CAME };
    if (
      driven.kind === "refused" &&
      app !== null &&
      FOCUS_LOST.test(driven.why)
    ) {
      return {
        kind: "told",
        facts: { verified: false },
        pieces: [
          {
            type: "text",
            text: "It was done. Do not do it again: if it opened a window, computer.windows lists that.",
          },
        ],
      };
    }
    // The driver's rows may belong to another window or hold passwords.
    // A missing second check is a refusal, even if the first check passed.
    const checks = tool === "get_window_state" && driven.kind === "told";
    const still = checks ? await ask(tells(input)) : null;
    // Never interpret an incomplete or contradictory privacy check as
    // permission to return the driver's text without inspecting it.
    if (
      still?.goes === true &&
      (typeof still.guarded !== "boolean" || still.guarded !== before?.guarded)
    )
      return refusedFor(PRIVACY_UNCERTAIN);
    const read = checks ? placed(kept(driven, still), still) : driven;
    const told =
      still?.guarded === true ? await guarded({ input }, read, ask) : read;
    if (told.kind === "refused") return told;
    const { facts } = told;
    // A dialog or a menu of the app makes the driver copy the screen, with whatever lies on top.
    const pieces = told.pieces.filter((piece) => piece.type !== "image");
    if (app === null || !isLook(tool, input)) return { ...told, pieces };
    const of = numbersIn(facts.window_bounds, ["width", "height"]);
    const to =
      of === null
        ? null
        : pictured({ ...of, most: Number(input.max_image_dimension) });
    const said =
      of === null
        ? null
        : await ask({
            action: "picture",
            window: input.window_id!,
            pid: input.pid!,
            bundle: app.bundle,
            team: app.team,
            of: { w: of.width, h: of.height },
            to,
          });
    const {
      screenshot_width: _width,
      screenshot_height: _height,
      ...rest
    } = facts;
    const others = { ...rest, elements: toldAlike(facts.elements) };
    if (
      to === null ||
      typeof said?.kind !== "string" ||
      typeof said.data !== "string"
    )
      // Without a size nothing can be aimed at a point of a picture nobody saw.
      return {
        ...told,
        pieces,
        facts: {
          ...others,
          is_unseen: true,
          is_old: said?.old === true,
          notes:
            said?.hidden === true
              ? [
                  [
                    HIDDEN,
                    ...(said.old === true ? [MAY_BE_OLD] : []),
                    SEE_IT,
                  ].join(" "),
                  ...besideIn(said.beside),
                ]
              : [NO_PICTURE],
        },
      };
    const cursor = cursorIn(said.cursor, facts.elements);
    return {
      kind: "told",
      pieces: [
        ...pieces,
        { type: "image", mimeType: said.kind, data: said.data },
      ],
      facts: {
        ...others,
        screenshot_width: to.w,
        screenshot_height: to.h,
        notes: [
          ...(said.plain === true ? [PARTLY_PLAIN] : []),
          ...besideIn(said.beside),
          ...cursor.notes,
        ],
        cursor_row: cursor.row,
      },
    };
  },
});

/** A Linux helper tells of its desktop when it is ready. The Mac's tells of none. */
export const systemOf = (world: World, ready: Said | null): System =>
  ready?.desktop === "x11"
    ? x11(world, isRecord(ready.session) ? ready.session : {})
    : mac(world);
