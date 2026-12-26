import { isRecord, type Json } from "tend";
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
  // The driver says this of a browser's window alone. A list that was cut may have ended before the page.
  return (
    isRecord(facts.capture_coverage) &&
    facts.capture_coverage.browser_chrome !== undefined &&
    facts.truncated !== true &&
    (at === -1 || depthOf(rows[at + 1] ?? "") <= depthOf(rows[at]!))
  );
};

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
  /** The driver's reading of the window that later ones are held against, or null when it was not of the whole window. */
  readonly reading: string | null;
  /** Whether the look was without the rows of its page, or without any. */
  readonly isMissingRows: boolean;
  /** The numbers of its password rows, and of those later readings showed. */
  readonly secrets: ReadonlySet<number>;
  readonly elements: ReadonlyMap<string, Spot>;
  /** Whether the look showed that element, or that point is inside its picture. */
  shows(aim: Aim): boolean;
  /** Whether that is an element the look lists without a place, as it does one that is scrolled away. */
  isOutOfSight(aim: Aim): boolean;
  /** The element at a point of the picture, or null where the look showed none. */
  rowAt(spot: Spot): string | null;
  /** Whether the look showed no picture where this desktop takes one apart, so that nobody saw what a pointer would press. */
  readonly isUnseen: boolean;
  /** Whether its rows can be of a time before, so that nothing is done by them. */
  readonly isOld: boolean;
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
  /** Where that was from the window's own top left, also beyond its edges, as a menu's rows can be. */
  fromCorner(aim: Aim): Spot | null;
  /** Where in the window a pointer sent to that element or point goes, since the window may have moved. Empty for a row outside the window, such as one of a menu that hangs over its edge. */
  pointsAt(aim: Aim): readonly Spot[];
  /** Where in the picture that is, or null when the picture does not show it. */
  inPicture(aim: Aim): Spot | null;
};

/** What holds other rows. A click beside them is for none of them. */
const HOLDS =
  /^(?:document web|frame|icon view|layered pane|list|list box|panel|scroll pane|table|tree|tree table|viewport|window)$/;
/** What lies inside a row that takes the click. */
const LIES_IN = /^(?:filler|icon|image|label|separator|static|static text)$/;

export const numbersIn = <Key extends string>(
  value: unknown,
  keys: readonly Key[],
): { readonly [key in Key]: number } | null =>
  isRecord(value) && keys.every((key) => Number.isFinite(value[key]))
    ? (value as { readonly [key in Key]: number })
    : null;

const isSecure = (one: { readonly [key: string]: unknown }): boolean =>
  one.is_password === true ||
  [one.role, one.subrole].includes("AXSecureTextField");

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

/** The rows the driver marks as password fields, and what is inside them. */
export const secretsIn = (elements: unknown): ReadonlySet<number> =>
  rowsWithin(elements, isSecure);

/** What a look tells about where things are on the person's screens. */
export const seenIn = (
  window: number,
  facts: { readonly [key: string]: unknown },
  /** Whether the look asked for some rows only. */
  isFound: boolean,
  isMissingRows: boolean,
): Seen | null => {
  const bounds = numbersIn(facts.window_bounds, ["x", "y", "width", "height"]);
  const picture = numbersIn(facts, ["screenshot_width", "screenshot_height"]);
  if (bounds === null) return null;
  const bar = rowsWithin(facts.elements, (one) =>
    String(one.role).startsWith("AXMenuBar"),
  );
  const elements = new Map<string, Spot>();
  const frames = new Map<string, Frame>();
  const secrets = secretsIn(facts.elements);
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
      frames.set(one.element_token, frame);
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
      if (secrets.has(numberOf(one.element_token)))
        secure.set(one.element_token, frame);
      if (one.role === "AXTextArea") areas.add(one.element_token);
    }
  const at = (aim: Aim): Spot | null => {
    if (typeof aim === "string") return elements.get(aim) ?? null;
    if (picture === null) return null;
    return {
      x: bounds.x + (aim.x * bounds.width) / picture.screenshot_width,
      y: bounds.y + (aim.y * bounds.height) / picture.screenshot_height,
    };
  };
  const fromCorner = (aim: Aim): Spot | null => {
    const spot = at(aim);
    return spot === null
      ? null
      : { x: spot.x - bounds.x, y: spot.y - bounds.y };
  };
  const inside = (aim: Aim): Spot | null => {
    const spot = fromCorner(aim);
    return spot !== null &&
      spot.x >= 0 &&
      spot.y >= 0 &&
      spot.x < bounds.width &&
      spot.y < bounds.height
      ? spot
      : null;
  };
  return {
    window,
    reading:
      // One of several windows told together has changes of the others in its next reading.
      !isFound && !facts.is_cut && typeof facts.snapshot_id === "string"
        ? facts.snapshot_id
        : null,
    isMissingRows,
    secrets,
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
    rowAt: (aim) => {
      const spot = at(aim);
      if (spot === null) return null;
      const there = [...frames]
        .map(([element, { x, y, w, h }]) => ({
          element,
          role: fields.get(element)!.role,
          size: w * h,
          isThere:
            spot.x >= x && spot.x < x + w && spot.y >= y && spot.y < y + h,
        }))
        .filter(({ role, isThere }) => isThere && !HOLDS.test(role))
        .sort(
          (a, b) =>
            Number(LIES_IN.test(a.role)) - Number(LIES_IN.test(b.role)) ||
            a.size - b.size,
        );
      return there[0]?.element ?? null;
    },
    isUnseen: facts.is_unseen === true,
    isOld: facts.is_old === true,
    isTextArea: (aim) => areas.has(aim),
    isOutOfSight: (aim) => outOfSight.has(aim),
    inMenuBar: (aim) => typeof aim === "string" && bar.has(numberOf(aim)),
    fromCorner,
    pointsAt: (aim) => {
      const spot = inside(aim);
      return spot === null ? [] : [spot];
    },
    inPicture: (aim) => {
      const spot = lines.has(aim) ? null : inside(aim);
      return spot === null || picture === null
        ? null
        : {
            x: (spot.x * picture.screenshot_width) / bounds.width,
            y: (spot.y * picture.screenshot_height) / bounds.height,
          };
    },
    shows: (aim) =>
      typeof aim === "string"
        ? elements.has(aim)
        : picture !== null &&
          aim.x >= 0 &&
          aim.y >= 0 &&
          aim.x < picture.screenshot_width &&
          aim.y < picture.screenshot_height,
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

export type Window = {
  readonly window: number;
  readonly pid: number;
  readonly app: string;
  readonly title: string;
};

// A Linux app can call a thing by several words, such as text box.
const NUMBERED =
  /^(\s*-\s+(?:\[(\d+)\]\s*)?[^\s"]+(?:(?: [a-z]+)*\s+"[^"]*")?)/;
const BEGINS_ROW = /^\s*- /;

const numbersOf = (rows: string): ReadonlySet<number> =>
  new Set(rows.split("\n").map((row) => Number(NUMBERED.exec(row)?.[2] ?? -1)));

const isSecret = (
  secrets: ReadonlySet<number>,
  number: string | undefined,
  row: string,
): boolean => secrets.has(Number(number ?? -1)) || row.includes("AXSecure");

/** The rows, with what a password field holds left out. */
export const withoutSecrets = (rows: string, elements: unknown): string => {
  const secrets = secretsIn(elements);
  let isInside = false;
  return rows
    .split("\n")
    .flatMap((row) => {
      // What an app calls a thing can go over several lines, and what it holds comes after that.
      if (isInside && !BEGINS_ROW.test(row)) return [];
      const [, head, number] = NUMBERED.exec(row) ?? [];
      isInside = head !== undefined && isSecret(secrets, number, row);
      return [isInside ? `${head} (value not shown)` : row];
    })
    .join("\n");
};

/** The rows that hold one of the words, and what they are inside of, as the driver finds them. */
const foundIn = (rows: string, words: string): string => {
  const wanted = words
    .toLowerCase()
    .split("|")
    .filter((one) => one.trim() !== "");
  const all = rows.split("\n");
  const around: number[] = [];
  const kept = new Set<number>();
  for (const [at, row] of all.entries()) {
    while (around.length > 0 && depthOf(all[around.at(-1)!]!) >= depthOf(row))
      around.pop();
    around.push(at);
    if (wanted.some((one) => row.toLowerCase().includes(one)))
      for (const one of around) kept.add(one);
  }
  return all.filter((_, at) => kept.has(at)).join("\n");
};

/** The kinds of thing a reading has rows of. */
export const rolesIn = (elements: unknown): readonly string[] => [
  ...new Set(
    (Array.isArray(elements) ? elements : []).flatMap((one) =>
      isRecord(one) && typeof one.role === "string" ? [one.role] : [],
    ),
  ),
];

type Row = { readonly [key: string]: unknown };

/**
 * Which row is which of the things a helper found in the same order, by the row's element. They are told apart by their order, so
 * nothing is said of a kind, or of a name in it, that the two count differently.
 */
const pairedWith = (
  rows: readonly Row[],
  things: readonly Row[],
): ReadonlyMap<unknown, Row> => {
  const pairs = new Map<unknown, Row>();
  const by = (all: readonly Row[], keyOf: (one: Row) => string) => {
    const groups = new Map<string, Row[]>();
    for (const one of all)
      groups.set(keyOf(one), [...(groups.get(keyOf(one)) ?? []), one]);
    return groups;
  };
  const roles = by(things, (one) => String(one.role));
  for (const [role, own] of by(rows, (one) => String(one.role))) {
    const there = roles.get(role) ?? [];
    // The driver makes up a name for a row the app gave none.
    const isSame = (row: Row, at: number): boolean =>
      there[at]!.name === "" || there[at]!.name === (row.label ?? "");
    if (own.length === there.length && own.every(isSame)) {
      for (const [at, row] of own.entries())
        pairs.set(row.element_token, there[at]!);
      continue;
    }
    const names = by(there, (one) => String(one.name));
    for (const [name, same] of by(own, (one) => String(one.label ?? ""))) {
      const called = names.get(name) ?? [];
      if (called.length === same.length)
        for (const [at, row] of same.entries())
          pairs.set(row.element_token, called[at]!);
    }
  }
  return pairs;
};

/**
 * A reading of an app that tells passwords in plain letters and does not say where its window is, by what a helper found there. Each
 * row has the place it found, or none, and what is not known to be open to read is a password field. A search is made anew without what
 * those hold, so that it confirms no guess.
 */
export const guardedIn = (
  facts: Row,
  things: unknown,
  words: string | null,
): Row => {
  const all = (Array.isArray(facts.elements) ? facts.elements : []).filter(
    isRecord,
  );
  // The driver can return a row in its text without the element we use
  // to identify password fields. Do not publish that reading or its changes.
  const known = new Map(all.map((one) => [numberOf(one.element_token), one]));
  const incomplete = (line: string, number: string | undefined): boolean => {
    const row = number === undefined ? undefined : known.get(Number(number));
    if (number !== undefined && row === undefined) return true;
    // A value printed without its structured counterpart has no privacy verdict.
    return (
      /\bvalue\s*=\s*(?:"[^"]|[^\s"])/.test(line) &&
      String(row?.value ?? "") === ""
    );
  };
  const seen = new Set<number>();
  const rowsMissing = String(facts.tree_markdown ?? "")
    .split("\n")
    .some((line) => {
      const number = NUMBERED.exec(line)?.[2];
      if (number !== undefined) {
        if (seen.has(Number(number))) return true;
        seen.add(Number(number));
      }
      return incomplete(line, number);
    });
  const changesMissing = String(facts.tree_diff ?? "")
    .split("\n")
    .some((line) => {
      const [, sign, number] = ROW.exec(line) ?? [];
      return (
        sign !== undefined && (number === undefined || incomplete(line, number))
      );
    });
  if (
    all.length === 0 ||
    known.size !== all.length ||
    known.has(-1) ||
    rowsMissing ||
    changesMissing
  )
    return { ...facts, elements: [], tree_markdown: "", tree_diff: "" };
  const pairs = pairedWith(
    all,
    (Array.isArray(things) ? things : []).filter(isRecord),
  );
  const bounds = numbersIn(facts.window_bounds, ["x", "y"]);
  const elements = all.map(({ frame: _frame, value, ...row }): Row => {
    const thing = pairs.get(row.element_token);
    const place = numbersIn(thing, ["x", "y", "w", "h"]);
    const isHeld = String(value ?? "") !== "";
    const isSecret =
      thing?.letters === "hidden" || (isHeld && thing?.letters !== "open");
    return {
      ...row,
      ...(place === null || bounds === null
        ? {}
        : {
            frame: {
              x: bounds.x + place.x,
              y: bounds.y + place.y,
              ...{ w: place.w, h: place.h },
            },
          }),
      ...(isSecret ? { is_password: true } : isHeld ? { value } : {}),
    };
  });
  const tree = facts.tree_markdown;
  if (typeof tree !== "string") return { ...facts, elements };
  const rows = withoutSecrets(tree, elements);
  if (words === null) return { ...facts, elements, tree_markdown: rows };
  const found = foundIn(rows, words);
  const numbers = numbersOf(found);
  return {
    ...facts,
    // A row that is left out is in nothing else that is told of this look either.
    elements: elements.filter((one) =>
      numbers.has(numberOf(one.element_token)),
    ),
    tree_markdown: found,
  };
};

const PAGE_ROLE = /document|^embedded$/;

/** A reading of a window that is drawn larger than its app says, with each row where it is on the screen. One that no lens is known for has no place. */
export const throughLenses = (
  facts: Row,
  { rest, page }: { readonly rest?: unknown; readonly page?: unknown },
): Row => ({
  ...facts,
  elements: (Array.isArray(facts.elements) ? facts.elements : [])
    .filter(isRecord)
    .map(({ frame, ...row }): Row => {
      const isInPage =
        row.in_web_content === true || PAGE_ROLE.test(String(row.role));
      const lens = numbersIn(isInPage ? page : rest, ["x", "y", "scale"]);
      const told = numbersIn(frame, ["x", "y", "w", "h"]);
      if (lens === null || told === null) return row;
      const { x, y, scale } = lens;
      return {
        ...row,
        frame: {
          ...{ x: x + told.x * scale, y: y + told.y * scale },
          ...{ w: told.w * scale, h: told.h * scale },
        },
      };
    }),
});

/** Which of an app's windows at one place is meant. */
export type Among = {
  readonly name: string;
  /** How many of the app's windows are called so. */
  readonly alike: number;
  /** Where it stands among all that the app tells of, and how many those are. */
  readonly at: number;
  readonly of: number;
};

/** What a reading says of that window alone, where the driver told several together. Null when they cannot be taken apart. */
export const onlyOf = (
  facts: { readonly [key: string]: unknown },
  { name, alike, at, of }: Among,
): { readonly tree_markdown: string; readonly elements: Json } | null => {
  const { tree_markdown: tree, elements } = facts;
  if (typeof tree !== "string" || !Array.isArray(elements)) return null;
  const rows = tree.split("\n");
  const windows = rows.flatMap((row, start) =>
    row.startsWith("- ") ? [{ row, start }] : [],
  );
  const called = windows.filter(({ row }) =>
    row
      .replace(/^- (?:\[\d+\] )?[a-z ]+(?:= )?/, "")
      .startsWith(JSON.stringify(name)),
  );
  // Some are left out where a look asked for some rows only.
  const found =
    alike === 1 && called.length === 1
      ? called[0]
      : windows.length === of
        ? windows[at]
        : null;
  if (found === null || found === undefined) return null;
  const next = windows[windows.indexOf(found) + 1]?.start;
  const own = rows.slice(found.start, next);
  const numbers = numbersOf(own.join("\n"));
  return {
    tree_markdown: own.join("\n"),
    elements: elements.filter(
      (one) => isRecord(one) && numbers.has(numberOf(one.element_token)),
    ) as Json,
  };
};

/** The number of the one row that is what a helper says has the cursor, by its kind, its name and its place. Null when it has no row, or two could be meant. */
export const rowOfCursor = (
  cursor: { readonly [key: string]: unknown },
  elements: unknown,
): number | null => {
  const place = numbersIn(cursor, ["x", "y", "w", "h"]);
  if (place === null || !Array.isArray(elements)) return null;
  const found = elements.filter((one) => {
    if (!isRecord(one) || one.role !== cursor.role) return false;
    const frame = numbersIn(one.frame, ["x", "y", "w", "h"]);
    if (frame === null) return false;
    const [x, y] = [frame.x + frame.w / 2, frame.y + frame.h / 2];
    return (
      // The driver makes up a name for a row the app gave none.
      (cursor.name === "" || one.label === cursor.name) &&
      x >= place.x &&
      y >= place.y &&
      x <= place.x + place.w &&
      y <= place.y + place.h
    );
  });
  return found.length === 1 ? numberOf(found[0].element_token) : null;
};

/** The rows, with that one marked as having the cursor. */
export const withCursor = (rows: string, number: unknown): string =>
  typeof number !== "number"
    ? rows
    : rows
        .split("\n")
        .map((row) =>
          Number(NUMBERED.exec(row)?.[2] ?? -1) === number
            ? `${row} (has the cursor)`
            : row,
        )
        .join("\n");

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
export const changedRows = (
  { tree_diff, elements }: { readonly [key: string]: unknown },
  /** The password rows the window had before. */
  before: ReadonlySet<number>,
): readonly string[] => {
  if (typeof tree_diff !== "string") return [];
  const secrets = secretsIn(elements);
  return tree_diff.split("\n").flatMap((line) => {
    const [, sign, number, row = ""] = ROW.exec(line) ?? [];
    if (sign === undefined) return [];
    const isGone = sign === "-";
    if (
      isSecret(secrets, number, row) ||
      (isGone && isSecret(before, number, row))
    )
      return [`${sign} a password field (value not shown)`];
    // Rows are numbered anew as others come and go, so a gone one may be a password field all the same.
    return isGone && before.size > 0
      ? [`- ${/^\S+(?:\s+"[^"]*")?/.exec(row)![0]} (value not shown)`]
      : [`${sign} ${row}`];
  });
};
