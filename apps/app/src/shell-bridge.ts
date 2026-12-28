import {
  bridgeClient,
  type Bridge,
  type Bridged,
  type Ended,
} from "../../../packages/client/src/bridge";
import type { Client } from "../../../packages/client/src/index";
import type { AskNotifier } from "./asks/alerts";
import type { Reveal, Revealed } from "./files/downloads";
import { boardWindowAddress, OWN_WINDOW_SIZE } from "./shell/own-window";
import type { BoardWindows } from "./shell/tabs";
import type { FileOpened, MachineFile } from "./transcript/markdown";
import type { OutsideSaying } from "./transcript/words-context";
import { thrownWords } from "../../../packages/world/src/index";

export type Heard =
  | { readonly kind: "line"; readonly text: string }
  | { readonly kind: "ended"; readonly ended: Ended };

export type Lines = { readonly id: number; readonly channel: unknown };

export type Shell = {
  readonly invoke: (
    command: string,
    args: Readonly<Record<string, unknown>>,
  ) => Promise<unknown>;
  readonly lines: (heard: (message: Heard) => void) => Lines;
};

export type Bindings = {
  readonly client: Client;
  readonly outside: OutsideSaying;
  readonly windows: BoardWindows;
  readonly reveal: Reveal;
  readonly notifier: AskNotifier;
};

export const shellBridge = (shell: Shell): Bridge => ({
  call: (name, body) =>
    shell.invoke("daemon_call", { name, body }).then(
      (called) => called as Bridged,
      (error: unknown): Bridged => ({
        kind: "refused",
        why: thrownWords(error),
      }),
    ),
  stream: (route, signal, seen) =>
    new Promise<Ended>((resolve) => {
      const lines = shell.lines((heard) =>
        heard.kind === "line" ? seen(heard.text) : resolve(heard.ended),
      );
      const started = shell
        .invoke("daemon_stream", { route, lines: lines.channel })
        .then(
          () => true,
          (error: unknown) => {
            resolve({
              kind: "refused",
              status: 0,
              body: JSON.stringify({
                error: { kind: "refused", why: thrownWords(error) },
              }),
            });
            return false;
          },
        );
      const stop = (): void =>
        void started.then((running) =>
          running
            ? shell.invoke("daemon_stream_stop", { stream: lines.id })
            : null,
        );
      if (signal.aborted) stop();
      else signal.addEventListener("abort", stop, { once: true });
    }),
});

const messageOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null && "message" in error
    ? error.message
    : error;

const refusalWords = (error: unknown): string => {
  const message = messageOf(error);
  return typeof message === "string" ? message : "";
};

const fileOpened = (shell: Shell, target: MachineFile): Promise<FileOpened> =>
  shell.invoke("open_machine_file", { target }).then(
    (): FileOpened => ({ kind: "opened" }),
    (error: unknown): FileOpened => ({
      kind: "refused",
      why: refusalWords(error),
    }),
  );

export const bindingsOf = (
  shell: Shell | null,
  browser: Bindings,
): Bindings => {
  if (shell === null) return browser;
  return {
    client: bridgeClient(shellBridge(shell)),
    outside: {
      open: (href, refused) =>
        void shell
          .invoke("open_outside", { href })
          .catch((error: unknown) => refused(thrownWords(error))),
      copy: browser.outside.copy,
      file: (target) => fileOpened(shell, target),
    },
    windows: {
      open: (tab, title) => {
        const { name, query } = boardWindowAddress(tab);
        return shell
          .invoke("own_window", {
            name,
            query,
            title,
            width: OWN_WINDOW_SIZE.width,
            height: OWN_WINDOW_SIZE.height,
          })
          .then(() => null, thrownWords);
      },
    },
    reveal: (path) =>
      shell.invoke("reveal_download", { path }).then(
        (): Revealed => ({ kind: "shown" }),
        (error: unknown): Revealed => ({
          kind: "told",
          notice: { words: thrownWords(error), tone: "error" },
        }),
      ),
    notifier: {
      notify: (note) =>
        shell
          .invoke("notify", { title: note.title, body: note.body })
          .then(() => undefined),
    },
  };
};
