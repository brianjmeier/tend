import { readFileSync } from "node:fs";

/**
 * Every desktop computer use is tried on, and how a try must end.
 *
 *   combinations.ts debian openbox              says what that one must end in
 *   combinations.ts machines                    lists the machines of CI, as JSON
 *   combinations.ts short|whole TIMES FOLDER    fails unless each has that many results without a miss in there
 */

type Distro = "debian" | "ubuntu" | "arch" | "nixos";
type Arch = "amd64" | "arm64";
type Ends = "supported" | "refused";
/** What a desktop is held to: the promises of its kind, and where it is supported on Debian, those with two screens too. */
export type Held = "promises" | "screens";
/** Which promises a supported desktop is held to: "short" with each change, and "whole" before anything reaches main. */
export type List = "short" | "whole";
type Combination = {
  readonly distro: Distro;
  readonly manager: string;
  readonly ends: Ends;
  /** What the refusal must name. */
  readonly names: string;
};
export type Result = {
  readonly ends: string;
  readonly kept: number;
  readonly broken: number;
};

/** How many promises a whole run checks. One that leaves some out does not pass. */
export const PROMISES: Readonly<Record<List | "refused" | "screens", number>> =
  {
    short: 118,
    whole: 300,
    refused: 16,
    screens: 16,
  };

/** Arch publishes no image for arm64. */
const ARCHES: Readonly<Record<Distro, readonly Arch[]>> = {
  debian: ["amd64", "arm64"],
  ubuntu: ["amd64", "arm64"],
  arch: ["amd64"],
  nixos: ["amd64", "arm64"],
};

const on = (
  distro: Distro,
  manager: string,
  ends: Ends,
  names = "",
): Combination => ({ distro, manager, ends, names });

const WAYLAND = "runs on Wayland";

export const COMBINATIONS: readonly Combination[] = [
  // One X11 and one Wayland desktop for each distro.
  on("debian", "openbox", "supported"),
  on("debian", "labwc", "refused", WAYLAND),
  on("ubuntu", "xfwm4", "supported"),
  on("ubuntu", "mutter-wayland", "refused", WAYLAND),
  on("arch", "i3", "supported"),
  // Hyprland starts only with a graphics device, which GitHub's machines and containers lack.
  on("arch", "sway", "refused", WAYLAND),
  on("nixos", "xfwm4", "supported"),
  on("nixos", "sway", "refused", WAYLAND),
  // Every other window manager, on Debian. Mutter paints for itself and draws its frames in another process, i3 tiles.
  on("debian", "xfwm4", "supported"),
  on("debian", "i3", "supported"),
  on("debian", "mutter", "supported"),
  // Cinnamon's, MATE's and KDE's, and one that people start by hand.
  on("debian", "marco", "refused", "Marco"),
  on("debian", "muffin", "refused", "Muffin"),
  on("debian", "kwin", "refused", "KWin"),
  on("debian", "icewm", "refused", "IceWM"),
  on("debian", "sway", "refused", WAYLAND),
  on("debian", "kwin-wayland", "refused", WAYLAND),
  on("debian", "mutter-wayland", "refused", WAYLAND),
];

export type Try = {
  readonly distro: Distro;
  readonly manager: string;
  readonly arch: Arch;
};

export const TRIES: readonly Try[] = COMBINATIONS.flatMap(
  ({ distro, manager }) =>
    ARCHES[distro].map((arch) => ({ distro, manager, arch })),
);

const endOf = (distro: string, manager: string): Combination | undefined =>
  COMBINATIONS.find((one) => one.distro === distro && one.manager === manager);

/** One machine of CI's. It tries one supported window manager, since each takes long, and the first of a distro those that are refused as well. */
export type Machine = Pick<Try, "distro" | "arch"> & {
  readonly supported: string;
};
const isSupported = ({ distro, manager }: Try): boolean =>
  endOf(distro, manager)?.ends === "supported";
export const MACHINES: readonly Machine[] = TRIES.filter(isSupported).map(
  ({ distro, arch, manager }) => ({ distro, arch, supported: manager }),
);
/** What that machine tries. */
export const triesOn = ({
  distro,
  arch,
  supported,
}: Machine): readonly Try[] => {
  const all = TRIES.filter((one) => one.distro === distro && one.arch === arch);
  const isFirst = all.find(isSupported)?.manager === supported;
  return all.filter((one) =>
    isSupported(one) ? one.manager === supported : isFirst,
  );
};

export const nameOf = ({ distro, manager, arch }: Try): string =>
  `${distro}-${manager}-${arch}`;

/** What each desktop is held to in one try. Two screens are for the whole list. */
export const heldTo = (list: List, one: Try): readonly Held[] =>
  list === "whole" && one.distro === "debian" && isSupported(one)
    ? ["promises", "screens"]
    : ["promises"];

/** What is wrong with one result, or null when it is whole. */
const wrongOf = (
  list: List,
  one: Try,
  held: Held,
  result: Result | null,
): string | null => {
  const ends =
    held === "screens" ? held : isSupported(one) ? list : ("refused" as const);
  if (result === null) return "no result, so nobody checked it";
  if (result.ends !== ends)
    return `was tried as ${result.ends}, and must be ${ends}`;
  return result.broken !== 0 || result.kept !== PROMISES[ends]
    ? `${result.kept} of ${PROMISES[ends]} promises kept, ${result.broken} broken`
    : null;
};

type Read = (one: Try, nth: number, held: Held) => Result | null;
const nths = (times: number): readonly number[] =>
  Array.from({ length: times }, (_, at) => at + 1);

/** What is wrong with the results, one line for each try that did not pass whole. */
export const missing = (
  list: List,
  times: number,
  read: Read,
): readonly string[] =>
  TRIES.flatMap((one) =>
    heldTo(list, one).flatMap((held) =>
      nths(times).flatMap((nth) => {
        const wrong = wrongOf(list, one, held, read(one, nth, held));
        return wrong === null
          ? []
          : [`${nameOf(one)}, ${held}, try ${nth}: ${wrong}.`];
      }),
    ),
  );

/** How often each passed whole, as a table for people. */
export const tableOf = (list: List, times: number, read: Read): string =>
  [
    "| Distro | Window manager | Architecture | Must be | Whole tries |",
    "| --- | --- | --- | --- | --- |",
    ...TRIES.flatMap((one) =>
      heldTo(list, one).map((held) => {
        const whole = nths(times).filter(
          (nth) => wrongOf(list, one, held, read(one, nth, held)) === null,
        );
        const { ends } = endOf(one.distro, one.manager)!;
        return `| ${one.distro} | ${one.manager} | ${one.arch} | ${held === "screens" ? "supported, with two screens" : ends} | ${whole.length} of ${times} |`;
      }),
    ),
  ].join("\n");

const readIn =
  (folder: string): Read =>
  (one, nth, held) => {
    try {
      const file = `${folder}/${nameOf(one)}/${nth}/${held === "screens" ? "screens/" : ""}result.json`;
      return JSON.parse(readFileSync(file, "utf8")) as Result;
    } catch {
      return null;
    }
  };

/** No zero-try pass or more repetitions than the job has time for. */
export const triesEach = (value: string | undefined): number => {
  if (value === undefined || !/^[1-5]$/.test(value))
    throw new Error("Choose a number of tries from 1 to 5.");
  return Number(value);
};

const main = ([first, second, folder]: readonly string[]): void => {
  if (first === "machines") {
    console.log(JSON.stringify(MACHINES));
    return;
  }
  if (first !== "short" && first !== "whole") {
    const found = endOf(first ?? "", second ?? "");
    if (found === undefined) {
      console.error(
        `${second} on ${first} is no combination Tend is tried on.`,
      );
      process.exit(2);
    }
    console.log(`${found.ends} ${found.names}`.trim());
    return;
  }
  if (second === undefined || folder === undefined)
    throw new Error("combinations.ts short|whole TIMES FOLDER");
  const [times, read] = [triesEach(second), readIn(folder)];
  const wrong = missing(first, times, read);
  console.log(`${tableOf(first, times, read)}\n`);
  console.log(
    wrong.length === 0
      ? `All ${TRIES.length} combinations kept the ${first} list, ${times} of ${times} tries each.`
      : wrong.map((one) => `- ${one}`).join("\n"),
  );
  process.exit(wrong.length === 0 ? 0 : 1);
};

if (import.meta.main) main(process.argv.slice(2));
