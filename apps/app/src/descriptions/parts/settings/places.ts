import {
  refusal,
  type Call,
} from "../../../../../../packages/client/src/index";
import {
  DIALING_MACHINE,
  SAFETY_REVIEWER,
  type Picked,
  type RoleId,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import {
  HOME_NAME,
  type Choice,
} from "../../../../../../packages/view/src/index";
import { reviewerLadders } from "../../../../../../packages/view/src/safety-setup";
import {
  foldersOfGarden,
  FOLDERS_NOWHERE,
  type FolderPlace,
} from "../../../kit/folder-picker";
import type { PickerHost, Picks } from "../../../kit/route-picker";
import { outcomeOf, pickerHostOf, readPicks } from "../../../outcome";
import type { ReadCarried } from "../../../settings/carrying";
import type { Garden } from "../../../settings/gardens";
import type { GardenRowAt, ReadHomeRules } from "../../../settings/row-at";
import {
  retainPicks,
  type ReadMachinePicks,
} from "../../../settings/machine-picks";
import { askedChangeOf } from "../../../settings/asked-change";
import { ownOf } from "../../../settings/edits";
import type { GardenAt, SettingsReaders } from "../../../settings/readers";
import type { StartsRead } from "../../../settings/safety-row";
import type { ReadStarts } from "../../../settings/starting";
import type { ReadHosts } from "../../../settings/use-hosts";
import type { ViewerClock } from "../../../transcript/turn-time";
import { hostsOf, programsOn } from "../../../use-set-up";
import type { ProgramsRead } from "../../../../../../packages/view/src/set-up";
import type { Stashes } from "../../../composer/stash";

export type PlaceCalls = {
  readonly picker: PickerHost;
  readonly hosts: ReadHosts;
  readonly programsOn: (machine: string) => Promise<ProgramsRead>;
  readonly readCarried: ReadCarried;
  readonly readStarts: ReadStarts;
  readonly readHomeRules: ReadHomeRules;
  readonly readPicks: (garden: TendyId) => ReadMachinePicks;
  readonly served: (garden: TendyId) => Promise<Picks>;
  readonly startsOn: (garden: TendyId, machine: string) => Promise<StartsRead>;
  readonly folders: (garden: TendyId, machine: string) => FolderPlace;
};

const NOT_HERE: Picks = {
  kind: "refused",
  why: "This window is not on a machine, so whether a reviewer can start cannot be read here.",
};

export const placeCallsOn = (call: Call, here: string | null): PlaceCalls => {
  const picks = new Map<TendyId, ReadMachinePicks>();
  return {
    picker: pickerHostOf(call),
    hosts: () => hostsOf(call),
    programsOn: (machine) => programsOn(call, machine),
    readCarried: (garden) => call("tendies.carried", { tendy: garden }),
    readStarts: (garden) => call("tendies.starts", { tendy: garden }),
    readHomeRules: async () => {
      const listed = outcomeOf(
        here === DIALING_MACHINE
          ? await call("settings.listHere", {})
          : await call("settings.listOn", { machine: DIALING_MACHINE }),
      );
      if (listed.kind !== "answer") return "not known";
      return listed.answer.some((one) => one.passes !== null)
        ? "only refuse"
        : "count";
    },
    readPicks: (garden) => {
      const made =
        picks.get(garden) ??
        retainPicks((machine) =>
          readPicks(call, { kind: "garden", garden, machine }),
        );
      picks.set(garden, made);
      return made;
    },
    served: async (garden) =>
      here === null
        ? NOT_HERE
        : readPicks(call, {
            kind: "start",
            parent: garden,
            role: SAFETY_REVIEWER,
            machine: here,
          }),
    startsOn: async (garden, machine) => {
      const outcome = outcomeOf(
        await call("models.startsOn", {
          parent: garden,
          role: SAFETY_REVIEWER,
          machine,
        }),
      );
      if (outcome.kind === "answer")
        return { kind: "read", starts: outcome.answer };
      return outcome.kind === "refused" && outcome.cause !== "unreachable"
        ? { kind: "refused", why: outcome.why }
        : { kind: "unheard" };
    },
    folders: (garden, machine) => foldersOfGarden(call, garden, machine),
  };
};

const NOWHERE = "Settings drawn here read only the garden's own rows.";

const PICKS_NOWHERE: Picks = { kind: "refused", why: NOWHERE };

const readNowhere: ReadMachinePicks = async () => PICKS_NOWHERE;

export const PLACE_CALLS_NONE: PlaceCalls = {
  picker: {
    recents: { read: async () => [], note: () => {} },
    askAgain: async () => ({ picks: PICKS_NOWHERE, notice: NOWHERE }),
  },
  hosts: async () => ({ kind: "refused", why: NOWHERE }),
  programsOn: async () => ({ kind: "refused", why: NOWHERE }),
  readCarried: async () => refusal("invalid", NOWHERE),
  readStarts: async () => refusal("invalid", NOWHERE),
  readHomeRules: async () => "not known",
  readPicks: () => readNowhere,
  served: async () => PICKS_NOWHERE,
  startsOn: async () => ({ kind: "read", starts: { kind: "unserved" } }),
  folders: () => FOLDERS_NOWHERE,
};

export type PlaceFacts = {
  readonly home: TendyId;
  readonly homeOn: string;
  /** The gardens the lists here offer. */
  readonly gardens: readonly Garden[];
  /** Every garden, so one no list offers can still be opened, named and set. */
  readonly known: readonly Garden[];
  readonly secrets: string;
  readonly satAt: string;
  readonly machines: readonly Choice<string>[];
  readonly roles: readonly Choice<RoleId>[];
  readonly mapRoles: readonly Choice<RoleId>[];
  readonly now: number;
  readonly viewer: ViewerClock;
};

export type GardenPlaces = {
  readonly home: TendyId;
  readonly atOf: (garden: TendyId) => GardenAt;
  readonly rowAtOf: (garden: TendyId) => GardenRowAt;
};

export const gardenPlaces = (
  calls: PlaceCalls,
  facts: PlaceFacts,
  readers: SettingsReaders,
  stashes: Stashes,
): GardenPlaces => {
  const byId = new Map<TendyId, Garden>();
  for (const garden of facts.known)
    if (!byId.has(garden.id)) byId.set(garden.id, garden);
  const choicesOf = (gardens: readonly Garden[]) => [
    { value: facts.home, label: HOME_NAME },
    ...gardens.map((garden) => ({ value: garden.id, label: garden.name })),
  ];
  const choices = choicesOf(facts.gardens);
  const known = choicesOf(facts.known);
  const nameOf = (at: TendyId): string =>
    at === facts.home ? HOME_NAME : (byId.get(at)?.name ?? at);
  const atOf = (garden: TendyId): GardenAt => ({
    id: garden,
    name: nameOf(garden),
    home: garden === facts.home,
    around: byId.get(garden)?.around ?? [garden],
  });
  const keep = async (picked: Picked): Promise<string | null> => {
    const listing = readers.store.held(facts.home).listing;
    const ladders =
      listing.kind === "read"
        ? listing.listed.find((one) => one.setting.control.kind === "fallbacks")
        : undefined;
    if (ladders === undefined) return null;
    const next = reviewerLadders(ladders.setting.value, picked);
    if (
      !(await readers.asks(async () => askedChangeOf(ladders, HOME_NAME, next)))
    )
      return null;
    const told = await readers.store.save(
      readers.sourceOf(atOf(facts.home)),
      ladders.setting,
      next,
      null,
      { value: ownOf(ladders), edit: null },
    );
    return told?.words ?? null;
  };
  const rowAtOf = (garden: TendyId): GardenRowAt => {
    const home = garden === facts.home;
    const machine = home
      ? facts.homeOn
      : (byId.get(garden)?.machine ?? facts.homeOn);
    return {
      here: { kind: "chosen", at: garden },
      name: nameOf(garden),
      marks: home ? "home" : "garden",
      drawn: { kind: "live" },
      nameOf,
      facts: {
        machines: facts.machines,
        roles: facts.roles,
        mapRoles: facts.mapRoles,
        gardens: choices,
        known,
        secrets: facts.secrets,
        satAt: facts.satAt,
        now: facts.now,
        viewer: facts.viewer,
      },
      calls: {
        stashes,
        picker: calls.picker,
        hosts: calls.hosts,
        folders: calls.folders(garden, machine),
        programsOn: calls.programsOn,
      },
      garden: {
        readPicks: calls.readPicks(garden),
        readCarried: calls.readCarried,
        readStarts: calls.readStarts,
        readHomeRules: calls.readHomeRules,
        reviewer: { served: calls.served, keep, startsOn: calls.startsOn },
      },
    };
  };
  return { home: facts.home, atOf, rowAtOf };
};
