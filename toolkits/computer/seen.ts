import { isRecord } from "tend";
import { plain } from "./words";

export type Spot = { readonly x: number; readonly y: number };

export type Aim = string | Spot;

export type Looked = Spot & { readonly role: string; readonly name: string };

type Frame = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

const WITHOUT_KEYBOARD = [
  "AXSlider",
  "AXPopUpButton",
  "AXCheckBox",
  "AXRadioButton",
];

const PAGE = /^\s*- (?:\[\d+\] )?AXWebArea\b/;
const depthOf = (row: string): number => row.search(/\S|$/);

export const isPageMissing = (facts: {
  readonly [key: string]: unknown;
}): boolean => {
  if (facts.degraded === true) return false;
  if (isPageLate(facts)) return true;
  const rows = String(facts.tree_markdown ?? "").split("\n");
  const at = rows.findIndex((row) => PAGE.test(row));
  return (
    isBrowser(facts) &&
    facts.truncated !== true &&
    (at === -1 || depthOf(rows[at + 1] ?? "") <= depthOf(rows[at]!))
  );
};

export const isBrowser = (facts: {
  readonly [key: string]: unknown;
}): boolean =>
  isRecord(facts.capture_coverage) &&
  facts.capture_coverage.browser_chrome !== undefined;

export const isCutByTime = (facts: {
  readonly [key: string]: unknown;
}): boolean =>
  facts.truncated === true && facts.truncation_reason === "timeout";

export const isPageLate = (facts: {
  readonly [key: string]: unknown;
}): boolean => facts.web_content_pending !== undefined;

export const PANEL_MARKS = "open-panel|save-panel";
const PANEL_ROW =
  /^\s*(?:[+~-]\s+)?(?:-\s+)?(?:\[\d+\]\s*)?AX(?:Sheet|Window)\b.*\[(?:.*\s)?id=(?:open|save)-panel[\s\]]/m;

export const hasPanel = (facts: { readonly [key: string]: unknown }): boolean =>
  [facts.tree_markdown, facts.tree_diff].some(
    (rows) => typeof rows === "string" && PANEL_ROW.test(rows),
  );

export const mayBeOld = (facts: { readonly [key: string]: unknown }): boolean =>
  facts.off_space_staleness !== undefined;

export type Seen = {
  readonly window: number;
  readonly size: { readonly width: number; readonly height: number };
  readonly reading: string | null;
  readonly isMissingRows: boolean;
  readonly elements: ReadonlyMap<string, Spot>;
  shows(aim: Aim): boolean;
  isOutOfSight(aim: Aim): boolean;
  isPassword(aim: Aim): boolean;
  isTextArea(aim: Aim): boolean;
  inMenuBar(aim: Aim): boolean;
  at(aim: Aim): Spot | null;
  fieldOf(aim: Aim): Looked | null;
  thingAt(aim: Aim): Looked | null;
  isWebDropdown(aim: Aim): boolean;
  needsKeyboard(aim: Aim): boolean;
  pointsAt(aim: Aim): readonly Spot[];
  inPicture(aim: Aim): Spot | null;
};

const numbersIn = <Key extends string>(
  value: unknown,
  keys: readonly Key[],
): { readonly [key in Key]: number } | null =>
  isRecord(value) && keys.every((key) => Number.isFinite(value[key]))
    ? (value as { readonly [key in Key]: number })
    : null;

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

const nameOf = (one: { readonly [key: string]: unknown }): string =>
  [one.title, one.description, one.placeholder].find(
    (name): name is string => typeof name === "string" && name.trim() !== "",
  ) ?? "";

const BARE = ["AXWindow", "AXWebArea", "AXScrollArea", "AXGroup"];

const holds = ({ x, y, w, h }: Frame, spot: Spot): boolean =>
  spot.x >= x && spot.x <= x + w && spot.y >= y && spot.y <= y + h;

const numberOf = (element: unknown): number =>
  Number(/:(\d+)$/.exec(String(element))?.[1] ?? -1);

export const seenIn = (
  window: number,
  facts: { readonly [key: string]: unknown },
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

export const windowsOver = (
  listed: readonly { readonly [key: string]: unknown }[],
  { window, pid }: Window,
  spot: Spot,
): readonly Window[] => {
  const frontOf = (one?: { readonly [key: string]: unknown }): number =>
    Number(one?.z_index);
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

const ROLE = /^((\s*)-\s+(?:\[(\d+)\]\s*)?AX\w+)/;

const ROW = /^([+~-])\s+(?:-\s+)?(?:\[(\d+)\]\s*)?(\S.*)$/;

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
