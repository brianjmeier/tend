import { thrownWords } from "../../../../packages/world/src/index";
import type { Place } from "../shell/tabs";
import type { ShellCommands } from "../updates/updates";
import type { AskNotifier } from "./alerts";

export const NOTES_ANSWERED_EVENT = "tend://notifications-answered";

const STANDS = ["allowed", "asking", "blocked"] as const;

/** Whether macOS shows Tend's notifications, or its question about them is still open. */
export type NotesStand = (typeof STANDS)[number];

export type SystemNotes = {
  readonly stand: () => NotesStand | null;
  /** macOS blocked a note, and the person has not been told on this device. */
  readonly untold: () => boolean;
  readonly refused: () => string | null;
  readonly openSettings: () => Promise<void>;
  readonly told: () => void;
  readonly watch: (changed: () => void) => () => void;
};

/** What the window alone does with them: follows how macOS stands, and hears of a note it blocked. */
export type FollowedNotes = SystemNotes & {
  readonly follow: (onShown: (shown: () => void) => () => void) => () => void;
  readonly over: (notifier: AskNotifier) => AskNotifier;
};

const standOf = (answer: unknown): NotesStand => {
  const stand = STANDS.find((one) => one === answer);
  if (stand === undefined)
    throw new Error(
      `the window said notifications stand at ${JSON.stringify(answer)}`,
    );
  return stand;
};

export const systemNotesOf = (
  shell: ShellCommands,
  kept: Place,
  said: (why: string, error: unknown) => void,
): FollowedNotes => {
  const watching = new Set<() => void>();
  let stand: NotesStand | null = null;
  let untold = false;
  let toldHere = false;
  let refused: string | null = null;
  let looks = 0;
  const changed = (): void => watching.forEach((heard) => heard());
  const look = async (): Promise<NotesStand | null> => {
    const mine = ++looks;
    const seen = await shell
      .invoke("notifications_stand", {})
      .then(standOf)
      .catch((error: unknown) => {
        said("Could not read whether macOS allows notifications", error);
        return null;
      });
    if (mine !== looks) return seen;
    stand = seen;
    if (seen === "allowed") untold = false;
    changed();
    return seen;
  };
  const toldBefore = (): boolean => {
    if (toldHere) return true;
    try {
      return kept.read() !== null;
    } catch (error) {
      said("Could not read whether blocked notifications were told", error);
      return false;
    }
  };
  const told = (): void => {
    untold = false;
    toldHere = true;
    try {
      kept.write("told");
    } catch (error) {
      said("Could not keep that blocked notifications were told", error);
    }
    changed();
  };
  return {
    stand: () => stand,
    untold: () => untold,
    refused: () => refused,
    told,
    openSettings: async () => {
      refused = await shell
        .invoke("notifications_settings", {})
        .then(() => null, thrownWords);
      if (refused === null && untold) told();
      else changed();
    },
    watch: (heard) => {
      watching.add(heard);
      return () => watching.delete(heard);
    },
    follow: (onShown) => {
      const again = (): void => void look();
      const hearing = shell.listen(NOTES_ANSWERED_EVENT, again);
      // Looked at once heard, so an answer in between is not missed.
      void hearing.then(again, (error: unknown) => {
        said("Could not hear when macOS is answered", error);
        again();
      });
      const unseen = onShown(again);
      return () => {
        unseen();
        void hearing.then(
          (release) => release(),
          () => {},
        );
      };
    },
    over: (notifier) => ({
      notify: async (note) => {
        try {
          await notifier.notify(note);
        } catch (error) {
          if (
            (await look()) === "blocked" &&
            stand !== "allowed" &&
            !toldBefore()
          ) {
            untold = true;
            refused = null;
            changed();
          }
          throw error;
        }
      },
    }),
  };
};
