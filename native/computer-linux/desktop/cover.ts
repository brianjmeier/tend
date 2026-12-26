import { switchesTo, shell } from "./tend";

/** An app nobody allowed that lies over others, on every kind of desktop there is under one window manager. */

/** The one colour of its window, which nothing else on the desktop has. */
export const COLOUR = "#fe01d3";

const manager = async (): Promise<string> => {
  const root = await shell("xprop", "-root", "_NET_SUPPORTING_WM_CHECK");
  const id = /(0x[0-9a-f]+)/.exec(root)?.[1] ?? "none";
  const name = await shell("xprop", "-id", id, "_NET_WM_NAME");
  return /= "(.*)"/.exec(name)?.[1] ?? "";
};
const PICOM = ["picom", "--backend", "xrender", "--config", "/dev/null"];
const XFWM4 = ["xfconf-query", "-c", "xfwm4", "-p", "/general/use_compositing"];
/** Each way this desktop can put its windows on the screen, by whether a compositor does. Mutter is always its own. */
const composed = (
  name: string,
): ReadonlyMap<boolean, () => Promise<unknown>> => {
  switch (name) {
    case "Xfwm4": {
      const set = (on: boolean) =>
        shell(...XFWM4, "-n", "-t", "bool", "-s", String(on));
      return new Map([
        [false, () => set(false)],
        [true, () => set(true)],
      ]);
    }
    case "Openbox":
    case "i3":
      return new Map([
        [false, async () => {}],
        [
          true,
          async () => {
            Bun.spawn(PICOM, { stdout: "ignore", stderr: "ignore" });
          },
        ],
      ]);
    default:
      return new Map([[true, async () => {}]]);
  }
};

export type Frame = readonly [x: number, y: number, w: number, h: number];
export const frameOf = async (window: number): Promise<Frame> => {
  const told = await shell("xwininfo", "-id", String(window));
  const read = (words: string): number =>
    Number(new RegExp(`${words}:\\s+(-?\\d+)`).exec(told)?.[1]);
  const frame = [
    read("Absolute upper-left X"),
    read("Absolute upper-left Y"),
    read("Width"),
    read("Height"),
  ] as const;
  if (frame.some(Number.isNaN)) throw new Error(`no window ${window}: ${told}`);
  return frame;
};

/** That app, which lies where it is told to, above everything. */
const flood = (isComposed: boolean, how: readonly string[]) => {
  const runs = Bun.spawn(["python3", "/desk/flood.py", ...how], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
  });
  const said = runs.stdout.getReader();
  return {
    /** Lies in each of these places at once, and nowhere else. */
    lies: async (...places: readonly Frame[]): Promise<void> => {
      runs.stdin.write(`${places.flat().map(Math.round).join(" ")}\n`);
      await runs.stdin.flush();
      const read = new TextDecoder().decode((await said.read()).value).trim();
      if (read !== `there ${isComposed}`)
        throw new Error(`with a compositor: ${isComposed}, and it is ${read}`);
    },
    goes: async (): Promise<void> => {
      runs.kill();
      await runs.exited;
    },
  };
};

export type Cover = ReturnType<typeof flood>;
/** What a look says at its top when it has no picture, since there is nothing of the window to take one of. */
export const NOTHING_SEEN = /Nothing of this window is on the screen/;
/** The place that covers a window wholly, with its title. */
export const whole = ([x, y, w, h]: Frame): Frame => [
  x - 10,
  y - 40,
  w + 20,
  h + 60,
];
/** Where it lies when it covers nothing that matters. */
export const ASIDE: Frame = [0, 0, 10, 10];
/** Does something with that app there, without a compositor and with one, as far as this window manager knows both. */
export const onEachDesktop = async (
  does: (how: string, cover: Cover, isComposed: boolean) => Promise<void>,
): Promise<void> => {
  const name = await manager();
  for (const [isComposed, change] of composed(name)) {
    await change();
    await Bun.sleep(1500);
    const cover = flood(isComposed, name === "i3" ? ["alone"] : []);
    await does(
      `with${isComposed ? "" : "out"} a compositor`,
      cover,
      isComposed,
    );
    await cover.goes();
  }
  await shell("pkill", "-x", "picom");
};

type Away = {
  readonly how: string;
  /** Takes the window out of sight, and says whether it is. */
  readonly goes: () => Promise<boolean>;
  readonly comes: () => Promise<void>;
};
/** Each way this window manager has to take a window out of sight with nothing lying over it. */
export const waysAway = async (window: number): Promise<readonly Away[]> => {
  const id = String(window);
  const isI3 = (await manager()) === "i3";
  const told = (...names: readonly string[]) =>
    shell("xprop", "-id", id, ...names);
  const back = async (): Promise<void> => {
    await switchesTo(id);
    await shell("xdotool", "windowactivate", id);
    await Bun.sleep(700);
  };
  const after = async (is: () => Promise<boolean>): Promise<boolean> => {
    await Bun.sleep(1000);
    return is();
  };
  const numberIn = (words: string): string =>
    /= (\d+)/.exec(words)?.[1] ?? "none";
  const to = async (workspace: 1 | 2): Promise<void> => {
    if (isI3)
      await shell(
        "i3-msg",
        `[id=${id}] move container to workspace ${workspace}`,
      );
    else await shell("wmctrl", "-i", "-r", id, "-t", String(workspace - 1));
  };
  const rolledUp: Away = {
    how: "rolled up to its title",
    goes: async () => {
      await shell("wmctrl", "-i", "-r", id, "-b", "add,shaded");
      return after(async () =>
        (await told("_NET_WM_STATE")).includes("SHADED"),
      );
    },
    comes: async () => {
      await shell("wmctrl", "-i", "-r", id, "-b", "remove,shaded");
      await back();
    },
  };
  const minimised: Away = {
    how: "minimised",
    goes: async () => {
      await shell("xdotool", "windowminimize", id);
      return after(async () => (await told("WM_STATE")).includes("Iconic"));
    },
    comes: back,
  };
  const elsewhere: Away = {
    how: "on another workspace",
    goes: async () => {
      const count = await shell("xprop", "-root", "_NET_NUMBER_OF_DESKTOPS");
      if (!isI3 && numberIn(count) === "1") await shell("wmctrl", "-n", "2");
      await to(2);
      return after(async () => {
        const now = await shell("xprop", "-root", "_NET_CURRENT_DESKTOP");
        const its = numberIn(await told("_NET_WM_DESKTOP"));
        return its !== "none" && its !== numberIn(now);
      });
    },
    comes: async () => {
      await to(1);
      await back();
    },
  };
  const knows = await shell("xprop", "-root", "_NET_SUPPORTED");
  return [
    ...(knows.includes("_NET_WM_STATE_SHADED") ? [rolledUp] : []),
    // i3 minimises nothing.
    ...(isI3 ? [] : [minimised]),
    elsewhere,
  ];
};
