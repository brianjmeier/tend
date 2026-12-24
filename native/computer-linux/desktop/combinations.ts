import { readFileSync } from "node:fs";

/**
 * Every desktop computer use is tried on, and how a try must end.
 *
 *   combinations.ts debian openbox            says what that one must end in
 *   combinations.ts often|all                 lists each distro on each architecture for CI, as JSON
 *   combinations.ts often|all TIMES FOLDER    fails unless each has that many whole results in there
 */

type Distro = "debian" | "ubuntu" | "arch" | "nixos";
type Arch = "amd64" | "arm64";
type Ends = "supported" | "refused";
/** What a desktop is held to: the promises of its kind, and where it is supported on Debian, those with two screens too. */
export type Held = "promises" | "screens";
type Combination = {
  readonly distro: Distro;
  readonly manager: string;
  readonly ends: Ends;
  /** What the refusal must name. */
  readonly names: string;
  /** Whether it runs on every change, and not only at night. */
  readonly often: boolean;
};
export type Result = {
  readonly ends: string;
  readonly kept: number;
  readonly broken: number;
};

/** How many promises a whole run checks. One that leaves some out does not pass. */
export const PROMISES: Readonly<Record<Ends | "screens", number>> = {
  supported: 114,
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

const often = (
  distro: Distro,
  manager: string,
  ends: Ends,
  names = "",
): Combination => ({ distro, manager, ends, names, often: true });
const nightly = (manager: string, ends: Ends, names = ""): Combination => ({
  distro: "debian",
  manager,
  ends,
  names,
  often: false,
});

const WAYLAND = "runs on Wayland";

export const COMBINATIONS: readonly Combination[] = [
  // One X11 and one Wayland desktop for each distro.
  often("debian", "openbox", "supported"),
  often("debian", "labwc", "refused", WAYLAND),
  often("ubuntu", "xfwm4", "supported"),
  often("ubuntu", "mutter-wayland", "refused", WAYLAND),
  often("arch", "i3", "supported"),
  // Hyprland starts only with a graphics device, which GitHub's machines and containers lack.
  often("arch", "sway", "refused", WAYLAND),
  often("nixos", "xfwm4", "supported"),
  often("nixos", "sway", "refused", WAYLAND),
  // Every other window manager, on Debian. Mutter paints for itself and draws its frames in another process, i3 tiles.
  nightly("xfwm4", "supported"),
  nightly("i3", "supported"),
  nightly("mutter", "supported"),
  // Cinnamon's, MATE's and KDE's, and one that people start by hand.
  nightly("marco", "refused", "Marco"),
  nightly("muffin", "refused", "Muffin"),
  nightly("kwin", "refused", "KWin"),
  nightly("icewm", "refused", "IceWM"),
  nightly("sway", "refused", WAYLAND),
  nightly("kwin-wayland", "refused", WAYLAND),
  nightly("mutter-wayland", "refused", WAYLAND),
];

export type Try = {
  readonly distro: Distro;
  readonly manager: string;
  readonly arch: Arch;
};

export type Which = "often" | "all";

export const tries = (which: Which): readonly Try[] =>
  COMBINATIONS.filter((one) => which === "all" || one.often).flatMap(
    ({ distro, manager }) =>
      ARCHES[distro].map((arch) => ({ distro, manager, arch })),
  );

const endOf = (distro: string, manager: string): Combination | undefined =>
  COMBINATIONS.find((one) => one.distro === distro && one.manager === manager);

/** Each distro on each architecture, which CI gives a machine of its own. */
export const machines = (
  which: Which,
): readonly Pick<Try, "distro" | "arch">[] => {
  const all = tries(which);
  return all
    .filter(
      (one, at) =>
        all.findIndex(
          (other) => other.distro === one.distro && other.arch === one.arch,
        ) === at,
    )
    .map(({ distro, arch }) => ({ distro, arch }));
};

export const nameOf = ({ distro, manager, arch }: Try): string =>
  `${distro}-${manager}-${arch}`;

/** What each desktop is held to in one try. */
export const heldTo = ({ distro, manager }: Try): readonly Held[] =>
  distro === "debian" && endOf(distro, manager)?.ends === "supported"
    ? ["promises", "screens"]
    : ["promises"];

/** What is wrong with one result, or null when it is whole. */
const wrongOf = (
  one: Try,
  held: Held,
  result: Result | null,
): string | null => {
  const ends = held === "screens" ? held : endOf(one.distro, one.manager)!.ends;
  if (result === null) return "no result, so nobody checked it";
  if (result.ends !== ends)
    return `was tried as ${result.ends}, and must be ${ends}`;
  return result.broken > 0 || result.kept !== PROMISES[ends]
    ? `${result.kept} of ${PROMISES[ends]} promises kept, ${result.broken} broken`
    : null;
};

type Read = (one: Try, nth: number, held: Held) => Result | null;
const nths = (times: number): readonly number[] =>
  Array.from({ length: times }, (_, at) => at + 1);

/** What is wrong with the results, one line for each try that did not pass whole. */
export const missing = (
  which: Which,
  times: number,
  read: Read,
): readonly string[] =>
  tries(which).flatMap((one) =>
    heldTo(one).flatMap((held) =>
      nths(times).flatMap((nth) => {
        const wrong = wrongOf(one, held, read(one, nth, held));
        return wrong === null
          ? []
          : [`${nameOf(one)}, ${held}, try ${nth}: ${wrong}.`];
      }),
    ),
  );

/** How often each passed whole, as a table for people. */
export const tableOf = (which: Which, times: number, read: Read): string =>
  [
    "| Distro | Window manager | Architecture | Must be | Whole tries |",
    "| --- | --- | --- | --- | --- |",
    ...tries(which).flatMap((one) =>
      heldTo(one).map((held) => {
        const whole = nths(times).filter(
          (nth) => wrongOf(one, held, read(one, nth, held)) === null,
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

const main = ([first, second, folder]: readonly string[]): void => {
  if (first !== "often" && first !== "all") {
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
  if (second === undefined || folder === undefined) {
    console.log(JSON.stringify(machines(first)));
    return;
  }
  const [times, read] = [Number(second), readIn(folder)];
  const wrong = missing(first, times, read);
  console.log(`${tableOf(first, times, read)}\n`);
  console.log(
    wrong.length === 0
      ? `All ${tries(first).length} combinations passed whole, ${times} of ${times} tries each.`
      : wrong.map((one) => `- ${one}`).join("\n"),
  );
  process.exit(wrong.length === 0 ? 0 : 1);
};

if (import.meta.main) main(process.argv.slice(2));
