import {
  command,
  succeeded,
  type Processes,
} from "../../../../packages/world/src/index";

/** The program that says which macOS runs here. */
export const SW_VERS = "/usr/bin/sw_vers";

/** The first macOS on which a window kept out of screen recordings and shares still shows to the person at the computer. */
export const OUT_OF_CAPTURES_SINCE_MACOS = 27;

/** The major version of the macOS this runs on, or null where sw_vers does not answer with one, as off macOS. */
export const macOSOf = async (
  processes: Pick<Processes, "run">,
): Promise<number | null> => {
  const output = await processes
    .run(command(SW_VERS, ["-productVersion"], "/"), null)
    .catch(() => null);
  if (output === null || !succeeded(output)) return null;
  const major = /^(\d+)(\.\d+)*$/.exec(
    new TextDecoder().decode(output.stdout).trim(),
  )?.[1];
  return major === undefined ? null : Number(major);
};

export const capturesHideOverlayOn = (macOS: number | null): boolean =>
  macOS !== null && macOS >= OUT_OF_CAPTURES_SINCE_MACOS;
