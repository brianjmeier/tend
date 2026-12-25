import type {
  Appearance,
  AppearanceEdge,
  Appearances,
  Face,
} from "../src/settings/appearance";

export type FakeAppearanceEdge = AppearanceEdge & {
  readonly stored: () => Appearance | null;
  readonly painted: () => readonly Face[];
  readonly remembered: () => Appearance | null;
  readonly turned: () => readonly Face[];
  readonly machineTurns: (dark: boolean) => void;
};

export type KeptBy =
  | {
      readonly kind: "daemon";
      readonly holds: Appearance | null;
      readonly refuses: string | null;
    }
  | { readonly kind: "unreachable" };

export const fakeAppearanceEdge = (
  kept: KeptBy,
  machineDark: boolean,
): FakeAppearanceEdge => {
  let stored = kept.kind === "daemon" ? kept.holds : null;
  let dark = machineDark;
  let remembered: Appearance | null = null;
  const painted: Face[] = [];
  const turned: Face[] = [];
  let turning = false;
  const machine: (() => void)[] = [];
  return {
    read: async () => (kept.kind === "daemon" ? stored : null),
    write: async (appearance) => {
      if (kept.kind === "unreachable") return "The daemon is not reachable.";
      if (kept.refuses !== null) return kept.refuses;
      stored = appearance;
      return null;
    },
    machineDark: () => dark,
    onMachine: (changed) => void machine.push(changed),
    paint: (face) => {
      painted.push(face);
      if (turning) turned.push(face);
    },
    remember: (appearance) => {
      remembered = appearance;
    },
    turn: (change) => {
      turning = true;
      change();
      turning = false;
    },
    stored: () => stored,
    painted: () => painted,
    remembered: () => remembered,
    turned: () => turned,
    machineTurns: (next) => {
      dark = next;
      machine.forEach((changed) => changed());
    },
  };
};

export const DAEMON_HOLDS_NOTHING: KeptBy = {
  kind: "daemon",
  holds: null,
  refuses: null,
};

export const RESTING_APPEARANCE: Appearances = {
  chosen: () => "system",
  face: () => "light",
  choose: async () => null,
  watch: () => () => {},
};
