import { isRecord } from "tend";
import { plain } from "./words";

/** A point on the person's screens, from the top left of the main one. */
export type Spot = { readonly x: number; readonly y: number };

/** What an action is meant for: an element of the latest look, or a point of its picture. */
export type Aim = string | Spot;

/** A field as a look showed it, with its middle from the corner of the window. */
export type Looked = Spot & { readonly role: string; readonly name: string };

type Frame = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

/** What a page sets without the keyboard. */
const WITHOUT_KEYBOARD = [
  "AXSlider",
  "AXPopUpButton",
  "AXCheckBox",
  "AXRadioButton",
];

const PAGE = /^\s*- (?:\[\d+\] )?AXWebArea\b/;
const depthOf = (row: string): number => row.search(/\S|$/);

/** Whether a browser's window was read without rows of its page. Chrome gives none for some windows, and the driver need not say so. */
export const isPageMissing = (facts: {
  readonly [key: string]: unknown;
}): boolean => {
  if (facts.degraded === true) return false;
  if (isPageLate(facts)) return true;
  const rows = String(facts.tree_markdown ?? "").split("\n");
  const at = rows.findIndex((row) => PAGE.test(row));
  // A list that was cut may have ended before the page.
  return (
    isBrowser(facts) &&
    facts.truncated !== true &&
    (at === -1 || depthOf(rows[at + 1] ?? "") <= depthOf(rows[at]!))
  );
};

/** Whether that is a browser's window, of which alone the driver says this. */
export const isBrowser = (facts: {
  readonly [key: string]: unknown;
}): boolean =>
  isRecord(facts.capture_coverage) &&
  facts.capture_coverage.browser_chrome !== undefined;

/** Whether the driver stopped reading because its time ran out. The next reading may stop at another row. */
export const isCutByTime = (facts: {
  readonly [key: string]: unknown;
}): boolean =>
  facts.truncated === true && facts.truncation_reason === "timeout";

/** Whether the driver says that the page has no rows yet. */
export const isPageLate = (facts: {
  readonly [key: string]: unknown;
}): boolean => facts.web_content_pending !== undefined;

/** What AppKit calls its Open and Save panels, in every language. The driver writes it at the end of a window's or a sheet's row. */
export const PANEL_MARKS = "open-panel|save-panel";
const PANEL_ROW =
  /^\s*(?:[+~-]\s+)?(?:-\s+)?(?:\[\d+\]\s*)?AX(?:Sheet|Window)\b.*\[(?:.*\s)?id=(?:open|save)-panel[\s\]]/m;

/** Whether a reading holds the rows of such a panel. */
export const hasPanel = (facts: { readonly [key: string]: unknown }): boolean =>
  [facts.tree_markdown, facts.tree_diff].some(
    (rows) => typeof rows === "string" && PANEL_ROW.test(rows),
  );

/** Whether the window is where its app may stop drawing it. */
export const mayBeOld = (facts: { readonly [key: string]: unknown }): boolean =>
  facts.off_space_staleness !== undefined;

/** Where things were in the window a Tendy last looked at. */
export type Seen = {
  readonly window: number;
  readonly size: { readonly width: number; readonly height: number };
  /** The driver's reading of the window that later ones are held against, or null when it was not of the whole window. */
  readonly reading: string | null;
  /** Whether the look was without the rows of its page, or without any. */
  readonly isMissingRows: boolean;
  readonly elements: ReadonlyMap<string, Spot>;
  /** Whether the look showed that element, or that point is inside its picture. */
  shows(aim: Aim): boolean;
  /** Whether that is an element the look lists without a place, as it does one that is scrolled away. */
  isOutOfSight(aim: Aim): boolean;
  /** Whether that element, or what is at that point of the picture, is a password field. */
  isPassword(aim: Aim): boolean;
  /** Whether that element is a text area, where the driver writes a value and confirms nothing. */
  isTextArea(aim: Aim): boolean;
  /** Whether that is an element in the app's menu bar, where the Apple menu is. */
  inMenuBar(aim: Aim): boolean;
  /** Where that was on the person's screens. */
  at(aim: Aim): Spot | null;
  /** That element as its app named it, to hold it against what is there later. */
  fieldOf(aim: Aim): Looked | null;
  /** The smallest thing the look showed at that point, or null for an element and for a bare place. */
  thingAt(aim: Aim): Looked | null;
  /** Whether that is a dropdown of a web page. */
  isWebDropdown(aim: Aim): boolean;
  /** Whether that is a field of a web page that needs the keyboard of its page to be set. */
  needsKeyboard(aim: Aim): boolean;
  /** Where in the window a pointer sent to that element or point goes, since the window may have moved. Empty for a row outside the window, such as one of a menu that hangs over its edge. */
  pointsAt(aim: Aim): readonly Spot[];
  /** Where in the picture that is, or null when the picture does not show it. */
  inPicture(aim: Aim): Spot | null;
};

const numbersIn = <Key extends string>(
  value: unknown,
  keys: readonly Key[],
): { readonly [key in Key]: number } | null =>
  isRecord(value) && keys.every((key) => Number.isFinite(value[key]))
    ? (value as { readonly [key in Key]: number })
    : null;

/** The numbers of the rows that are of a kind, and of what is inside them. A row is listed after what holds it. */
const rowsWithin = (
  elements: unknown,
  isIt: (one: { readonly [key: string]: unknown }) => boolean,
): ReadonlySet<number> => {
  const within = new Set<number>();
  if (Array.isArray(elements))
    for (const one of elements) {
      if (!isRecord(one)) continue;
      const number = numberOf(one.element_token);
      if (isIt(one) || within.has(Number(one.parent_index ?? -1)))
        within.add(number);
    }
  return within;
};

/** What an app calls something. The helper takes the same ones in the same order. */
const nameOf = (one: { readonly [key: string]: unknown }): string =>
  [one.title, one.description, one.placeholder].find(
    (name): name is string => typeof name === "string" && name.trim() !== "",
  ) ?? "";

/** What only holds other things, and is there wherever nothing else is. */
const BARE = ["AXWindow", "AXWebArea", "AXScrollArea", "AXGroup"];

const holds = ({ x, y, w, h }: Frame, spot: Spot): boolean =>
  spot.x >= x && spot.x <= x + w && spot.y >= y && spot.y <= y + h;

const numberOf = (element: unknown): number =>
  Number(/:(\d+)$/.exec(String(element))?.[1] ?? -1);

/** What a look tells about where things are on the person's screens. */
export const seenIn = (
  window: number,
  facts: { readonly [key: string]: unknown },
  /** Whether the look asked for some rows only. */
  isFound: boolean,
  isMissingRows: boolean,
): Seen | null => {
  const bounds = numbersIn(facts.window_bounds, ["x", "y", "width", "height"]);
  const pixels = numbersIn(facts, ["screenshot_width", "screenshot_height"]);
  if (bounds === null) return null;
  const bar = rowsWithin(facts.elements, (one) =>
    String(one.role).startsWith("AXMenuBar"),
  );
  const elements = new Map<string, Spot>();
  const secure = new Map<string, Frame>();
  const things: { readonly frame: Frame; readonly is: Looked }[] = [];
  const areas = new Set<Aim>();
  const fields = new Map<Aim, Looked>();
  const dropdowns = new Set<Aim>();
  const forKeyboard = new Set<Aim>();
  const outOfSight = new Set<Aim>();
  const lines = new Set<Aim>();
  if (Array.isArray(facts.elements))
    for (const one of facts.elements) {
      if (!isRecord(one) || typeof one.element_token !== "string") continue;
      const frame = numbersIn(one.frame, ["x", "y", "w", "h"]);
      if (frame === null) {
        outOfSight.add(one.element_token);
        continue;
      }
      const [x, y] = [frame.x + frame.w / 2, frame.y + frame.h / 2];
      elements.set(one.element_token, { x, y });
      // Chrome has a row that is scrolled out of the window as a line at its edge.
      if (frame.w <= 1 || frame.h <= 1) lines.add(one.element_token);
      const is = {
        role: String(one.role),
        name: nameOf(one).trim(),
        x: x - bounds.x,
        y: y - bounds.y,
      };
      fields.set(one.element_token, is);
      if (frame.w > 1 && frame.h > 1 && !BARE.includes(is.role))
        things.push({ frame, is });
      if (one.role === "AXPopUpButton" && one.in_web_content === true)
        dropdowns.add(one.element_token);
      if (
        one.in_web_content === true &&
        !WITHOUT_KEYBOARD.includes(String(one.role))
      )
        forKeyboard.add(one.element_token);
      if (one.is_password === true) secure.set(one.element_token, frame);
      if (one.role === "AXTextArea") areas.add(one.element_token);
    }
  const at = (aim: Aim): Spot | null => {
    if (typeof aim === "string") return elements.get(aim) ?? null;
    if (pixels === null) return null;
    return {
      x: bounds.x + (aim.x * bounds.width) / pixels.screenshot_width,
      y: bounds.y + (aim.y * bounds.height) / pixels.screenshot_height,
    };
  };
  const inside = (aim: Aim): Spot | null => {
    const spot = at(aim);
    if (spot === null) return null;
    const [x, y] = [spot.x - bounds.x, spot.y - bounds.y];
    return x >= 0 && y >= 0 && x < bounds.width && y < bounds.height
      ? { x, y }
      : null;
  };
  return {
    window,
    size: { width: bounds.width, height: bounds.height },
    reading:
      !isFound && typeof facts.snapshot_id === "string"
        ? facts.snapshot_id
        : null,
    isMissingRows,
    elements,
    at,
    fieldOf: (aim) => fields.get(aim) ?? null,
    thingAt: (aim) => {
      const spot = typeof aim === "string" ? null : at(aim);
      if (spot === null) return null;
      let smallest: Looked | null = null;
      let area = Infinity;
      for (const { frame, is } of things) {
        if (frame.w * frame.h < area && holds(frame, spot)) {
          smallest = is;
          area = frame.w * frame.h;
        }
      }
      return smallest;
    },
    isWebDropdown: (aim) => dropdowns.has(aim),
    needsKeyboard: (aim) => forKeyboard.has(aim),
    isTextArea: (aim) => areas.has(aim),
    isOutOfSight: (aim) => outOfSight.has(aim),
    inMenuBar: (aim) => typeof aim === "string" && bar.has(numberOf(aim)),
    pointsAt: (aim) => {
      const spot = inside(aim);
      return spot === null ? [] : [spot];
    },
    inPicture: (aim) => {
      const spot = lines.has(aim) ? null : inside(aim);
      return spot === null || pixels === null
        ? null
        : {
            x: (spot.x * pixels.screenshot_width) / bounds.width,
            y: (spot.y * pixels.screenshot_height) / bounds.height,
          };
    },
    shows: (aim) =>
      typeof aim === "string"
        ? elements.has(aim)
        : pixels !== null &&
          aim.x >= 0 &&
          aim.y >= 0 &&
          aim.x < pixels.screenshot_width &&
          aim.y < pixels.screenshot_height,
    isPassword: (aim) => {
      if (typeof aim === "string") return secure.has(aim);
      const spot = at(aim);
      return (
        spot !== null &&
        [...secure.values()].some((frame) => holds(frame, spot))
      );
    },
  };
};

export const windowsIn = (facts: {
  readonly [key: string]: unknown;
}): readonly Window[] =>
  Array.isArray(facts.windows)
    ? facts.windows.flatMap((one) =>
        isRecord(one) &&
        typeof one.window_id === "number" &&
        typeof one.pid === "number" &&
        typeof one.app_name === "string"
          ? [
              {
                window: one.window_id,
                pid: one.pid,
                app: plain(one.app_name, 60),
                title:
                  typeof one.title === "string" ? plain(one.title, 120) : "",
              },
            ]
          : [],
      )
    : [];

/** Of windows the driver lists, those the same app has over a window at that place, the front one first. */
export const windowsOver = (
  listed: readonly { readonly [key: string]: unknown }[],
  { window, pid }: Window,
  spot: Spot,
): readonly Window[] => {
  const frontOf = (one?: { readonly [key: string]: unknown }): number =>
    Number(one?.z_index);
  // Not a number when that window is not listed, and none is over it then.
  const under = frontOf(listed.find((one) => one.window_id === window));
  const over = listed
    .filter((one) => {
      const at = numbersIn(one.bounds, ["x", "y", "width", "height"]);
      return (
        one.pid === pid &&
        frontOf(one) > under &&
        at !== null &&
        holds({ x: at.x, y: at.y, w: at.width, h: at.height }, spot)
      );
    })
    .sort((one, other) => frontOf(other) - frontOf(one));
  return windowsIn({ windows: over });
};

export type Window = {
  readonly window: number;
  readonly pid: number;
  readonly app: string;
  readonly title: string;
};

/** The rows without those of what is out of view, and what stands in them, or null when that cannot be told of any. A row without a place can be in view. */
export const rowsInView = (
  rows: string,
  facts: { readonly [key: string]: unknown },
): string | null => {
  const window = numbersIn(facts.window_bounds, ["x", "y", "width", "height"]);
  if (window === null || !Array.isArray(facts.elements)) return null;
  const out = new Set<number>();
  for (const one of facts.elements) {
    const frame = isRecord(one)
      ? numbersIn(one.frame, ["x", "y", "w", "h"])
      : null;
    // Chrome gives what is scrolled out of view as a line at the edge.
    if (
      frame !== null &&
      (frame.w <= 1 ||
        frame.h <= 1 ||
        frame.x >= window.x + window.width ||
        frame.y >= window.y + window.height ||
        frame.x + frame.w <= window.x ||
        frame.y + frame.h <= window.y)
    )
      out.add(numberOf(one.element_token));
  }
  /** How far the row is indented that does not show and that the line belongs to. */
  let hidden: number | null = null;
  return rows
    .split("\n")
    .filter((row) => {
      const [, role, indent = "", number] = ROLE.exec(row) ?? [];
      if (role === undefined) return hidden === null;
      if (number === undefined)
        return hidden === null || indent.length <= hidden;
      hidden = out.has(Number(number)) ? indent.length : null;
      return hidden === null;
    })
    .join("\n");
};

/** Where a row begins, how far it is indented, its number and how far its role goes. */
const ROLE = /^((\s*)-\s+(?:\[(\d+)\]\s*)?AX\w+)/;

const ROW = /^([+~-])\s+(?:-\s+)?(?:\[(\d+)\]\s*)?(\S.*)$/;

/** Which rows a reading says are new, changed or gone: a changed one by its number, the others by their kind, since they are numbered anew. */
export const rowsTouched = ({
  tree_diff,
}: {
  readonly [key: string]: unknown;
}): ReadonlySet<string> =>
  new Set(
    String(tree_diff ?? "")
      .split("\n")
      .flatMap((line) => {
        const [, sign, number, row = ""] = ROW.exec(line) ?? [];
        if (sign === undefined) return [];
        return [
          `${sign}${sign === "~" && number !== undefined ? number : /^\S+/.exec(row)![0]}`,
        ];
      }),
  );

/** The rows a reading says are new, changed or gone. They carry no number: a Tendy acts only on what a look showed. */
export const changedRows = ({
  tree_diff,
}: {
  readonly [key: string]: unknown;
}): readonly string[] =>
  String(tree_diff ?? "")
    .split("\n")
    .flatMap((line) => {
      const [, sign, , row] = ROW.exec(line) ?? [];
      return sign === undefined ? [] : [`${sign} ${row}`];
    });
