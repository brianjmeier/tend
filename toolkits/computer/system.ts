import { isRecord, type Json, type World } from "tend";
import type { AppHere } from "./allow";
import type { Told } from "./driver";
import { numbersIn, PANEL_MARKS, type Spot } from "./seen";
import { plain, quoted } from "./words";

type Pairs = readonly (readonly [string, string])[];
type Fields = { readonly [key: string]: Json };
type Said = { readonly [key: string]: unknown };

/** Where an app came from, in the words the person's card and their list say it with. */
export type Origin = { readonly context: string; readonly from: string };

/** What differs from one kind of desktop to another. The rest of the toolkit asks no more than this. */
export type System = {
  readonly driver: { readonly args: readonly string[]; readonly env: Pairs };
  /** An action's input as this system's driver takes it, after what the bar's own process said of it. */
  taken(input: Fields, said: Said | null): Fields;
  /** What the driver's rows call an Open or Save panel, for when the helper cannot tell. Null when they call it nothing. */
  readonly panelMarks: string | null;
  /** Whether the helper judges, right before a value is set, that several lines go only into a text area. Otherwise the rows tell. */
  readonly judgesLines: boolean;
  /** What an app is opened with, as the helper named it. */
  opens(path: string): Fields;
  origin(app: AppHere, name: string): Origin;
  /** Why an app can never be allowed. */
  unknown(app: AppHere, name: string): string;
  /**
   * What the bar's own process does instead of the driver, or looks at before it. Null leaves the action to the driver.
   * `points` are where in the window the action goes: one, or both ends of a drag.
   */
  first(
    tool: string,
    input: Fields,
    points: readonly Spot[],
    app: AppHere,
  ): Fields | null;
  /** What came of that. Null when the driver goes on. */
  heard(said: Said | null): Told | null;
  /** What a Tendy gets of the driver's answer. Where the driver may copy the screen, none of its pictures is in it, and a look has the one that the bar's own process took of the window alone. */
  shown(
    call: { readonly tool: string; readonly input: Fields },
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

/** What a program needs to find a Linux desktop. A Mac has none of these. */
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
  opens: (path) => ({ name: path }),
  origin: ({ store }, name) => ({
    context: store
      ? `is from the App Store. Its developer there is ${name}.`
      : `is made by ${name}.`,
    from: store ? `App Store, ${name}` : name,
  }),
  unknown: (_, name) =>
    `${name} has no developer's signature that this computer can check, so it cannot be told from a copy, and the person cannot allow it. Nothing was seen or done. Tell them so, and do not look for another way.`,
  first: () => null,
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

/** Whether a call reads a window for its picture as well as its rows. */
const isLook = (tool: string, input: Fields): boolean =>
  tool === "get_window_state" && input.include_screenshot !== false;

const NO_PICTURE =
  "This look has no picture, since the window changed meanwhile or could not be read apart from others. Judge by its rows, or look again.";
const PARTLY_PLAIN =
  "The grey parts of the picture are covered by another window or lie off the screen, and this desktop cannot show them. That is not how the app looks there. The rows tell of the whole window. To see it whole, take over with computer.takeOver: your next click brings the window to the front, and then look again.";
const MENU_OPEN =
  "A menu or a list of this app is open over the window and is not in the picture. What it holds is among the rows, if the app tells it.";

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

const UNSURE =
  "The Linux desktop did not answer, so it may or may not have been done. Look before you do it again.";

const x11 = (world: World): System => ({
  driver: {
    args: [...DRIVER_ARGS, "--no-overlay"],
    env: [
      ...given(world, ["HOME", "PATH", "LANG", "XDG_DATA_DIRS"]),
      ...given(world, ["XDG_CURRENT_DESKTOP"]),
      ...desktopOf(world),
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
  // The app must not take the desktop for KDE as well.
  opens: (command) => ({
    launch_path: `env -u XDG_SESSION_DESKTOP ${command}`,
  }),
  origin: ({ team }, name) => ({
    context: `is the program an administrator installed on this computer, in the ${team} package ${name}. Another program running as you could still have put its own code into it.`,
    from: `${team} package ${name}`,
  }),
  unknown: ({ why }, name) =>
    `The person cannot allow ${name}. ${why ?? ""} Nothing was seen or done. Tell them so, and do not look for another way.`,
  first: (tool, input, points, { bundle, team }): Fields | null => {
    const [at] = points;
    const to: Fields = {
      window: input.window_id!,
      pid: input.pid!,
      ...(at === undefined ? {} : { at }),
    };
    // The driver presses at a place on the screen, where another window can come up first. The helper looks and presses in one moment.
    if (input.delivery_mode === "foreground") {
      const does = gestureOf(tool, input);
      return does === null
        ? null
        : {
            action: "pointer",
            window: input.window_id!,
            pid: input.pid!,
            bundle,
            team,
            points: points.map(({ x, y }) => ({ x, y })),
            ...does,
          };
    }
    // The driver aims at a point of its own picture, which it never takes here, or at one of the screen.
    const aimed = POINTS.filter(([x]) => input[x] !== undefined).length;
    if (aimed > 0)
      return {
        action: "places",
        window: input.window_id!,
        // With one end of a drag outside the window neither is aimed at, and the driver refuses.
        points:
          points.length === aimed ? points.map(({ x, y }) => ({ x, y })) : [],
      };
    if (tool === "set_value")
      return {
        action: "field",
        ...to,
        lines: /[\r\n\u2028\u2029]/.test(String(input.value)),
      };
    const what: Fields | null =
      tool === "type_text"
        ? { text: input.text! }
        : tool === "press_key"
          ? { keys: [input.key!] }
          : tool === "hotkey"
            ? { keys: input.keys! }
            : null;
    return what === null
      ? null
      : { action: "keys", ...to, bundle, team, ...what };
  },
  heard: (said) => {
    if (said?.goes === true) return null;
    const words = typeof said?.words === "string" ? said.words : UNSURE;
    return said?.sent === true
      ? {
          kind: "told",
          facts: { verified: said.verified === true },
          pieces: [{ type: "text", text: words }],
        }
      : { kind: "refused", why: words, facts: {} };
  },
  shown: async ({ tool, input }, app, told, ask) => {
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
      ...others
    } = facts;
    if (
      to === null ||
      typeof said?.kind !== "string" ||
      typeof said.data !== "string"
    )
      // Without a size nothing can be aimed at a point of a picture nobody saw.
      return { ...told, pieces, facts: { ...others, notes: [NO_PICTURE] } };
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
        ],
      },
    };
  },
});

/** A Linux helper names its desktop when it is ready. The Mac's names none. */
export const systemOf = (world: World, desktop: unknown): System =>
  desktop === "x11" ? x11(world) : mac(world);
