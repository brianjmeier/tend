import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import type {
  KeyboardLet,
  TrayPort,
  TrayShown,
} from "../../app/src/overlay/tray";
import type { OnScreen } from "../../../packages/protocol/src/overlay";
import type { Heard, Shell } from "../../app/src/shell-bridge";
import type { ShellCommands } from "../../app/src/updates/updates";
import type { FullScreen } from "../../app/src/screen/window-screen";

const SHELL_MARK = "__TAURI_INTERNALS__";

export const shellIn = (scope: object): Shell | null =>
  SHELL_MARK in scope
    ? {
        invoke: (command, args) => invoke(command, args),
        lines: (heard) => {
          const channel = new Channel<Heard>();
          channel.onmessage = heard;
          return { id: channel.id, channel };
        },
      }
    : null;

export const shellCommandsIn = (scope: object): ShellCommands | null =>
  SHELL_MARK in scope
    ? {
        invoke: (command, args) => invoke(command, args),
        listen: (event, heard) =>
          listen<unknown>(event, (message) => heard(message.payload)),
      }
    : null;

export const trayIn = (
  scope: object,
  said: (why: unknown) => void,
): TrayPort | null =>
  SHELL_MARK in scope
    ? {
        watch: (shown) => {
          const channel = new Channel<TrayShown>();
          channel.onmessage = shown;
          invoke("overlay_watch", { shown: channel }).catch(said);
          return () => {
            channel.onmessage = () => {};
          };
        },
        press: () => void invoke("overlay_press").catch(said),
        putAway: () => void invoke("overlay_put_away").catch(said),
        drag: () => void invoke("overlay_drag").catch(said),
        holds: (kind) =>
          void invoke("overlay_holds", { holds: kind }).catch(said),
        tell: (telling) => void invoke("overlay_tell", { telling }).catch(said),
        settled: () => void invoke("overlay_settled").catch(said),
        outOfCaptures: (out) =>
          invoke<void>("overlay_out_of_captures", { out }).catch(said),
        letGo: (inUse, sees) =>
          invoke<KeyboardLet>("overlay_let_go", { inUse, sees }),
        keyboard: (told) => {
          const has = (): void => told(true);
          const lost = (): void => told(false);
          window.addEventListener("focus", has);
          window.addEventListener("blur", lost);
          return () => {
            window.removeEventListener("focus", has);
            window.removeEventListener("blur", lost);
          };
        },
        seat: () => invoke<OnScreen>("overlay_seat"),
      }
    : null;

export const fullScreenIn = (
  scope: object,
  said: (why: unknown) => void,
): FullScreen | null =>
  SHELL_MARK in scope
    ? {
        watch: (told) => {
          const shown = getCurrentWindow();
          const ask = (): void => void shown.isFullscreen().then(told, said);
          const unlistened = shown.onResized(ask);
          ask();
          return () => void unlistened.then((unlisten) => unlisten(), said);
        },
      }
    : null;
