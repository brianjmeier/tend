import { connectedProgram, providerReply } from "./providers";
import "./dom";
import { WINDOW_REACH, type GardenReach } from "../src/kit/offered";
import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import {
  answered,
  fakeClient,
  type Scene,
  type Script,
} from "../../../packages/client/src/fake";
import { lines } from "../../../packages/kit/src/part";
import type { Client } from "../../../packages/client/src/index";
import {
  NO_NOTE_FACTS,
  HOLDS_NOTHING,
  RoleId,
  TendyId,
} from "../../../packages/protocol/src/index";
import type { Data, Tendy } from "../../../packages/view/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../packages/view/src/fake";
import { manualClock, seqIds } from "../../../packages/world/src/fake";
import type { Every } from "../src/conversation/transcript";
import type { Outside } from "../src/transcript/markdown";
import { GardenApp, HOME_OPENING } from "../src/garden-app";
import { openingOf, type Opening } from "../src/shell/tabs";
import type { Platform } from "../src/shell/keys";
import { frame, openMenu } from "./dom";
import { RESTING_APPEARANCE } from "./appearance";
import { DESK_SCREENS, MAC } from "./screens";
import { answersBodies } from "./pages";
import { fakeScroll } from "./scroll";
import { pickingNothing } from "./files";
import { revealInBrowser } from "../src/files/downloads";
import { NO_ALERTS } from "../src/asks/alerts";
import {
  paletteHistoryOf,
  withRun,
  type PaletteRunRecord,
} from "../../../packages/view/src/palette-history";
import { startingBoard } from "../../../packages/protocol/test-support/garden-boards";
import { fakeVisibility } from "./visibility";
import { memoryNotes } from "./starts";
import { bubblesFolded } from "./descriptions/ports";
import { fakeStored } from "../src/stored/fake";
import type { UpdatesPort } from "../src/updates/updates";
import type { Turn } from "../src/settings/face-turn";

export const body = () => within(document.body);
export const outSeen = async () => {
  const out = await waitFor(
    () =>
      document.querySelector<HTMLElement>("[data-new-home]") ??
      Promise.reject(new Error("no out screen")),
  );
  return {
    out: out.dataset.homeOut,
    newHome: out.dataset.newHome,
    rows: [...out.querySelectorAll<HTMLElement>("[data-out-row]")].map(
      (row) => [row.dataset.outRow, row.dataset.stage],
    ),
  };
};
export const JUNIPER = TendyId.spelled("t-juniper");
export const MOSS = TendyId.spelled("t-moss");
export const DUSK_OTTER = TendyId.spelled("t-dusk-otter");
export const SPROUT = TendyId.spelled("t-sprout");
export const REED = TendyId.spelled("t-reed");
export const WREN = TendyId.spelled("t-tidal-wren");
export type Ticks = {
  readonly every: Every;
  readonly tick: (ms: number) => void;
};
export const manualEvery = (): Ticks => {
  const acts = new Set<{ readonly ms: number; readonly act: () => void }>();
  return {
    every: (ms, act) => {
      const entry = { ms, act };
      acts.add(entry);
      return () => acts.delete(entry);
    },
    tick: (ms) =>
      [...acts]
        .filter((entry) => entry.ms === ms)
        .forEach((entry) => entry.act()),
  };
};
export const sprout: Tendy = {
  id: SPROUT,
  name: "sprout",
  role: RoleId.spelled("builder"),
  parent: MOSS,
  machine: "local",
  helping: null,
  kept: { kind: "none" },
  state: { kind: "idle" },
  line: "",
  standing: { kind: "none" },
  startedAt: "2026-11-11T11:30:00.000Z",
  activeAt: "2026-11-11T11:30:00.000Z",
  board: startingBoard("garden"),
  troubles: [],
  components: [],
  holds: HOLDS_NOTHING,
  readings: [],
  knownBy: [],
  notes: NO_NOTE_FACTS,
};
export const HOME_PROPOSAL = "p-home-1";
export const homeProposing = (): Data => {
  const data = fixture();
  const proposal = {
    id: HOME_PROPOSAL,
    edit: { kind: "remove", region: "databases" },
    by: { kind: "person" },
    at: "2026-11-11T11:10:00.000Z",
  } as const;
  return {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.id === JUNIPER
        ? { ...tendy, board: { ...tendy.board, proposals: [proposal] } }
        : tendy,
    ),
  };
};
export const NO_TRANSCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
};
export const OWN_ASKS = lines(
  'root = Stack("stack", [asks])',
  'asks = Asks("own")',
);
export const describedAs = (
  data: Data,
  tendy: TendyId,
  text: string,
): Data => ({
  ...data,
  descriptions: data.descriptions.map((one) =>
    one.tendy === tendy ? { ...one, text } : one,
  ),
});
export const NARROW_PANE = 390;
export const mounted = (scene: Partial<Scene>) =>
  mountedOn(scene, HOME_OPENING, { runs: [] });
export const mountedWide = (scene: Partial<Scene>) => {
  const mount = mounted(scene);
  mount.scroll.wide = MAC.width;
  return mount;
};
export const mountedIn = (tendy: TendyId, scene: Partial<Scene>) =>
  mountedOn(
    scene,
    openingOf([{ kind: "tendy", tendy }], { kind: "tendy", tendy }),
    { runs: [] },
  );
export const narrowIn = (tendy: TendyId, scene: Partial<Scene>) => {
  const mount = mountedIn(tendy, scene);
  mount.scroll.wide = NARROW_PANE;
  act(() => mount.scroll.resize());
  return mount;
};
export type KeptRuns = { runs: readonly PaletteRunRecord[] };
export const paletteKept = (kept: KeptRuns, now: () => number): Script => ({
  "palette.history": () => answered(paletteHistoryOf(kept.runs)),
  "palette.record": (run) => {
    kept.runs = withRun(kept.runs, { ...run, at: now() });
    return answered({ recorded: run.row });
  },
});
export const TURNS_AT_ONCE: Turn = (change) => Promise.resolve(change());
export const NOWHERE_OUTSIDE: Outside = {
  open: () => {},
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
};
export const mountedOn = (
  scene: Partial<Scene>,
  opening: Opening,
  kept: KeptRuns,
) =>
  mountedWith(
    scene,
    opening,
    kept,
    null,
    "other",
    WINDOW_REACH,
    NOWHERE_OUTSIDE,
  );
export const mountedWith = (
  scene: Partial<Scene>,
  opening: Opening,
  kept: KeptRuns,
  updates: UpdatesPort | null,
  platform: Platform,
  reach: GardenReach,
  outside: Outside,
  turn: Turn = TURNS_AT_ONCE,
  connect: (client: Client, clock: ReturnType<typeof manualClock>) => Client = (
    client,
  ) => client,
) => {
  const clock = manualClock(FIXTURE_NOW);
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [fixture()],
    ...scene,
    script: {
      ...paletteKept(kept, clock.now),
      ...(scene.script ?? NO_TRANSCRIPT),
    },
  });
  const ticks = manualEvery();
  const scroll = fakeScroll();
  scroll.isNearView = () => false;
  const stashed = new Map<string, string>();
  const stored = fakeStored();
  const view = render(
    <GardenApp
      practice={null}
      stashes={(key) => ({
        read: () => stashed.get(key) ?? bubblesFolded(key).read(),
        write: (text) => void stashed.set(key, text),
      })}
      stored={stored}
      starts={memoryNotes().notes}
      client={connect(client, clock)}
      clock={clock}
      every={ticks.every}
      opening={opening}
      viewer={{ timeZone: "UTC", locale: "en-US" }}
      outside={outside}
      leaves={{ random: () => 0, still: () => false }}
      turn={turn}
      appearance={RESTING_APPEARANCE}
      ids={seqIds()}
      scroll={scroll}
      visibility={fakeVisibility()}
      files={pickingNothing}
      reveal={revealInBrowser}
      alerts={NO_ALERTS}
      updates={updates}
      overlay={null}
      screens={DESK_SCREENS}
      reach={reach}
      platform={platform}
    />,
  );
  return { view, client, clock, ticks, scroll, stored, stashed };
};
export const sideTree = (): HTMLElement =>
  within(body().getByRole("navigation", { name: "Gardens" })).getByRole(
    "tree",
    { name: "Gardens" },
  );
export const canvas = (): HTMLElement =>
  document.querySelector('[data-page-part="canvas"]') as HTMLElement;
export const askIn = (id: string): HTMLElement =>
  document.querySelector(
    `[data-conversation-asks] [data-ask="${id}"]`,
  ) as HTMLElement;
export const talkedTo = async (id: TendyId) => {
  fireEvent.click(
    await waitFor(() =>
      body().getByRole("button", { name: `Say something to ${nameOf(id)}` }),
    ),
  );
};
export const cardSaid = (id: TendyId): readonly string[] =>
  Array.from(
    body()
      .queryByRole("heading", { name: nameOf(id), level: 3 })
      ?.closest("article")
      ?.querySelectorAll("[data-plot-status] > span") ?? [],
    (fact) => fact.textContent!.trim(),
  );
export const ageOn = (id: TendyId): string =>
  cardSaid(id).find((one) => /^\d+[smhdw]$/.test(one))!;
export const heardOn = (id: TendyId): string | null =>
  cardSaid(id).find((one) => one.startsWith("last heard")) ?? null;
export const startedWhenActive = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((one) => ({ ...one, startedAt: one.activeAt })),
});
export const selected = (): string =>
  document.querySelector("[data-pane-focused]")?.getAttribute("aria-label") ??
  document
    .querySelector('[role="tab"][aria-selected="true"]')!
    .textContent!.trim();
export const talk = (): HTMLElement => {
  const folded = document.querySelector<HTMLElement>(
    '[data-tendy-press][aria-expanded="false"]',
  );
  if (folded !== null) fireEvent.click(folded);
  return document.querySelector<HTMLElement>("[data-bubble]")!;
};
export const startTendy = (): boolean =>
  fireEvent.keyDown(document.body, { key: "n", ctrlKey: true });
export const clicked = async (press: HTMLElement) =>
  act(async () => void fireEvent.click(press));
export const tend = async (): Promise<void> =>
  act(
    async () =>
      void fireEvent.keyDown(
        document.querySelector("[data-shell-body]") ?? document.body,
        { key: "t" },
      ),
  );
export const nameOf = (id: TendyId): string =>
  fixture().tendies.find((one) => one.id === id)!.name;
export const gardenLine = (id: TendyId): HTMLElement =>
  (body()
    .getAllByRole("tree", { name: "Gardens" })
    .reverse()
    .map((tree) =>
      within(tree).queryByRole("treeitem", {
        name: new RegExp(`^${nameOf(id)}`),
      }),
    )
    .find((line) => line !== null) ?? null) as HTMLElement;
export const headed = (words: string): HTMLElement =>
  body()
    .getByRole("heading", { name: words, level: 3 })
    .closest("section") as HTMLElement;
export const proposals = (): HTMLElement =>
  document.querySelector("[data-proposals-part]") as HTMLElement;
export const strip = (): HTMLElement | null =>
  document.querySelector("[data-board-refusal]");
export const lostLine = (): HTMLElement | null =>
  document.querySelector("[data-board-lost]");
export const waited = (clock: ReturnType<typeof manualClock>, ms: number) =>
  act(async () => clock.advance(ms));
export const callsTo = (
  client: ReturnType<typeof fakeClient>,
  name: string,
): readonly unknown[] =>
  client.calls.filter((call) => call.name === name).map((call) => call.input);
export const menuOf = async (line: HTMLElement, verb: string) => {
  await act(async () => {
    openMenu(within(line).getByRole("button", { name: /^More: / }));
    await frame();
  });
  await act(async () => {
    fireEvent.click(body().getByRole("menuitem", { name: verb }));
    await frame();
  });
};
