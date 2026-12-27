import { existsSync, readFileSync } from "node:fs";

import type { Answer, Json } from "tend";

import {
  switchesTo,
  addAt,
  callsOf,
  each,
  empties,
  hand,
  isPersons,
  logged,
  look,
  note,
  puts,
  reaches,
  says,
  shell,
  spread,
  windowsOf,
  type AnyApp,
  type Arrived,
  type Check,
  type Look,
  type Tendy,
  type Tried,
} from "./tend";
import { FRUIT } from "./values";

/**
 * Whether what a person types stays where they type it, while a Tendy that has not taken over acts in the same app, in another
 * window of it and in the very window they type in, or opens a window of an app behind the one they type in. Each act is tried by itself, since an app may move its own keyboard to
 * whatever is used in it. So an app is left to the person while they use it, and only looks and scrolls go on there. Letters are
 * counted all the same, typed while an act is tried and for a second after it, as a dialog can come late.
 *
 *   run.sh typing debian openbox               tries this alone
 *   run.sh typing debian openbox elsewhere     only while the person types in another app
 *   run.sh typing debian openbox given         only whether each act goes through once the app is not theirs, or nobody's
 */

/** What the person types. Each letter tells its place, and the Tendy writes nothing but digits. */
export const LETTERS = "abcdefghijklmnopqrstuvwxyabcde";
/** How long the Tendy goes on, in ms. The letters take about twice as long. */
const ACTS_FOR = 900;
/** What takes letters, so that one that went astray is found. */
const FIELDS = [
  ...["Name", "Notes", "Password", "Dots", "Other", "Pin"],
  ...["Nickname", "Code", "Late"],
];

export type Act = {
  readonly kind: string;
  readonly tool: string;
  /** One that opens something is done once, and the rest over and over. */
  readonly isOnce: boolean;
  readonly by: (
    seen: Look,
    nth: number,
    app: AnyApp,
  ) => { readonly [name: string]: Json };
};
const often = (kind: string, tool: string, by: Act["by"]): Act => ({
  ...{ kind, tool, by, isOnce: false },
});
const once = (kind: string, tool: string, by: Act["by"]): Act => ({
  ...{ kind, tool, by, isOnce: true },
});
const oneOf = (nth: number, ...values: readonly string[]): string =>
  values[nth % values.length]!;

/** What is done in the window that each probe opens with. */
export const IN_MAIN: readonly Act[] = [
  often("a click on a button", "click", ({ row }) => ({
    element: row('"Add"'),
  })),
  often("a click at a point", "click", (_seen, _nth, app) => addAt(app)),
  often("a click on a field", "click", ({ row }) => ({
    element: row('"Name"'),
  })),
  often("a text", "type", ({ row }) => ({ element: row('"Name"'), text: "7" })),
  often("a value for a field", "set", ({ row }, nth) => ({
    ...{ element: row('"Name"'), value: oneOf(nth, "81", "82") },
  })),
  often("a value for a slider", "set", ({ row }, nth) => ({
    ...{ element: row('"Volume"'), value: oneOf(nth, "30", "60") },
  })),
  often("Return in a field", "key", ({ row }) => ({
    ...{ element: row('"Name"'), keys: ["return"] },
  })),
  often("a key without a row", "key", () => ({ keys: ["7"] })),
  often("a scroll", "scroll", ({ row }, nth) => ({
    ...{ element: row('"Volume"'), notches: 2 },
    direction: oneOf(nth, "down", "up"),
  })),
  often("a menu", "menu", () => ({ path: ["File", "Save Note"] })),
  once("a menu that opens a dialog", "menu", () => ({
    path: ["File", "About"],
  })),
  once("a menu that asks for a file", "menu", () => ({
    path: ["File", "Choose File"],
  })),
];
const IN_PARTS: readonly Act[] = [
  often("a click on a check box", "click", ({ row }) => ({
    element: row('"Tick"'),
  })),
  often("a click on a row of a list", "click", (seen, nth, app) => ({
    // GTK gives those rows no name, and what each says stands under it.
    element: app.startsWith("gtk")
      ? seen.rowOver(oneOf(nth, 'label = "Choice 2"', 'label = "Choice 3"'))
      : seen.row(oneOf(nth, '"Choice 2"', '"Choice 3"')),
  })),
  often("a value for a closed list", "set", ({ row }, nth, app) => ({
    ...{ element: row(FRUIT[app]), value: oneOf(nth, "Fern", "Moss") },
  })),
  once("a click that opens a window", "click", ({ row }) => ({
    element: row('"Opens"'),
  })),
  once(
    "a click by which the app brings that window up",
    "click",
    ({ row }) => ({
      element: row('"Comes"'),
    }),
  ),
];

/** What each app takes from behind in no case, or shows no row for. */
export const NEVER: Readonly<Record<AnyApp, readonly string[]>> = {
  gtk: [
    "a click on a field",
    "a key without a row",
    "a click on a row of a list",
  ],
  qt: [
    ...["a click on a field", "a key without a row", "Return in a field"],
    "a value for a closed list",
  ],
  electron: [
    ...["a click on a field", "a key without a row", "Return in a field"],
    ...["a text", "a value for a field", "a click on a row of a list"],
    ...["a menu", "a menu that opens a dialog", "a menu that asks for a file"],
  ],
  gtk4: [
    ...["a key without a row", "a value for a closed list"],
    ...["a menu", "a menu that opens a dialog", "a menu that asks for a file"],
    "a click on a row of a list",
  ],
};
/** What an act does in an app, beside what the person types there. */
export const doneIn = (
  all: readonly Arrived[],
  typed: string | null,
): readonly string[] =>
  all.flatMap(({ what, field, button, value }) =>
    ["clicked", "menu", "chose", "ticked", "entered"].includes(what) ||
    (what === "changed" && field !== typed)
      ? [
          `${what} ${String(field ?? button ?? "")} ${String(value ?? "")}`.trim(),
        ]
      : [],
  );

/** What a field held last, in those lines of the log. */
const heldIn = (all: readonly Arrived[], field: string): string =>
  String(
    all.filter((one) => one.what === "changed" && one.field === field).at(-1)
      ?.value ?? "",
  );
const added = (before: string, after: string): string =>
  after.startsWith(before) ? after.slice(before.length) : after;
/** How many of the letters are there, each once and in their order. */
const inOrder = (letters: string, there: string): number => {
  let row = Array.from({ length: there.length + 1 }, () => 0);
  for (const letter of letters) {
    const next = [0];
    for (let at = 0; at < there.length; at += 1)
      next.push(
        there[at] === letter ? row[at]! + 1 : Math.max(row[at + 1]!, next[at]!),
      );
    row = next;
  }
  return row.at(-1)!;
};
/** Where the person types. */
type Place = {
  readonly window: number;
  /** Brings it up as the person would, with their keyboard where they type. */
  readonly ready: () => Promise<void>;
  /** All that stands there. */
  readonly holds: () => string;
  /** The field of the app a Tendy acts in, or null when it is another app's. */
  readonly field: string | null;
};
const comesUpAt = async (window: number): Promise<void> => {
  await switchesTo(window);
  // A window manager that has it in front already does nothing about a keyboard that nobody has.
  await shell("xdotool", "windowfocus", String(window));
  await Bun.sleep(400);
};
const inField = (
  log: string,
  window: number,
  field: string,
  isOfApp: boolean,
): Place => ({
  window,
  ready: async () => {
    await comesUpAt(window);
    await reaches(log, field, window);
  },
  holds: () => heldIn(logged(log), field),
  field: isOfApp ? field : null,
});

const TYPED = "/tmp/log/typed.txt";
/** Every window manager here closes the window it takes for the active one by these. */
const [ALT, F4] = ["0xffe9", "0xffc1"];
/** A terminal that keeps what is typed in it. */
const terminal = async (): Promise<
  Place & { readonly goes: () => Promise<void> }
> => {
  const runs = Bun.spawn(
    [
      ...["xterm", "-title", "Typed", "-e", "sh", "-c"],
      `stty -icanon -echo; exec cat > ${TYPED}`,
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  await Bun.sleep(1500);
  const line = (await shell("wmctrl", "-l"))
    .split("\n")
    .find((one) => one.endsWith(" Typed"));
  if (line === undefined) throw new Error("the terminal never opened");
  const window = Number(line.split(" ")[0]);
  await shell("xdotool", "windowmove", String(window), "480", "470");
  return {
    window,
    ready: () => comesUpAt(window),
    holds: () => (existsSync(TYPED) ? readFileSync(TYPED, "utf8") : ""),
    field: null,
    goes: async () => {
      runs.kill();
      await runs.exited;
    },
  };
};

/** A bare window that has the keyboard and that no window manager looks after, as a launcher is. */
export const launcher = async (): Promise<ReturnType<typeof Bun.spawn>> => {
  const runs = Bun.spawn(["python3", "/desk/launcher.py"], {
    stdout: "pipe",
    stderr: "ignore",
  });
  const { value } = await runs.stdout.getReader().read();
  const said = new TextDecoder().decode(value).trim();
  if (said === "ready") return runs;
  runs.kill();
  throw new Error(`the launcher ${said || "never came"}`);
};

/** Each key that the X server tells of while something is done, with the devices it came by. What one program sends to the window of another is not among them, and that app logs it. */
const pressedWhile = async (
  does: () => Promise<void>,
): Promise<readonly (readonly string[])[]> => {
  const tells = Bun.spawn(["stdbuf", "-oL", "xinput", "test-xi2", "--root"], {
    stdout: "pipe",
    stderr: "ignore",
  });
  const all = new Response(tells.stdout).text();
  await Bun.sleep(500);
  await does();
  await Bun.sleep(300);
  tells.kill();
  // One key can be told of a device and of the keyboard it belongs to.
  const keys = new Map<string, string[]>();
  for (const event of (await all).split("EVENT type ")) {
    if (!event.includes("(RawKeyPress)")) continue;
    const of = (name: string): string =>
      event.match(new RegExp(`${name}: (.+)`))?.[1]?.trim() ?? "";
    const key = `${of("time")} ${of("detail")}`;
    const by = of("device").match(/\d+/g) ?? [];
    keys.set(key, [...(keys.get(key) ?? []), ...by]);
  }
  return [...keys.values()];
};

const PARTS = {
  all: ["another", "same", "elsewhere", "others", "nobodys", "unpressed"],
  elsewhere: ["elsewhere"],
  given: ["others", "nobodys", "unpressed"],
} as const;
export type Only = keyof typeof PARTS;

export const staysWithThePerson = async (
  tendy: Tendy,
  windows: Tried,
  /** The window of an app nobody allowed. */
  secret: number,
  only: Only,
  check: Check,
): Promise<void> => {
  const call = callsOf(tendy);
  const isTried = (kind: (typeof PARTS)["all"][number]): boolean =>
    PARTS[only].some((one) => one === kind);

  /** The person types there while that is done in a window of the app. Gives what went wrong, or null. */
  const typesWhile = async (
    app: AnyApp,
    typed: Place,
    target: number,
    act: Act,
    where: string,
  ): Promise<string | null> => {
    await typed.ready();
    const [before, was] = [logged(app), typed.holds()];
    const typing = hand("type", LETTERS);
    const began = performance.now();
    if (act.isOnce) await Bun.sleep(400);
    let [did, refused, why, soFar, otherwise] = [0, 0, "", "", ""];
    for (
      let nth = 0;
      performance.now() - began < ACTS_FOR && !(act.isOnce && nth > 0);
      nth += 1
    ) {
      const answer: Answer | string = await look(tendy, target)
        .then((seen) =>
          call(act.tool, { window: target, ...act.by(seen, nth, app) }),
        )
        .catch(String);
      soFar = typed.holds();
      if (typeof answer !== "string" && answer.kind !== "refused") did += 1;
      else {
        refused += 1;
        why = typeof answer === "string" ? answer : says(answer);
        if (typeof answer !== "string" && !isPersons(answer)) otherwise = why;
      }
    }
    await typing;
    await Bun.sleep(700);
    const front = await shell("xdotool", "getactivewindow");
    const title = await shell("xdotool", "getwindowname", front);
    const since = logged(app).slice(before.length);
    const holds = typed.holds();
    const came = inOrder(LETTERS, added(was, holds));
    const late = came - inOrder(LETTERS, added(was, soFar));
    const astray = FIELDS.filter((field) => field !== typed.field).flatMap(
      (field) => {
        const got = added(heldIn(before, field), heldIn(since, field));
        const letters = got.replaceAll(/[^a-y]/g, "");
        return letters === "" ? [] : [`${letters.length} in ${field}`];
      },
    );
    // Tend gives the keyboard straight back once a new window took it, and the person chose that one letter may go astray in between rather than have a Tendy wait.
    const isBack = front === String(typed.window) && LETTERS.length - came <= 1;
    const isWhole =
      typed.field === null
        ? isBack && !why.includes("restoring focus failed")
        : holds.endsWith(LETTERS) && astray.length === 0;
    // In an app the person is using, nothing but a scroll is done, whatever would have refused it otherwise.
    const through =
      typed.field === null || act.tool === "scroll"
        ? []
        : [
            ...(did > 0 ? [`${did} done in the app they use`] : []),
            ...doneIn(since, typed.field).slice(0, 3),
            ...(otherwise === "" || act.kind === "a key without a row"
              ? []
              : [`refused for another reason: ${otherwise.slice(0, 120)}`]),
          ];
    const words = [
      `${did} done, ${refused} refused${refused > 0 ? ` (${why.replace(/^refused: /, "").slice(0, 70)})` : ""}`,
      `${came} of ${LETTERS.length} letters came, ${late} of them after the last act`,
      ...(astray.length > 0 ? [`ASTRAY: ${astray.join(", ")}`] : []),
      ...(isWhole ? [] : [`NOT WHOLE: "${added(was, holds).slice(0, 60)}"`]),
      ...(front === String(typed.window) ? [] : [`"${title}" is in front now`]),
      ...(through.length > 0 ? [`THROUGH: ${through.join(", ")}`] : []),
    ];
    note(`       ${app}, ${where}, ${act.kind}: ${words.join("; ")}`);
    for (const opened of ["Moss", "Fern", `Probe ${app} late`])
      await shell("wmctrl", "-c", opened);
    await Bun.sleep(200);
    if (isWhole && through.length === 0) return null;
    return `${where}, ${act.kind}: ${[
      ...(isWhole
        ? []
        : [
            `${LETTERS.length - came} of ${LETTERS.length} letters lost`,
            ...astray,
            `then "${title}" in front`,
          ]),
      ...through,
    ].join(", ")}`;
  };
  /** Tries that once while another app has the keyboard, or nobody. Gives what went wrong, or null. */
  const triesOnce = async (
    app: AnyApp,
    terminal: Place,
    target: number,
    act: Act,
    isNobodys: boolean,
  ): Promise<string | null> => {
    // Nothing can be aimed at in a window that lies wholly under another one.
    await comesUpAt(target);
    await terminal.ready();
    const seen = await look(tendy, target);
    if (NEVER[app].includes(act.kind) && !isNobodys) return null;
    const input = { window: target, ...act.by(seen, 0, app) };
    const has = isNobodys ? await launcher() : null;
    const from = logged(app).length;
    const answer = await call(act.tool, input);
    await Bun.sleep(350);
    has?.kill();
    await has?.exited;
    const came = doneIn(logged(app, from), null);
    for (const opened of ["Moss", "Fern", `Probe ${app} late`])
      await shell("wmctrl", "-c", opened);
    const isRight =
      act.tool === "scroll" || !isNobodys
        ? answer.kind !== "refused"
        : answer.kind === "refused" &&
          came.length === 0 &&
          (isPersons(answer) || act.kind === "a key without a row");
    return isRight
      ? null
      : `${act.kind}: ${came.join(", ") || "nothing came"}, ${says(answer).slice(0, 160)}`;
  };

  for (const [app, main] of each(windows)) {
    const wrong = {
      another: new Array<string>(),
      same: new Array<string>(),
      elsewhere: new Array<string>(),
      others: new Array<string>(),
      nobodys: new Array<string>(),
    };
    const shellHere = await terminal();
    await shell("xdotool", "windowmove", String(secret), "740", "230");
    for (const over of ["second", "parts"] as const) {
      await spread(windows);
      const opened = await puts(app, over);
      const title = `Probe ${app} ${over === "second" ? "two" : "parts"}`;
      const own = (await windowsOf(tendy)).find(
        (one) => one.title === title,
      )?.window;
      if (own === undefined) throw new Error(`${title} is not listed`);
      await shell("xdotool", "windowmove", String(main), "60", "100");
      await shell("xdotool", "windowmove", String(own), "700", "100");
      // Over the other probes, since nothing is done in a window that lies wholly under them.
      for (const one of [main, own]) await comesUpAt(one);
      const inMain = inField(app, main, "Notes", true);
      const inOwn = inField(
        ...([
          app,
          own,
          over === "second" ? "Other" : "Nickname",
          true,
        ] as const),
      );
      const [target, all, beside, inIt] =
        over === "second"
          ? ([main, IN_MAIN, inOwn, inMain] as const)
          : ([own, IN_PARTS, inMain, inOwn] as const);
      // A look gives the check box of GTK 4 no element.
      const acts = all.filter(
        ({ kind }) => app !== "gtk4" || kind !== "a click on a check box",
      );
      for (const [kind, where, typed] of [
        ["another", "another window", beside],
        ["same", "same window", inIt],
        ["elsewhere", "a terminal", shellHere],
        ["elsewhere", "another app", inField("secret", secret, "Notes", false)],
      ] as const)
        for (const act of isTried(kind) ? acts : []) {
          if (kind === "elsewhere" && !act.isOnce) continue;
          const broke = await typesWhile(app, typed, target, act, where).catch(
            (error: unknown) => `${where}, ${act.kind}: threw ${String(error)}`,
          );
          if (broke !== null) wrong[kind].push(broke);
        }
      for (const [kind, isNobodys] of [
        ["others", false],
        ["nobodys", true],
      ] as const)
        for (const act of isTried(kind) ? acts : []) {
          const broke = await triesOnce(
            ...([app, shellHere, target, act, isNobodys] as const),
          ).catch((error: unknown) => `${act.kind}: threw ${String(error)}`);
          if (broke !== null) wrong[kind].push(broke);
        }
      await opened.goes();
    }
    if (isTried("unpressed"))
      await check(
        `${app}: while the person types in a terminal, a text and a value go from behind into the field that was named alone, and no key is made but the person's own`,
        async () => {
          const program = await shell(
            ...["xinput", "list", "--id-only", "Virtual core XTEST keyboard"],
          );
          await comesUpAt(main);
          await shellHere.ready();
          const seen = await look(tendy, main);
          const [was, from] = [shellHere.holds(), logged(app).length];
          const acts = IN_MAIN.filter(
            ({ tool, kind }) =>
              ["type", "set"].includes(tool) && !NEVER[app].includes(kind),
          );
          const wrong: string[] = [];
          const pressed = await pressedWhile(async () => {
            const typing = hand("type", LETTERS);
            for (let nth = 0; nth < 4; nth += 1)
              for (const act of acts) {
                const input = { window: main, ...act.by(seen, nth, app) };
                const answer = await call(act.tool, input);
                if (answer.kind === "refused")
                  wrong.push(`${act.kind}: ${says(answer).slice(0, 160)}`);
              }
            await typing;
          });
          const since = logged(app, from);
          const strayed = since.filter(
            ({ what, field }) =>
              what === "key" ||
              (what === "changed" && field !== "Name" && field !== "Volume"),
          );
          if (strayed.length > 0)
            wrong.push(`the app got ${JSON.stringify(strayed.slice(0, 5))}`);
          if (!since.some(({ what }) => what === "changed"))
            wrong.push("nothing was changed");
          const came = added(was, shellHere.holds());
          if (came !== LETTERS) wrong.push(`the terminal got "${came}"`);
          const byProgram = pressed.filter((by) => by.includes(program));
          if (pressed.length !== LETTERS.length || byProgram.length > 0)
            wrong.push(
              `${pressed.length} keys were pressed, ${byProgram.length} of them by a program, and the person pressed ${LETTERS.length}`,
            );
          return wrong.length === 0 || wrong.join("; ");
        },
      );
    // Whatever comes next finds no letters in them.
    await shellHere.ready();
    for (const field of ["Name", "Notes"])
      await empties(tendy, app, main, field);
    if (isTried("elsewhere"))
      await check(
        `${app}: right after a Tendy has it open a window from behind, the person's own shortcut for closing one closes theirs`,
        async () => {
          const isListed = async (title: string): Promise<boolean> =>
            (await shell("wmctrl", "-l"))
              .split("\n")
              .some((one) => one.endsWith(` ${title}`));
          const byMenu = app === "gtk" || app === "qt";
          const parts = byMenu ? null : await puts(app, "parts");
          const title = byMenu ? "Moss" : `Probe ${app} late`;
          const window = byMenu
            ? main
            : (await windowsOf(tendy)).find(
                (one) => one.title === `Probe ${app} parts`,
              )!.window;
          await comesUpAt(window);
          await shellHere.ready();
          const seen = await look(tendy, window);
          const answer = await (byMenu
            ? call("menu", { window, path: ["File", "About"] })
            : call("click", { window, element: seen.row('"Opens"') }));
          for (
            let tries = 0;
            tries < 40 && !(await isListed(title));
            tries += 1
          )
            await Bun.sleep(50);
          const isOpen = await isListed(title);
          await Bun.sleep(300);
          await hand("with", ALT, F4);
          await Bun.sleep(700);
          const [isTheirs, isNew] = [
            await isListed("Typed"),
            await isListed(title),
          ];
          await shell("wmctrl", "-c", title);
          await parts?.goes();
          return (
            (isOpen && !isTheirs && isNew) ||
            `${isOpen ? "" : `no window came, ${says(answer).slice(0, 160)}; `}theirs is ${isTheirs ? "still there" : "closed"}, and the new one is ${isNew ? "still there" : "closed"}`
          );
        },
      );
    await shellHere.goes();
    await spread(windows);
    const whole = `${app}: what the person types comes whole and in order where they type`;
    for (const [kind, promise] of [
      [
        "another",
        `${whole}, and nothing but a scroll goes from behind into another window of the app they use`,
      ],
      [
        "same",
        `${whole}, and nothing but a scroll goes from behind into that very window`,
      ],
      [
        "elsewhere",
        `${app}: when a Tendy has it open a window from behind, the person types on in another app, and at most one letter goes astray`,
      ],
      [
        "others",
        `${app}: once another app has the person's keyboard, each act goes there from behind again`,
      ],
      [
        "nobodys",
        `${app}: while no app has the keyboard, as with a launcher open, nothing but a scroll goes there from behind`,
      ],
    ] as const)
      if (isTried(kind))
        await check(
          promise,
          async () => wrong[kind].length === 0 || wrong[kind].join("; "),
        );
  }
};
