import type { Json, World } from "tend";
import type { AppHere } from "./allow";
import type { Told } from "./driver";
import { PANEL_MARKS, type Spot } from "./seen";

type Pairs = readonly (readonly [string, string])[];
type Fields = { readonly [key: string]: Json };
type Said = { readonly [key: string]: unknown };

/** Where an app came from, in the words the person's card and their list say it with. */
export type Origin = { readonly context: string; readonly from: string };

/** What differs from one kind of desktop to another. The rest of the toolkit asks no more than this. */
export type System = {
  readonly driver: { readonly args: readonly string[]; readonly env: Pairs };
  /** An action's input as this system's driver takes it. */
  taken(input: Fields): Fields;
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
   * `at` is where in the window the action goes.
   */
  first(
    tool: string,
    input: Fields,
    at: Spot | null,
    app: AppHere,
  ): Fields | null;
  /** What came of that. Null when the driver goes on. */
  heard(said: Said | null): Told | null;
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
});

// The Linux driver refuses a call that has a word it does not know.
const NOT_ON_LINUX = [
  "post_action_wait",
  "screenshot_format",
  "screenshot_quality",
];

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
  taken: (input) =>
    Object.fromEntries(
      Object.entries(input).filter(([key]) => !NOT_ON_LINUX.includes(key)),
    ),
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
  first: (tool, input, at, { bundle, team }) => {
    const to: Fields = {
      window: input.window_id!,
      pid: input.pid!,
      ...(at === null ? {} : { at }),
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
});

/** A Linux helper names its desktop when it is ready. The Mac's names none. */
export const systemOf = (world: World, desktop: unknown): System =>
  desktop === "x11" ? x11(world) : mac(world);
