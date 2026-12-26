import type { Json } from "tend";
import {
  appNamed,
  text,
  type Answers,
} from "../../../toolkits/computer/fixtures";
import { pictureOf } from "./picture";

export type Box = readonly [
  left: number,
  top: number,
  width: number,
  height: number,
];

export type Part = {
  readonly id: string;
  readonly role:
    | "AXButton"
    | "AXCheckBox"
    | "AXMenuItem"
    | "AXPopUpButton"
    | "AXStaticText"
    | "AXTextArea"
    | "AXTextField"
    | "AXWebArea";
  readonly name: string;
  readonly value?: string;
  readonly at: Box;
  readonly options?: readonly string[];
  readonly hint?: string;
  readonly off?: boolean;
  readonly secure?: boolean;
  /** A field that has not the keyboard when it seems so, so letters typed into it are lost. */
  readonly misses?: boolean;
  /** A web control whose page answers late, so the driver warns that nothing changed. */
  readonly late?: boolean;
  /** In the picture only, as a drawing surface shows it. */
  readonly painted?: boolean;
  /** In the rows only, as a list has what is scrolled away. */
  readonly unseen?: boolean;
};

export type App = {
  readonly window: number;
  readonly pid: number;
  readonly app: string;
  readonly size: readonly [number, number];
  title(): string;
  /** The window is about to be looked at, for an app that changes with time. */
  looked?(): void;
  parts(): readonly Part[];
  /** A press reached the app. `front` says whether its window was in front. */
  press?(id: string, front: boolean): void;
  put?(id: string, value: string): void;
  key?(key: string, focused: string | null): void;
  /** Whether an Open panel of the app is up, drawn in its own window. */
  panel?(): boolean;
  drag?(from: readonly [number, number], to: readonly [number, number]): void;
  scroll?(direction: string, notches: number): void;
  /** The part that has the keyboard when the window opens. */
  readonly focus?: string;
  /** Menu items by their path, such as "File > Export > PDF…". */
  readonly menus?: { readonly [path: string]: () => void };
};

export type Desk = {
  readonly apps: readonly App[];
  /** Apps that are not open until something opens them. */
  readonly closed?: readonly string[];
  /** Tend's chat floats over the desktop here, from the top left of the screen. */
  readonly chat?: Box;
  state(): Json;
};

const SNAPSHOTS_KEPT = 8;
// What the driver reads of a window when it is given nothing to find.
const ROWS_READ = 250;
const BESIDE: readonly [number, number] = [120, 80];
const STALE = "element_token is stale; call get_window_state again to refresh";
const isField = ({ role }: Part): boolean =>
  ["AXTextArea", "AXTextField"].includes(role);
const CHROMIUM = ["Browser", "Google Chrome"];
// Around the page, so it has a row from the start.
const TOOLBAR = "address";
// A page is late at first. The driver says so, in words that no Tendy may hear.
const LATE =
  "This app has not exposed its page content to accessibility yet. Relaunch the app with --force-renderer-accessibility.";
const PAGE_BUILT_MS = 2_000;

const refusal = (words: string) => ({ ...text(words), isError: true });
/** The driver opens no menu from behind that would bring its window above the person's. */
const RAISES = {
  page: { code: "select_menu_would_raise_window" },
  app: {
    code: "background_unavailable",
    reason: "popup_menu_would_raise_window",
  },
} as const;
const raises = (whose: keyof typeof RAISES, words: string) => ({
  ...text(words, { ...RAISES[whose], effect: "refused" }),
  isError: true,
});
const holds = ([left, top, width, height]: Box, x: number, y: number) =>
  x >= left && x < left + width && y >= top && y < top + height;

type Popped = { readonly window: number; readonly id: string };
type Snapshot = {
  readonly id: string;
  readonly pid: number;
  /** What it numbered, from 0. */
  readonly parts: readonly Part[];
};
/** A row as the driver lists it. Only what can be acted on has a number. */
type Row = { readonly part: Part; readonly at: number | null };

const rowsOf = (parts: readonly Part[]): readonly Row[] => {
  let numbered = 0;
  return parts
    .filter((one) => one.painted !== true)
    .map((part) => ({
      part,
      at: ["AXStaticText", "AXWebArea"].includes(part.role) ? null : numbered++,
    }));
};

const unnumbered = (line: string): string => line.replace(/^\[\d+\] /, "");
const plain = (app: string): string => app.toLowerCase().replace(/\.app$/, "");

export type Played = {
  /** The driver. Its words are cua-driver 0.84.1's. */
  readonly answers: Answers;
  /** The bar beside the daemon, asked one thing. */
  helper(asked: { readonly [key: string]: Json }): object;
};

/** Plays the driver and the helper over windows that hold state. */
export const playDesk = (
  desk: Desk,
  hangs: (session: string) => boolean,
  now: () => number,
): Played => {
  const open = new Set(
    desk.apps
      .map((one) => one.app)
      .filter((name) => !desk.closed?.includes(name)),
  );
  let snapshots: readonly Snapshot[] = [];
  let taken = 0;
  const focus = new Map(
    desk.apps.flatMap(({ window, focus: id }) =>
      id === undefined ? [] : [[window, id] as const],
    ),
  );
  let allSelected = false;
  let unfolded: Popped | null = null;
  // The last is in front.
  let stacked = desk.apps.flatMap((one) =>
    open.has(one.app) ? [one.window] : [],
  );
  /** The person types in Tend, so into one of these apps only once it was brought to the front. */
  let typedIn: number | null = null;
  const raise = ({ window, pid }: App): void => {
    stacked = [...stacked.filter((one) => one !== window), window];
    typedIn = pid;
  };

  const listed = (apps: readonly App[]) =>
    text(`${apps.length} windows`, {
      windows: apps.map((one) => ({
        window_id: one.window,
        pid: one.pid,
        app_name: one.app,
        title: one.title(),
        bounds: {
          x: BESIDE[0],
          y: BESIDE[1],
          width: one.size[0],
          height: one.size[1],
        },
        is_on_screen: true,
        layer: 0,
        z_index: stacked.indexOf(one.window) + 1,
      })),
    });
  const shown = () => desk.apps.filter((one) => open.has(one.app));

  const partsOf = (app: App): readonly Part[] => {
    const parts = app.parts();
    const popUp = parts.find(
      (one) => unfolded?.window === app.window && one.id === unfolded.id,
    );
    if (popUp === undefined) return parts;
    const [left, top, width, height] = popUp.at;
    return [
      ...parts,
      ...(popUp.options ?? []).map((name, at): Part => ({
        id: `${popUp.id}/${name}`,
        role: "AXMenuItem",
        name,
        at: [left, top + height * (at + 1), width, height],
      })),
    ];
  };

  const isChromium = (app: App): boolean => CHROMIUM.includes(app.app);
  const pageAsked = new Map<number, number>();
  /** What has a row now: of a page none, until some time after the first reading. */
  const partsRead = (app: App): readonly Part[] => {
    const parts = partsOf(app);
    if (!isChromium(app)) return parts;
    const asked = pageAsked.get(app.pid) ?? now();
    pageAsked.set(app.pid, asked);
    const bar = parts.filter((one) => one.id === TOOLBAR);
    const page: Part = {
      id: "page",
      role: "AXWebArea",
      name: app.title(),
      at: [0, 0, ...app.size],
    };
    return now() - asked < PAGE_BUILT_MS
      ? bar
      : [...bar, page, ...parts.filter((one) => one.id !== TOOLBAR)];
  };

  const rowOf = ({ part, at }: Row): string => {
    const { role, name, value, hint, off, secure } = part;
    const held =
      secure === true && value !== undefined ? "•".repeat(value.length) : value;
    const more = [
      ...(hint === undefined || (value ?? "") !== ""
        ? []
        : [`placeholder="${hint}"`]),
      ...(off === true ? ["enabled=false"] : []),
      ...(["AXStaticText", "AXTextArea", "AXTextField", "AXWebArea"].includes(
        role,
      )
        ? []
        : ["actions=[press]"]),
    ];
    return `    - ${at === null ? "" : `[${at}] `}${role}${name === "" ? "" : ` "${name}"`}${held === undefined ? "" : ` = "${held}"`}${more.length === 0 ? "" : ` [${more.join(" ")}]`}`;
  };

  const elementsOf = (app: App, id: string, rows: readonly Row[]) =>
    rows.flatMap(({ part, at }) =>
      at === null
        ? []
        : [
            {
              element_token: `${id}:${at}`,
              role: part.role,
              title: part.name,
              ...(isChromium(app) && part.id !== TOOLBAR
                ? { in_web_content: true }
                : {}),
              ...(part.secure === true ? { subrole: "AXSecureTextField" } : {}),
              is_password: part.secure === true,
              frame: {
                x: part.at[0] + BESIDE[0],
                y: part.at[1] + BESIDE[1],
                w: part.at[2],
                h: part.at[3],
              },
            },
          ],
    );

  const look = (app: App, query: string | null) => {
    app.looked?.();
    taken += 1;
    const id = `s${taken.toString(16).padStart(8, "0")}`;
    const parts = partsOf(app);
    const rows = rowsOf(partsRead(app));
    const page = rows.findIndex(({ part }) => part.role === "AXWebArea");
    snapshots = [
      {
        id,
        pid: app.pid,
        parts: rows.flatMap(({ part, at }) => (at === null ? [] : [part])),
      },
      ...snapshots,
    ];
    const kept = snapshots.filter((one) => one.pid === app.pid);
    snapshots = snapshots.filter(
      (one) => one.pid !== app.pid || kept.indexOf(one) < SNAPSHOTS_KEPT,
    );
    lines.set(id, rows.map(lineOf));
    const wanted = query?.toLowerCase().split("|") ?? null;
    const read = rows.filter((row, nth) =>
      wanted === null
        ? nth < ROWS_READ
        : [row, ...(nth === page ? rows.slice(page + 1) : [])].some((one) =>
            wanted.some((words) => rowOf(one).toLowerCase().includes(words)),
          ),
    );
    const missing = wanted === null ? rows.length - read.length : 0;
    const [width, height] = app.size;
    return {
      content: [
        {
          type: "image",
          mimeType: "image/png",
          data: pictureOf(app.title(), app.size, parts).toString("base64"),
        },
      ],
      structuredContent: {
        snapshot_id: id,
        window_title: app.title(),
        screenshot_width: width,
        screenshot_height: height,
        window_bounds: { x: BESIDE[0], y: BESIDE[1], width, height },
        ...(isChromium(app)
          ? {
              ...(page === -1 ? { web_content_pending: LATE } : {}),
              capture_coverage: {
                browser_chrome: { status: "may_be_incomplete_in_window_scope" },
              },
            }
          : {}),
        ...(missing === 0
          ? {}
          : {
              truncated: true,
              truncation_hint: `Tree truncated at max_elements=${ROWS_READ} (${missing} more node(s) not shown). Pass a larger max_elements, or query/max_depth to reach the rest.`,
            }),
        elements: elementsOf(app, id, read),
        tree_markdown: [
          `- AXApplication "${app.app}"`,
          `  - AXWindow "${app.title()}"`,
          ...read.map((row) =>
            page !== -1 && rows.indexOf(row) > page
              ? `  ${rowOf(row)}`
              : rowOf(row),
          ),
          ...(app.panel?.() === true
            ? [
                '    - AXSheet "Open" [id=open-panel]',
                '      - [900] AXRow "private.txt"',
              ]
            : []),
          ...(app.menus === undefined
            ? []
            : [
                `  - AXMenuBar ${[
                  ...new Set(
                    Object.keys(app.menus).map((path) => path.split(" > ")[0]),
                  ),
                ]
                  .map((name) => `"${name}"`)
                  .join(
                    ", ",
                  )} (menus collapsed: closed menus are not read; run an item with invoke_menu path, which lists a level's items when a segment is not found)`,
              ]),
        ].join("\n"),
      },
    };
  };

  // What the rows said at each look and each reading after an action.
  const lines = new Map<string, readonly string[]>();
  const lineOf = (row: Row): string => rowOf(row).trim().slice(2);
  // A row that only got another number has not changed.
  const isIn = (all: readonly string[], line: string): boolean =>
    all.some((one) => unnumbered(one) === unnumbered(line));
  const readSince = (app: App, since: string) => {
    const before = lines.get(since);
    if (before === undefined) return refusal(`unknown snapshot ${since}`);
    taken += 1;
    const id = `s${taken.toString(16).padStart(8, "0")}`;
    const rows = rowsOf(partsRead(app));
    const read = rows.map(lineOf);
    lines.set(id, read);
    const added = read.filter((one) => !isIn(before, one));
    const gone = before.filter((one) => !isIn(read, one));
    const isMoved = before.length !== read.length;
    return text("read", {
      snapshot_id: id,
      since_status: added.length + gone.length === 0 ? "no_change" : "diff",
      tree_diff: [
        ...added.map((one) => `${isMoved ? "+" : "~"} ${one}`),
        ...(isMoved ? gone.map((one) => `- ${one}`) : []),
      ].join("\n"),
      elements: elementsOf(app, id, rows),
    });
  };

  type Aimed =
    | { readonly kind: "part"; readonly part: Part; readonly at: number | null }
    | { readonly kind: "nothing" }
    | { readonly kind: "wrong"; readonly why: string };
  const aimedAt = (
    app: App,
    input: { readonly [key: string]: Json },
  ): Aimed => {
    const { element_token: token, x, y } = input;
    if (typeof token === "string") {
      const [id, row] = token.split(":");
      const from = snapshots.find((one) => one.id === id);
      const was = from?.parts[Number(row)];
      if (was === undefined) return { kind: "wrong", why: STALE };
      const now = partsOf(app).find((one) => one.id === was.id);
      return now === undefined
        ? { kind: "wrong", why: STALE }
        : { kind: "part", part: now, at: Number(row) };
    }
    if (typeof x !== "number" || typeof y !== "number")
      return { kind: "nothing" };
    const under = partsOf(app)
      .filter((one) => one.unseen !== true && holds(one.at, x, y))
      .at(-1);
    return under === undefined
      ? { kind: "nothing" }
      : { kind: "part", part: under, at: null };
  };

  const chosen = (app: App, popUp: string, value: string): void => {
    unfolded = null;
    app.put?.(popUp, value);
  };

  /** Why the driver sends nothing to a control that the app has turned off. */
  const disabled = (
    app: App,
    { part, at }: Row,
    action: string,
    front: boolean,
  ) =>
    part.off === true && at !== null
      ? refusal(
          `refusing ${action}: the target reports AXEnabled=false, so the app would ignore it. Nothing was sent. Snapshot again and act once the element reports enabled${
            front || inFront() === app
              ? ""
              : '. If the app is in the background, which disables some controls, retry with delivery_mode:"foreground"'
          }`,
        )
      : null;

  /** Why the driver opens no menu from behind, where that would bring the window over the person's. */
  const wouldRaise = (app: App, { part, at }: Row) => {
    if (part.role !== "AXPopUpButton") return null;
    const target =
      at === null
        ? `the AXPopUpButton "${part.name}" at that point`
        : `[${at}] AXPopUpButton "${part.name}"`;
    if (isChromium(app))
      return raises(
        "page",
        `Not opened: ${target} is a web dropdown (<select>). In the background, opening its menu brings the browser window above the user's window, so nothing was sent. Its current value is "${part.value ?? ""}". Choose an option in one call with set_value(element_token, "<option text>"): it types the option's text into the closed control and the menu never opens. Open the menu with delivery_mode:"foreground" only if the user agreed to the browser coming forward.`,
      );
    return inFront()?.pid === app.pid
      ? null
      : raises(
          "app",
          `Not changed: clicking on ${target} opens its menu, and while this app is behind the user's window, macOS brings the window above theirs as the menu opens. Nothing was sent. Its current value is "${part.value ?? ""}". To choose an item, call set_value(element_token, "<item title>") instead: it selects by typing the title into the closed popup where the app takes that, never opens the menu, and says when the item can't be chosen. If the user agrees to this window coming forward, call bring_to_front for it first.`,
        );
  };

  const pressed = (app: App, part: Part): void => {
    if (part.off === true) return;
    if (part.role === "AXMenuItem") {
      const [popUp, value] = part.id.split("/");
      return chosen(app, popUp!, value!);
    }
    unfolded = null;
    if (isField(part)) {
      focus.set(app.window, part.id);
      allSelected = false;
    } else if (part.role === "AXPopUpButton")
      unfolded = { window: app.window, id: part.id };
    // What an app does with a press goes by whether it has the front, however the driver sent it.
    else app.press?.(part.id, inFront() === app);
  };

  const click = (
    app: App,
    input: { readonly [key: string]: Json },
    front: boolean,
  ) => {
    const aimed = aimedAt(app, input);
    if (aimed.kind === "wrong") return refusal(`click failed: ${aimed.why}`);
    const refused =
      aimed.kind === "nothing"
        ? null
        : (disabled(app, aimed, "AXPress", front) ??
          (front ? null : wouldRaise(app, aimed)));
    if (refused !== null) return refused;
    if (aimed.kind === "part")
      for (let press = 0; press < (input.count as number); press += 1)
        pressed(app, aimed.part);
    if (aimed.kind === "nothing" || aimed.at === null)
      return text(
        `✅ Posted click to pid ${app.pid} (${
          front
            ? "foreground: exact window activated, hardware pointer moved to the target, HID event tap; not driver-verified — confirm via screenshot"
            : 'background CGEvent routed to the pid; the hardware pointer was not moved, so apps that read the pointer position may not receive it at the target; not driver-verified — confirm via screenshot and retry with delivery_mode:"foreground" if nothing changed'
        }).`,
      );
    const { part, at } = aimed;
    const named = `[${at}] ${part.role} "${part.name}"`;
    if (isField(part))
      return text(
        `✅ Focused ${named}: a text control has no AXPress, so the click gave it keyboard focus instead.`,
      );
    if (part.role === "AXPopUpButton")
      return text(
        `✅ Performed AXPress on ${named}. Its menu is open in the accessibility tree.\n\nThis is a popup/select button; its menu is open. Choose an item by clicking its AXMenuItem from a fresh get_window_state, or select in one call with:\n  set_value(pid, element_token, value)\nAvailable options: [${(part.options ?? []).map((one) => `"${one}"`).join(", ")}]`,
      );
    return text(
      `✅ Performed AXPress on ${named}.${
        part.late === true && !front
          ? '\n⚠️ The page did not change after this background press. Some web controls act only for a focused page. Check the window before retrying; if it did not react, retry with delivery_mode:"foreground".'
          : ""
      }`,
    );
  };

  const focused = (app: App): Part | undefined =>
    partsOf(app).find((one) => one.id === focus.get(app.window));

  const type = (app: App, input: { readonly [key: string]: Json }) => {
    const aimed = aimedAt(app, input);
    if (aimed.kind === "wrong")
      return refusal(`type_text failed: ${aimed.why}`);
    const refused =
      aimed.kind === "nothing"
        ? null
        : disabled(app, aimed, "type_text", false);
    if (refused !== null) return refused;
    if (aimed.kind === "part" && isField(aimed.part)) {
      if (focus.get(app.window) !== aimed.part.id) allSelected = false;
      focus.set(app.window, aimed.part.id);
    }
    const words = input.text as string;
    const into = aimed.kind === "part" ? aimed.part : focused(app);
    if (into === undefined || !isField(into) || into.misses === true)
      return text(
        `📨 Sent (unverified) ${words.length} char(s) via CGEvent (30ms delay). — driver could not confirm the text landed; verify via screenshot, and re-call with delivery_mode:"foreground" if it didn't.`,
        {
          verified: false,
          effect: "unverifiable",
          route: "synthetic_events",
        },
      );
    app.put?.(into.id, allSelected ? words : `${into.value ?? ""}${words}`);
    allSelected = false;
    return text(
      `✅ Inserted ${words.length} char(s) via AX into ${into.role} "${into.name}".`,
      { verified: true, effect: "confirmed", route: "accessibility" },
    );
  };

  const set = (app: App, input: { readonly [key: string]: Json }) => {
    const aimed = aimedAt(app, input);
    if (aimed.kind !== "part")
      return refusal(
        `set_value failed: ${aimed.kind === "wrong" ? aimed.why : "no element"}`,
      );
    const refused = disabled(app, aimed, "set_value", false);
    if (refused !== null) return refused;
    const { part, at } = aimed;
    const value = String(input.value);
    if (part.role === "AXPopUpButton") {
      const option = part.options?.find(
        (one) => one.toLowerCase() === value.trim().toLowerCase(),
      );
      if (option === undefined)
        return refusal(
          `set_value failed: no option "${value}" in AXPopUpButton "${part.name}". Available options: [${(part.options ?? []).map((one) => `"${one}"`).join(", ")}]`,
        );
      chosen(app, part.id, option);
      return text(
        `✅ Selected '${option}' in AXPopUpButton [${at}] "${part.name}" by typing its title into the closed popup (type-select; the menu was not opened, so the window order did not change).`,
      );
    }
    if (!isField(part))
      return refusal(
        `set_value failed: [${at}] ${part.role} "${part.name}" has no settable value`,
      );
    app.put?.(part.id, value);
    return text(
      `✅ Set AXValue on [${at}] ${part.role}.${part.secure === true ? " Value is not readable through AX; could not confirm." : ""}`,
    );
  };

  const keyed = (
    app: App,
    keys: readonly string[],
    input: { readonly [key: string]: Json },
  ) => {
    const aimed = aimedAt(app, input);
    if (aimed.kind === "wrong")
      return refusal(`press_key failed: ${aimed.why}`);
    if (aimed.kind === "part" && isField(aimed.part))
      focus.set(app.window, aimed.part.id);
    const pressedKeys = keys.map((one) => one.toLowerCase());
    const key = pressedKeys.at(-1)!;
    const field = focused(app);
    if (key === "a" && pressedKeys.includes("cmd")) allSelected = true;
    else if (key === "tab") {
      const fields = partsOf(app).filter(isField);
      const next = fields.findIndex((one) => one.id === field?.id) + 1;
      const to = fields[next % Math.max(1, fields.length)];
      if (to !== undefined) focus.set(app.window, to.id);
      allSelected = true;
    } else if (key === "delete" && field !== undefined) {
      app.put?.(field.id, allSelected ? "" : (field.value ?? "").slice(0, -1));
      allSelected = false;
    } else if (key === "escape") unfolded = null;
    else app.key?.(pressedKeys.join("+"), field?.id ?? null);
    return text(`✅ Pressed ${keys.join("+")} on pid ${app.pid}.`);
  };

  const menu = (app: App, path: readonly string[]) => {
    const menus = app.menus ?? {};
    const bare = (words: string) => words.replace(/(…|\.\.\.)$/, "");
    const found = Object.keys(menus).find(
      (one) =>
        one.split(" > ").map(bare).join(" > ") === path.map(bare).join(" > "),
    );
    if (found !== undefined) {
      menus[found]!();
      return text(
        `Invoked ${path.map((one) => `"${one}"`).join(" > ")} through accessibility with the app in the background (not activated); verify the command's semantic effect from fresh state.`,
      );
    }
    const under = (depth: number) => [
      ...new Set(
        Object.keys(menus)
          .map((one) => one.split(" > "))
          .filter((one) =>
            path
              .slice(0, depth)
              .every((name, at) => bare(one[at] ?? "") === bare(name)),
          )
          .flatMap((one) => one.slice(depth, depth + 1)),
      ),
    ];
    const depth = path.findIndex(
      (name, at) => !under(at).map(bare).includes(bare(name)),
    );
    const missing = depth === -1 ? path.length : depth;
    const items = under(missing)
      .map((one) => `"${one}"`)
      .join(", ");
    return refusal(
      depth === -1
        ? `invoke_menu: "${path.join(" > ")}" opens a submenu. Items there: ${items}`
        : `invoke_menu: path segment ${depth} "${path[depth]}" was not found ${depth === 0 ? "in the menu bar" : `under "${path.slice(0, depth).join(" > ")}"`}. Items there: ${items}`,
    );
  };

  const act = (
    app: App,
    tool: string,
    input: { readonly [key: string]: Json },
  ) => {
    const front = input.delivery_mode === "foreground";
    switch (tool) {
      case "click":
        return click(app, input, front);
      case "type_text":
        return type(app, input);
      case "set_value":
        return set(app, input);
      case "press_key":
        return keyed(app, [input.key as string], input);
      case "hotkey":
        return keyed(app, input.keys as readonly string[], input);
      case "invoke_menu":
        return menu(app, input.path as readonly string[]);
      case "drag": {
        const { from_x, from_y, to_x, to_y } = input as {
          readonly [key: string]: number;
        };
        app.drag?.([from_x!, from_y!], [to_x!, to_y!]);
        return text(
          `✅ Posted drag to pid ${app.pid} window ${app.window} from window-pixel (${from_x}, ${from_y}) → (${to_x}, ${to_y}) in 500ms / 20 steps (delivery_mode:foreground; window fronted, hardware pointer moved, HID event tap; not driver-verified — confirm via screenshot).`,
        );
      }
      default:
        app.scroll?.(input.direction as string, input.amount as number);
        return text(
          `✅ Sent ${input.direction} scroll by line × ${input.amount} via pixel wheel.`,
        );
    }
  };

  const answers: Answers = ({ tool, input }) => {
    if (tool === "list_windows") {
      if (input.pid === undefined) return listed(shown());
      return listed(shown().filter((one) => one.pid === input.pid));
    }
    if (tool === "launch_app") {
      const named = desk.apps.filter(
        (one) => `/Applications/${one.app}.app` === input.name,
      );
      if (named.length === 0)
        return refusal(
          `launch_app: no application named "${input.name}" was found`,
        );
      // It opens behind what the person has in front.
      if (!open.has(named[0]!.app))
        stacked = [...named.map((one) => one.window), ...stacked];
      open.add(named[0]!.app);
      return listed(named);
    }
    const app = shown().find((one) => one.window === input.window_id);
    if (app === undefined)
      return refusal(
        `window_id ${input.window_id} is not a live window (closed, or the id is stale).`,
      );
    if (tool === "bring_to_front") {
      raise(app);
      return text(`Activated pid ${app.pid}.`);
    }
    if (typeof input.since === "string") return readSince(app, input.since);
    if (tool === "get_window_state")
      return look(app, typeof input.query === "string" ? input.query : null);
    if (input.delivery_mode === "foreground") raise(app);
    return hangs(input.session as string) ? "never" : act(app, tool, input);
  };

  const inFront = () => desk.apps.find((one) => one.window === stacked.at(-1));
  const helper: Played["helper"] = (asked) => {
    const left = ((asked.exclude ?? []) as readonly string[]).map(plain);
    const identity = (app: string) => ({
      ...appNamed(app),
      left: left.includes(plain(app)),
    });
    if (asked.action === "app") {
      const wanted = plain(String(asked.app).replace(/^.*\//, ""));
      const found = desk.apps.find((one) => plain(one.app) === wanted);
      return found === undefined
        ? {}
        : {
            path: `/Applications/${found.app}.app`,
            app: identity(found.app),
            persons: typedIn === found.pid,
          };
    }
    if (asked.action === "owners")
      return {
        owners: shown()
          .filter((one) =>
            (asked.windows as readonly number[]).includes(one.window),
          )
          .map(({ window, pid, app }) => ({
            window,
            pid,
            app: identity(app),
            panel: false,
          })),
      };
    if (asked.action === "menus") {
      const app = shown().find((one) => one.pid === asked.pid);
      return {
        titles: [
          "Apple",
          app?.app ?? "",
          ...new Set(
            Object.keys(app?.menus ?? {}).map((path) => path.split(" > ")[0]!),
          ),
        ],
      };
    }
    if (asked.action !== "window")
      throw new Error("not played: " + asked.action);
    const app = shown().find((one) => one.window === asked.window);
    if (app === undefined) return {};
    if (asked.raise === true) raise(app);
    const field = asked.field as
      { readonly role: string; readonly name: string } | undefined;
    const there = partsOf(app).find(
      (one) =>
        one.role === field?.role &&
        one.name === field.name &&
        one.secure !== true,
    );
    const stands = there === undefined ? "changed" : "same";
    const row = asked.row as typeof field;
    const was = asked.was as typeof field;
    const points = asked.points as
      readonly { readonly x: number; readonly y: number }[] | undefined;
    const point = points?.[0];
    const hit = point === undefined ? null : aimedAt(app, point);
    const matches = (target: NonNullable<typeof field>) =>
      hit?.kind === "part" &&
      hit.part.role === target.role &&
      hit.part.name === target.name;
    const current = focused(app);
    const cursor = () => {
      if (current === undefined) return { is: "plain" };
      if (current.secure !== true && current.id === there?.id)
        return { is: "there" };
      return {
        is: "moved",
        role: current.role,
        name: current.name,
        isPassword: current.secure === true,
      };
    };
    return {
      pid: app.pid,
      app: identity(app.app),
      secure: "off",
      persons: typedIn === app.pid,
      panel: desk.apps.some((one) => one.pid === app.pid && one.panel?.())
        ? "up"
        : "none",
      ...(field === undefined
        ? {}
        : {
            field: stands,
            ...(asked.gives === undefined
              ? {}
              : { keyboard: stands === "same" ? "has" : "none" }),
            ...(asked.reads === true ? { holds: there?.value ?? "" } : {}),
          }),
      ...(asked.cursor === true ? { cursor: cursor() } : {}),
      ...(asked.asks === true ? { isTold: hit?.kind === "part" } : {}),
      ...(was === undefined ? {} : { isThere: matches(was) }),
      ...(row === undefined ? {} : { row: matches(row) }),
      ...(points === undefined
        ? {}
        : {
            pointer: {
              front: inFront()?.pid === app.pid,
              lands: points.every(
                ({ x, y }) =>
                  desk.chat === undefined || !holds(desk.chat, x, y),
              ),
            },
          }),
    };
  };

  return { answers, helper };
};
