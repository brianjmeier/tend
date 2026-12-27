import { thrownWords } from "../../../../packages/world/src/index";
import type { Place } from "../shell/tabs";
import type { AskNotifier } from "./alerts";

const STANDS = ["allowed", "asking", "blocked"] as const;

/** Whether macOS shows Tend's notifications, or its question about them is still open. */
export type NotesStand = (typeof STANDS)[number];

export type SystemNotes = {
  readonly stand: () => NotesStand | null;
  /** macOS blocked a note, and the person has not been told on this device. */
  readonly untold: () => boolean;
  readonly refused: () => string | null;
  readonly look: () => Promise<void>;
  readonly openSettings: () => Promise<void>;
  readonly told: () => void;
  readonly watch: (changed: () => void) => () => void;
};

type Invoke = (
  command: string,
  args: Readonly<Record<string, unknown>>,
) => Promise<unknown>;

const standOf = (answer: unknown): NotesStand => {
  const stand = STANDS.find((one) => one === answer);
  if (stand === undefined)
    throw new Error(
      `the window said notifications stand at ${JSON.stringify(answer)}`,
    );
  return stand;
};

export const systemNotesOf = (
  invoke: Invoke,
  kept: Place,
  said: (why: string, error: unknown) => void,
): SystemNotes & { readonly over: (notifier: AskNotifier) => AskNotifier } => {
  const watching = new Set<() => void>();
  let stand: NotesStand | null = null;
  let untold = false;
  let refused: string | null = null;
  const changed = (): void => watching.forEach((heard) => heard());
  const look = async (): Promise<void> => {
    try {
      stand = standOf(await invoke("notifications_stand", {}));
      if (stand === "allowed") untold = false;
    } catch (error) {
      stand = null;
      said("Could not read whether macOS allows notifications", error);
    }
    changed();
  };
  const told = (): void => {
    untold = false;
    try {
      kept.write("told");
    } catch (error) {
      said("Could not keep that macOS blocking notifications was told", error);
    }
    changed();
  };
  return {
    stand: () => stand,
    untold: () => untold,
    refused: () => refused,
    look,
    told,
    openSettings: async () => {
      refused = await invoke("notifications_settings", {}).then(
        () => null,
        thrownWords,
      );
      changed();
    },
    watch: (heard) => {
      watching.add(heard);
      return () => watching.delete(heard);
    },
    over: (notifier) => ({
      notify: async (note) => {
        try {
          await notifier.notify(note);
        } catch (error) {
          await look();
          if (stand === "blocked" && kept.read() === null) {
            untold = true;
            changed();
          }
          throw error;
        }
      },
    }),
  };
};
