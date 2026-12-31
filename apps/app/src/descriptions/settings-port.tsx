import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  refusal,
  type Call,
  type Refused,
} from "../../../../packages/client/src/index";
import {
  tendJobId,
  type JobId,
  type Json,
  type MoveChoice,
  accountNamed,
  type ProgramName,
  type SettingId,
  type ComparedSettings,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { isPhoneJob } from "../../../../packages/protocol/src/phone";
import { homeOf, type Data } from "../../../../packages/view/src/index";
import { machineWords } from "../../../../packages/view/src/machines";
import { foldersOnMachine, type FoldersOn } from "../kit/folder-picker";
import { sensesFirst } from "../overlay/senses";
import type { OverlaySwitch } from "../overlay/switch";
import { machineSignInCalls, type MachineSignInCalls } from "../reach/sign-in";
import type { Appearances } from "../settings/appearance";
import { daemonCallsOf, type DaemonCalls } from "../settings/daemon-row";
import { machineWrites } from "../settings/machine-writes";
import { mcpProxyCalls, type McpProxyCalls } from "../settings/mcp-proxy";
import { homeHaikuCalls, type HomeHaikuCalls } from "../settings/home-on-haiku";
import { homeMovesOf, type HomeMoves } from "../settings/move-home";
import { outcomeOf } from "../outcome";
import {
  phoneCalls,
  type Copy,
  type PhoneCalls,
} from "../settings/phone-section";
import {
  askedChangeOf,
  type AskedChange,
  type AsksFirst,
} from "../settings/asked-change";
import {
  settingsReaders,
  settingsStore,
  type SettingsStore,
  type SecretCalls,
  type SettingsReaders,
} from "../settings/readers";
import { hostingOf, type ReadHosting } from "../settings/reviewers";
import {
  secretCallsOf,
  type ReadListing,
  type WriteSetting,
} from "../settings/use-declared";
import { yourFolderOn, type YourFolderPlace } from "../settings/your-folder";
import type { UpdateSnapshot, UpdatesPort } from "../updates/updates";
import { linksOf, type ReadLinks } from "../use-machine-links";
import { useAskedFirst, type CriticalPresses } from "./asked-first";
import { useLive } from "./live";
import { accountCalls, type AccountCalls } from "./parts/settings/accounts";
import { placeCallsOn, type PlaceCalls } from "./parts/settings/places";
import { usePresses } from "./presses";

export const THIS_PHONE = "this phone";

export const SETTINGS_GARDEN = "settings garden";

export type SectionKey = JobId | typeof THIS_PHONE | typeof SETTINGS_GARDEN;

export const GARDENS_SECTION: SectionKey = tendJobId("gardens");

export const keepersOf = (data: Data, phone: boolean) => {
  const home = homeOf(data);
  const jobs = new Map<SectionKey, TendyId>();
  let shared: TendyId | null = null;
  for (const { kept, machine, id } of data.tendies) {
    if (machine !== home?.machine) continue;
    if (kept.kind === "settings" && !phone) shared = id;
    if (kept.kind !== "job" || (phone && !isPhoneJob(kept.job))) continue;
    jobs.set(kept.job, id);
  }
  return {
    shared,
    at: (section: SectionKey): TendyId | null => jobs.get(section) ?? shared,
    marked: (section: SectionKey): TendyId | null =>
      section === SETTINGS_GARDEN ? shared : (jobs.get(section) ?? null),
  };
};

export type OpensAt =
  | { readonly kind: "top" }
  | {
      readonly kind: "section";
      readonly section: SectionKey;
      readonly topic?: string;
      readonly garden?: TendyId;
    }
  | { readonly kind: "garden"; readonly garden: TendyId };

export const AT_THE_TOP: OpensAt = { kind: "top" };

export const openingAt = (section: SectionKey): OpensAt => ({
  kind: "section",
  section,
});

export const sectionKeptBy = (
  data: Data,
  tendy: TendyId,
  phone: boolean,
):
  | { readonly opensAt: OpensAt; readonly keeper: TendyId }
  | "computer"
  | null => {
  const asker = data.tendies.find((item) => item.id === tendy);
  const owner =
    asker && asker.helping !== null
      ? data.tendies.find((item) => item.id === asker.parent)
      : asker;
  if (!owner || owner.kept.kind === "none") return null;
  const keepers = keepersOf(data, phone);
  if (owner.kept.kind === "job" && keepers.marked(owner.kept.job) === owner.id)
    return { opensAt: openingAt(owner.kept.job), keeper: owner.id };
  if (keepers.shared === owner.id)
    return { opensAt: AT_THE_TOP, keeper: owner.id };
  return phone ? "computer" : null;
};

export const gardenOpening = (garden: TendyId, home: TendyId): OpensAt =>
  garden === home ? AT_THE_TOP : { kind: "garden", garden };

export const openedFor = (opening: OpensAt): TendyId | null =>
  opening.kind === "garden" ? opening.garden : null;

export type MachineSettingsCalls = {
  readonly read: ReadListing;
  readonly write: WriteSetting;
};

export type SectionCalls = {
  readonly compare: (
    ids: readonly SettingId[],
  ) => Promise<readonly ComparedSettings[] | null>;
  readonly places: (here: string | null) => PlaceCalls;
  readonly secrets: SecretCalls;
  readonly hosting: ReadHosting;
  readonly links: ReadLinks;
  readonly daemon: DaemonCalls;
  readonly homeMoves: HomeMoves;
  readonly homeHaiku: HomeHaikuCalls;
  readonly settingsHere: MachineSettingsCalls;
  readonly settingsOn: (machine: string) => MachineSettingsCalls;
  readonly accounts: (machine: string) => AccountCalls;
  readonly phone: (machine: string, copy: Copy) => PhoneCalls;
  readonly mcpProxy: (machine: string) => McpProxyCalls;
  readonly yourFolder: (machine: string) => YourFolderPlace;
  readonly machineSignIn: (machine: string) => MachineSignInCalls;
  readonly folders: (machine: string, where: string) => FoldersOn;
  readonly listings: SettingsStore;
};

const placesFor = (call: Call): SectionCalls["places"] => {
  const places = new Map<string | null, PlaceCalls>();
  return (here) => {
    const found = places.get(here);
    if (found) return found;
    const made = placeCallsOn(call, here);
    places.set(here, made);
    return made;
  };
};

export const sectionCallsOf = (call: Call): SectionCalls => ({
  compare: async (ids) => {
    const read = outcomeOf(await call("settings.compare", { ids }));
    return read.kind === "answer" ? read.answer : null;
  },
  places: placesFor(call),
  secrets: secretCallsOf(call),
  hosting: hostingOf(call),
  links: linksOf(call),
  daemon: daemonCallsOf(call),
  homeMoves: homeMovesOf(call),
  homeHaiku: homeHaikuCalls(call),
  settingsHere: {
    read: () => call("settings.listHere", {}),
    write: (change) =>
      sensesFirst(call, () => machineWrites(call).here(change))(
        change.id,
        change.value,
      ),
  },
  settingsOn: (machine) => ({
    read: () => call("settings.listOn", { machine }),
    write: machineWrites(call).on(machine),
  }),
  accounts: (machine) => accountCalls(call, machine),
  phone: (machine, copy) => phoneCalls(call, machine, copy),
  mcpProxy: (machine) => mcpProxyCalls(call, machine),
  yourFolder: (machine) => yourFolderOn(call, machine),
  machineSignIn: (machine) => machineSignInCalls(call, machine),
  folders: (machine, where) => foldersOnMachine(call, machine, where),
  listings: settingsStore(),
});

const CANCELLED = "You pressed Cancel, so nothing changed.";

type Named = (machine: string) => string;

type Asking = <T>(
  change: () => Promise<AskedChange>,
  call: () => Promise<T>,
) => Promise<T | Refused>;

const askingOf =
  (asks: AsksFirst): Asking =>
  async (change, call) =>
    (await asks(change)) ? call() : refusal("cancelled", CANCELLED);

const shownOf = async (
  calls: AccountCalls,
  program: ProgramName,
): Promise<string> => {
  const listed = outcomeOf(await calls.list());
  return listed.kind === "answer"
    ? (listed.answer.find((one) => one.program === program)?.shown ?? program)
    : program;
};

const providerAccess = (place: string): string =>
  `gardens on ${place} can use this provider and may incur charges`;

const REVIEWER_MAY_GO =
  "Where Safety's reviewer has no other provider to run on, Safety turns off, and calls there run unchecked";

const askingAccounts = (
  calls: AccountCalls,
  asks: AsksFirst,
  place: () => string,
): AccountCalls => {
  const asking = askingOf(asks);
  const asked = <T,>(
    program: ProgramName,
    title: (shown: string, at: string) => string,
    call: () => Promise<T>,
  ) =>
    asking(
      async () => ({
        title: title(await shownOf(calls, program), place()),
        why: providerAccess(place()),
      }),
      call,
    );
  return {
    list: calls.list,
    providers: calls.providers,
    addKey: calls.addKey,
    add: (program, name) =>
      asked(
        program,
        (shown, at) => `Add ${name} to ${shown} on ${at}?`,
        () => calls.add(program, name),
      ),
    remove: async (program, name) => {
      const at = place();
      const go = await asks({
        title: `Remove ${name} from ${await shownOf(calls, program)} on ${at}?`,
        why: `gardens on ${at} will lose access to this provider. ${REVIEWER_MAY_GO}`,
        types: null,
      });
      return go ? calls.remove(program, name) : refusal("cancelled", CANCELLED);
    },
    retryable: calls.retryable,
    retry: (program, account, spent) =>
      asking(
        async () => ({
          title: `Retry ${accountNamed(account) ?? "the machine's sign-in"} for ${await shownOf(calls, program)} on ${place()}?`,
          why: "Tend will forget this saved limit. Waiting work may resume and incur charges. The provider can refuse it again.",
        }),
        () => calls.retry(program, account, spent),
      ),
    schedule: (program, name, reset) =>
      asked(
        program,
        (shown, at) =>
          reset === null
            ? `Stop resetting ${name} of ${shown} on ${at} daily?`
            : `Reset ${name} of ${shown} on ${at} daily at ${reset.at} ${reset.zone}?`,
        () => calls.schedule(program, name, reset),
      ),
    signIn: (program, account) =>
      asked(
        program,
        (shown, at) => `Sign in to ${shown} on ${at}?`,
        () => calls.signIn(program, account),
      ),
    finishSignIn: calls.finishSignIn,
    signInStatus: calls.signInStatus,
    cancelSignIn: calls.cancelSignIn,
  };
};

const settingAsked = async (
  on: MachineSettingsCalls,
  id: string,
  where: string,
  value: Json,
): Promise<AskedChange> => {
  const outcome = outcomeOf(await on.read());
  if (outcome.kind !== "answer")
    return {
      title: `Change ${id} in ${where}?`,
      why: outcome.why.replace(/\.$/, ""),
    };
  const listed = outcome.answer.find((one) => one.setting.id === id);
  return listed === undefined
    ? { title: `Change ${id} in ${where}?`, why: null }
    : askedChangeOf(listed, where, value);
};

const STOPPED_MOVE: Readonly<Record<Exclude<MoveChoice, "keep">, string>> = {
  ask: "Stop moving Home?",
  leave: "Leave Home where it moved?",
};

export const askingSections = (
  sections: SectionCalls,
  asks: AsksFirst,
  named: Named,
): SectionCalls => {
  const asking = askingOf(asks);
  return {
    compare: sections.compare,
    places: sections.places,
    secrets: sections.secrets,
    hosting: sections.hosting,
    links: sections.links,
    daemon: {
      report: sections.daemon.report,
      press: (machine, verb) =>
        verb === "stop" || verb === "forceStop"
          ? sections.daemon.press(machine, verb)
          : asking(
              async () => ({
                title: `${verb === "start" ? "Start" : "Restart"} ${named(machine)}'s daemon?`,
                why: `every garden on ${named(machine)} runs on this daemon`,
              }),
              () => sections.daemon.press(machine, verb),
            ),
    },
    homeMoves: {
      move: sections.homeMoves.move,
      stop: (choice) =>
        choice === "keep"
          ? sections.homeMoves.stop(choice)
          : asking(
              async () => ({
                title: STOPPED_MOVE[choice],
                why: "Home holds every garden",
              }),
              () => sections.homeMoves.stop(choice),
            ),
    },
    homeHaiku: sections.homeHaiku,
    settingsHere: sections.settingsHere,
    settingsOn: sections.settingsOn,
    accounts: (machine) =>
      askingAccounts(sections.accounts(machine), asks, () => named(machine)),
    phone: (machine, copy) => {
      const calls = sections.phone(machine, copy);
      return {
        state: calls.state,
        write: (id, value) =>
          asking(
            () =>
              settingAsked(
                sections.settingsOn(machine),
                id,
                named(machine),
                value,
              ),
            () => calls.write(id, value),
          ),
        pair: () =>
          asking(
            async () => ({
              title: `Pair a phone with ${named(machine)}?`,
              why: "a paired phone reaches your Tendies",
            }),
            calls.pair,
          ),
        revoke: calls.revoke,
        rekey: calls.rekey,
        copy: calls.copy,
      };
    },
    mcpProxy: (machine) => {
      const calls = sections.mcpProxy(machine);
      const asked = <T,>(title: string, call: () => Promise<T>) =>
        asking(
          async () => ({
            title,
            why: `every Tendy on ${named(machine)} reaches the server as you`,
          }),
          call,
        );
      return {
        machine: calls.machine,
        list: calls.list,
        tools: calls.tools,
        begin: (server, start) =>
          asked(`Sign in to ${server} on ${named(machine)}?`, () =>
            calls.begin(server, start),
          ),
        complete: calls.complete,
        signOut: (server) =>
          asked(`Sign out of ${server} on ${named(machine)}?`, () =>
            calls.signOut(server),
          ),
        keep: (server, secret, expected) =>
          asked(
            `Keep the client secret of ${server} on ${named(machine)}?`,
            () => calls.keep(server, secret, expected),
          ),
      };
    },
    yourFolder: sections.yourFolder,
    machineSignIn: (machine) => {
      const calls = sections.machineSignIn(machine);
      return {
        begin: () =>
          asking(
            async () => ({
              title: `Sign in to ${named(machine)}?`,
              why: `it lets Tend reach and run on ${named(machine)}`,
            }),
            calls.begin,
          ),
        finish: calls.finish,
        status: calls.status,
        cancel: calls.cancel,
        underWay: calls.underWay,
      };
    },
    folders: sections.folders,
    listings: sections.listings,
  };
};

const UPDATE_ASKED = {
  install: "Refresh Tend to use the new version?",
  switchNow: "Switch Tend to the new build now?",
  retry: "Check for a newer Tend?",
} as const;

const RESTARTS_EVERY_GARDEN = "Tend restarts for every garden on this machine";

export const askingUpdates = (
  port: UpdatesPort,
  asks: AsksFirst,
): UpdatesPort => {
  const asked = async (
    title: string,
    call: () => Promise<UpdateSnapshot>,
    why: string,
  ): Promise<UpdateSnapshot> =>
    (await asks(async () => ({ title, why }))) ? call() : port.state();
  return {
    state: port.state,
    cancel: () =>
      asked(
        "Cancel the pending update?",
        port.cancel,
        "Tend keeps running the current version",
      ),
    install: (token) =>
      asked(
        UPDATE_ASKED.install,
        () => port.install(token),
        RESTARTS_EVERY_GARDEN,
      ),
    switchNow: () =>
      asked(UPDATE_ASKED.switchNow, port.switchNow, RESTARTS_EVERY_GARDEN),
    retry: () =>
      asked(
        UPDATE_ASKED.retry,
        port.retry,
        "Tend downloads and prepares a newer build, and, if your folder needs the new SDK, can start an agent that edits it; nothing restarts until someone presses Refresh",
      ),
    choose: (offers) =>
      asked(
        offers === "candidates"
          ? "Offer candidates on this computer too?"
          : "Offer only released versions on this computer?",
        () => port.choose(offers),
        offers === "candidates"
          ? "Candidates are new builds still being tested"
          : "A downloaded candidate is dropped, and Tend keeps the version it runs",
      ),
    subscribe: port.subscribe,
    builds: port.builds,
    restart: port.restart,
  };
};

export type Keepers =
  | {
      readonly kind: "seated";
      readonly shown: (keeper: TendyId) => () => void;
    }
  | { readonly kind: "none" };

export const NO_KEEPERS: Keepers = { kind: "none" };

export type SettingsPort =
  | { readonly kind: "none" }
  | {
      readonly kind: "open";
      readonly sections: SectionCalls;
      readonly layout?: "topics";
      readonly appearance: Appearances;
      readonly updates: UpdatesPort | null;
      readonly overlay: OverlaySwitch | null;
      readonly opensAt: OpensAt;
      readonly lands: SettingId | null;
      readonly asked: number;
      readonly onShown: (shown: OpensAt) => void;
      readonly garden: TendyId | null;
      readonly critical: CriticalPresses;
      readonly keepers: Keepers;
    };

export const NO_SETTINGS: SettingsPort = { kind: "none" };

const SettingsGiven = createContext<SettingsPort | null>(null);

const ReadersGiven = createContext<SettingsReaders | null>(null);

export function SettingsHere({
  settings,
  children,
}: {
  readonly settings: SettingsPort;
  readonly children: ReactNode;
}) {
  const { ask } = usePresses();
  const asking = useRef(ask);
  asking.current = ask;
  const first = useAskedFirst(
    settings.kind === "open" ? settings.critical : "writes at once",
  );
  const [unread] = useState(settingsStore);
  const listings =
    settings.kind === "open" ? settings.sections.listings : unread;
  const readers = useMemo(
    () => settingsReaders(listings, () => asking.current, first.asks),
    [listings, first.asks],
  );
  const { data } = useLive();
  const here = useRef<string | null>(null);
  here.current =
    data.machines.find((one) => one.kind === "here")?.machine ?? null;
  const [named] = useState<Named>(
    () => (machine: string) =>
      machine === here.current ? "this machine" : machineWords(machine),
  );
  const sections = settings.kind === "open" ? settings.sections : null;
  const updates = settings.kind === "open" ? settings.updates : null;
  const asked = useMemo(
    () => ({
      sections:
        sections === null ? null : askingSections(sections, first.asks, named),
      updates: updates === null ? null : askingUpdates(updates, first.asks),
    }),
    [sections, updates, first.asks, named],
  );
  const given: SettingsPort =
    settings.kind === "none" || asked.sections === null
      ? settings
      : { ...settings, sections: asked.sections, updates: asked.updates };
  return (
    <SettingsGiven.Provider value={given}>
      <ReadersGiven.Provider value={readers}>
        {children}
        {first.asking}
      </ReadersGiven.Provider>
    </SettingsGiven.Provider>
  );
}

export const useSettingsPort = (): SettingsPort => {
  const settings = useContext(SettingsGiven);
  if (settings === null)
    throw new Error("Where Tend's settings open is handed in with the ports.");
  return settings;
};

export const useReadersHere = (): SettingsReaders | null =>
  useContext(ReadersGiven);

export const NO_READERS =
  "A garden's settings are read through the readers handed in with the settings port.";

export const useSettingsReaders = (): SettingsReaders => {
  const readers = useReadersHere();
  if (readers === null) throw new Error(NO_READERS);
  return readers;
};
