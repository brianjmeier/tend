import {
  command,
  succeeded,
  type Processes,
} from "../../../../packages/world/src/index";
import type { Diagnostics } from "../diagnostics/index";

export const SW_VERS = "/usr/bin/sw_vers";

export const OUT_OF_CAPTURES_SINCE_MACOS = 27;

export const UNREAD_MACOS =
  "Could not read this computer's macOS version, so the setting to keep Home's Tendy out of recordings is not offered.";

type MacOS =
  | { readonly kind: "read"; readonly major: number }
  | { readonly kind: "none" }
  | { readonly kind: "unread" };

const macOSOf = async (processes: Pick<Processes, "run">): Promise<MacOS> => {
  const output = await processes
    .run(command(SW_VERS, ["-productVersion"], "/"), null)
    .catch(() => null);
  if (output?.exit.kind === "not-started") return { kind: "none" };
  if (output === null || !succeeded(output)) return { kind: "unread" };
  const major = /^(\d+)(\.\d+)*$/.exec(
    new TextDecoder().decode(output.stdout).trim(),
  )?.[1];
  return major === undefined
    ? { kind: "unread" }
    : { kind: "read", major: Number(major) };
};

export const capturesHideOverlay = async (
  processes: Pick<Processes, "run">,
  diagnostics: Pick<Diagnostics, "log">,
): Promise<boolean> => {
  const macOS = await macOSOf(processes);
  if (macOS.kind === "unread")
    diagnostics.log({
      kind: "start",
      reason: "did not offer the screen recording setting",
      subject: SW_VERS,
      words: UNREAD_MACOS,
    });
  return macOS.kind === "read" && macOS.major >= OUT_OF_CAPTURES_SINCE_MACOS;
};
