import type { Call, Client } from "../../../../packages/client/src/index";
import {
  APPEARANCE_CHOICES,
  SettingId,
  type Appearance,
} from "../../../../packages/protocol/src/index";
import { appearanceHere, type Data } from "../../../../packages/view/src/index";
import { noticeOf, outcomeOf } from "../outcome";
import type { Place } from "../shell/tabs";

export type { Appearance };

export type Face = "light" | "dark";

export const APPEARANCE_SETTING = SettingId.spelled("appearance");

export const LAST_LOOK = "tend.look";

export type AppearanceKept = {
  readonly read: () => Promise<Appearance | null>;
  readonly write: (appearance: Appearance) => Promise<string | null>;
};

export type AppearanceEdge = AppearanceKept & {
  readonly machineDark: () => boolean;
  readonly onMachine: (changed: () => void) => void;
  readonly paint: (face: Face) => void;
  readonly remember: (appearance: Appearance) => void;
  readonly remembered: () => string | null;
  readonly turn: (change: () => void) => void;
};

/** Keeps the look on this device for the next start. Storage that is full or refused costs only that, never the start itself. */
export const lookKeptIn = (
  place: Place,
  said: (error: unknown) => void,
): Pick<AppearanceEdge, "remember" | "remembered"> => ({
  remember: (appearance) => {
    try {
      place.write(appearance);
    } catch (error) {
      said(error);
    }
  },
  remembered: () => {
    try {
      return place.read();
    } catch (error) {
      said(error);
      return null;
    }
  },
});

export type Appearances = {
  readonly chosen: () => Appearance;
  readonly face: () => Face;
  readonly choose: (appearance: Appearance) => Promise<string | null>;
  readonly watch: (changed: () => void) => () => void;
};

export type KeptAppearance = Appearances & {
  readonly heard: (data: Data) => void;
};

const appearanceIn = (value: unknown): Appearance | null =>
  APPEARANCE_CHOICES.find((appearance) => appearance === value) ?? null;

export const appearanceKept = (call: Call): AppearanceKept => ({
  read: async () => {
    const listed = outcomeOf(await call("settings.listHere", {}));
    if (listed.kind !== "answer") return null;
    return appearanceIn(
      listed.answer.find((one) => one.setting.id === APPEARANCE_SETTING)
        ?.setting.value,
    );
  },
  write: async (appearance) =>
    noticeOf(
      await call("settings.writeHere", {
        id: APPEARANCE_SETTING,
        path: [],
        value: appearance,
      }),
    ),
});

export const keptAppearance = async (
  edge: AppearanceEdge,
): Promise<KeptAppearance> => {
  const read = await edge.read();
  if (read !== null) edge.remember(read);
  let chosen = read ?? appearanceIn(edge.remembered()) ?? "system";
  const watchers = new Set<() => void>();
  let writing = 0;
  let landed: Promise<string | null> = Promise.resolve(null);
  const machine = (): Face => (edge.machineDark() ? "dark" : "light");
  const face = (): Face => (chosen === "system" ? machine() : chosen);
  const paint = (): void => edge.paint(face());
  const repaint = (): void =>
    edge.turn(() => {
      paint();
      watchers.forEach((changed) => changed());
    });
  const become = (appearance: Appearance): void => {
    chosen = appearance;
    edge.remember(appearance);
    repaint();
  };
  paint();
  edge.onMachine(() => {
    if (chosen === "system") repaint();
  });
  return {
    chosen: () => chosen,
    face,
    choose: async (appearance) => {
      const was = chosen;
      become(appearance);
      writing += 1;
      const written = landed.then(() => edge.write(appearance));
      landed = written;
      const refusal = await written;
      writing -= 1;
      if (refusal !== null && chosen === appearance) become(was);
      return refusal;
    },
    watch: (changed) => {
      watchers.add(changed);
      return () => {
        watchers.delete(changed);
      };
    },
    heard: (data) => {
      const kept = appearanceHere(data);
      if (writing === 0 && kept !== null && kept !== chosen) become(kept);
    },
  };
};

export const hearing = (
  client: Client,
  appearance: KeptAppearance,
): Client => ({
  ...client,
  data: (signal, seen) =>
    client.data(signal, (data) => {
      appearance.heard(data);
      seen(data);
    }),
});
