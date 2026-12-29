import { useCallback, useMemo, type ReactNode } from "react";

import {
  topicOfSetting,
  type BuildId,
  type ListedSetting,
  type TendyId,
} from "../../../../../../packages/protocol/src/index";
import type { Choice } from "../../../../../../packages/view/src/index";
import {
  buildWords,
  machineWordsAt,
} from "../../../../../../packages/view/src/machines";
import { FOLDERS_NOWHERE, type FolderPlace } from "../../../kit/folder-picker";
import { useReach } from "../../../kit/offered";
import { useEvery } from "../../../kit/timers";
import {
  DaemonRow,
  MachineRow,
  useBuildOn,
  type AtWork,
  type DaemonFacts,
  type DaemonStatus,
} from "../../../settings/daemon-row";
import { SecretAway } from "../../../settings/declared";
import { Status } from "../../../kit/status";
import { menuGroups, type MenuItem } from "../../../kit/menu";
import { SettingsCard } from "../../../settings/group";
import { RowLabel } from "../../../settings/row-label";
import {
  LinkedMachineRows,
  MACHINES_LINKED,
  type LinkingPlace,
} from "../../../settings/linked-machines";
import {
  McpProxyRows,
  MCP_PROXY_SERVERS,
  type McpProxyPlace,
} from "../../../settings/mcp-proxy";
import { useMoveHome, type HomeMoves } from "../../../settings/move-home";
import { FindingContext, useFindingScope } from "../../../settings/finding";
import { drawnOnThePage } from "../../../settings/on-the-page";
import { isSafetys } from "../../../settings/safetys";
import { shownApart } from "../../../settings/shown-apart";
import type { MachineRowAt } from "../../../settings/row-at";
import { ROW } from "../../../settings/row";
import { reaching, type AsksFirst } from "../../../settings/asked-change";
import {
  only,
  useDeclared,
  type DeclaredState,
} from "../../../settings/use-declared";
import {
  HandedFolder,
  YourFolderRows,
  YOUR_FOLDER,
  type YourFolderPlace,
} from "../../../settings/your-folder";
import type { ViewerClock } from "../../../transcript/turn-time";
import { useMachineLinks, type MachineLinks } from "../../../use-machine-links";
import { useSettingsReaders, type SectionCalls } from "../../settings-port";
import {
  plainIn,
  SAID_HERE,
  SettingRows,
  type RowOf,
} from "../gardensettings/gardensettings";
import { THIS_MACHINE } from "./opened";
import { useWindowPorts } from "../../window";

const ALWAYS = (): boolean => true;

const RUNS_HERE: DaemonStatus = { tone: "fine", words: "running" };

const atWorkWords = (atWork: AtWork): string | null => {
  const count = atWork.continues.length + atWork.waits.length;
  if (count === 0) return null;
  return count === 1 ? "1 Tendy at work" : `${count} Tendies at work`;
};

const UNHEARD: DaemonFacts = {
  entry: null,
  atWork: { continues: [], waits: [], judging: 0 },
  home: { kind: "unheard" },
};

type AskedOn = {
  readonly mcpProxy: McpProxyPlace;
  readonly yourFolder: YourFolderPlace;
  readonly folders: FolderPlace;
};

const ASKED_NOWHERE: AskedOn = {
  mcpProxy: { kind: "none" },
  yourFolder: { kind: "none" },
  folders: FOLDERS_NOWHERE,
};

const drawnHere = <T,>(
  listed: readonly ListedSetting[] | T,
): readonly ListedSetting[] | T =>
  Array.isArray(listed)
    ? listed.filter(drawnOnThePage({ kind: "machine" }))
    : listed;

const withoutShownApart = <T,>(
  listed: readonly ListedSetting[] | T,
): readonly ListedSetting[] | T =>
  Array.isArray(listed)
    ? listed.filter((one: ListedSetting) => !shownApart(one))
    : listed;

export const onTopic = (one: ListedSetting, topic: string | undefined) => {
  if (!topic) return true;
  const destinationKey = topicOfSetting(one);
  const where = [
    "mcp",
    "roles",
    "voice",
    "safety",
    "resources",
    "accounts",
  ].includes(destinationKey)
    ? destinationKey
    : "machines";
  return where === topic;
};

type Owned = {
  readonly topic?: string;
  readonly at: MachineRowAt;
  readonly asked: AskedOn;
  readonly linking: LinkingPlace;
  readonly away: string | null;
};

/** What this machine keeps of its own, as Settings draws it: Safety's in the Safety section, the rest under this machine. */
export const useKeptHere = (sections: SectionCalls): DeclaredState => {
  const here = sections.settingsHere;
  const read = useCallback(async () => drawnHere(await here.read()), [here]);
  return useDeclared(
    sections.listings,
    sections.secrets,
    here.write,
    "this computer",
    read,
    useEveryGardenOn("this machine"),
  );
};

const useEveryGardenOn = (name: string): AsksFirst =>
  reaching(
    useSettingsReaders().asks,
    `it changes ${name} for every garden on it`,
  );

const machineRow =
  (state: DeclaredState, owned: Owned): RowOf =>
  (listed) => {
    const { at, asked } = owned;
    const id = listed.setting.id;
    if (id === MCP_PROXY_SERVERS && asked.mcpProxy.kind === "here")
      return (
        <McpProxyRows
          listed={listed}
          state={state}
          calls={asked.mcpProxy.calls}
          at={at}
        />
      );
    if (id === MACHINES_LINKED && owned.linking.kind !== "none")
      return (
        <LinkedMachineRows
          listed={listed}
          state={state}
          at={at}
          linking={owned.linking}
        />
      );
    if (listed.setting.control.kind === "secret" && owned.away !== null)
      return <SecretAway listed={listed} at={at} machine={owned.away} />;
    const row = plainIn(state, at)(listed);
    return id === YOUR_FOLDER && asked.yourFolder.kind === "here" ? (
      <YourFolderRows place={asked.yourFolder} value={listed.setting.value}>
        {row}
      </YourFolderRows>
    ) : (
      row
    );
  };

function MachineBlock({
  machine,
  name,
  row,
  children,
}: {
  readonly machine: string;
  readonly name: string;
  readonly row: ReactNode;
  readonly children: ReactNode;
}) {
  const scope = useFindingScope();
  return (
    <section
      aria-label={name}
      data-machine-group={machine}
      hidden={scope.hidden}
      className="border-b border-line [&>[data-machine-row]]:border-b-0"
    >
      {row}
      <div data-machine-settings="" className="-mb-px ml-5.5">
        <FindingContext.Provider value={scope.within}>
          {children}
        </FindingContext.Provider>
      </div>
    </section>
  );
}

function HereRow({
  moves,
  machine,
  nameOf,
  facts,
  ours,
  onHealth,
}: {
  readonly moves: HomeMoves;
  readonly machine: string;
  readonly nameOf: (machine: string) => string;
  readonly facts: DaemonFacts;
  readonly ours: BuildId | null;
  readonly onHealth: (() => void) | null;
}) {
  const home = useMoveHome({ moves, machine, nameOf, home: facts.home });
  const health: readonly MenuItem[] =
    onHealth === null
      ? []
      : [
          {
            kind: "glyph",
            label: "Health of every machine",
            icon: "health",
            onSelect: onHealth,
          },
        ];
  return (
    <MachineRow
      machine={machine}
      label={THIS_MACHINE}
      facts={[
        ours === null ? null : `Tend ${buildWords(ours, null)}`,
        home.fact,
        atWorkWords(facts.atWork),
      ]}
      items={menuGroups(home.items, health)}
      status={RUNS_HERE}
      press={null}
      under={home.under}
    />
  );
}

function MachineSettings({
  declared,
  owned,
}: {
  readonly declared: DeclaredState;
  readonly owned: Owned;
}) {
  const none =
    declared.listing.kind === "read" && declared.listing.listed.length === 0;
  return (
    <>
      {none ? null : (
        <SettingRows
          unlisted={SAID_HERE}
          divided={owned.topic ? "plain" : "by toolkit"}
          settings={declared}
          name={owned.at.name}
          row={machineRow(declared, owned)}
        />
      )}
      {!owned.topic || owned.topic === "roles" ? (
        <HandedFolder place={owned.asked.yourFolder} />
      ) : null}
    </>
  );
}

export function useKeptOn(
  sections: SectionCalls,
  machine: Choice<string>,
  reached: boolean,
): DeclaredState {
  const on = useMemo(
    () => sections.settingsOn(machine.value),
    [sections, machine.value],
  );
  // A link that goes or comes back makes it another reading, so what was said of a lost link does not stay.
  const read = useMemo(
    () => async () => withoutShownApart(await on.read()),
    [on, reached],
  );
  return useDeclared(
    sections.listings,
    sections.secrets,
    on.write,
    machine.label,
    read,
    useEveryGardenOn(machine.label),
  );
}

function LinkedMachine({
  sections,
  links,
  ours,
  machine,
  nameOf,
  owned,
  facts,
}: {
  readonly sections: SectionCalls;
  readonly links: MachineLinks;
  readonly ours: BuildId | null;
  readonly machine: Choice<string>;
  readonly nameOf: (machine: string) => string;
  readonly owned: Owned;
  readonly facts: DaemonFacts;
}) {
  const reached = facts.entry?.kind !== "notConnected";
  const settings = only(
    useKeptOn(sections, machine, reached),
    (one) => one.setting.control.kind !== "gate" && onTopic(one, owned.topic),
  );
  const signsIn = useReach().offered.signInMachines;
  const home = useMoveHome({
    moves: sections.homeMoves,
    machine: machine.value,
    nameOf,
    home: facts.home,
  });
  const listsNone =
    settings.listing.kind === "read" && !settings.listing.listed.length;
  // Every Tend that knows these limits lists them, so one that lists none is older.
  const isOlder = owned.topic === "resources" && listsNone;
  if (
    owned.topic &&
    owned.topic !== "machines" &&
    owned.topic !== "roles" &&
    listsNone &&
    !isOlder
  )
    return null;
  return (
    <MachineBlock
      machine={machine.value}
      name={machine.label}
      row={
        owned.topic && owned.topic !== "machines" ? (
          <div className="py-3 text-row-title font-semibold row-inset">
            {machine.label}
          </div>
        ) : (
          <DaemonRow
            daemon={sections.daemon}
            links={links}
            ours={ours}
            machine={machine.value}
            name={machine.label}
            entry={facts.entry}
            atWork={facts.atWork}
            now={owned.at.facts.now}
            viewer={owned.at.facts.viewer}
            signIn={signsIn ? sections.machineSignIn(machine.value) : null}
            row={{
              label: machine.label,
              facts: [home.fact, atWorkWords(facts.atWork)],
              items: home.items,
              under: home.under,
            }}
          />
        )
      }
    >
      {isOlder ? (
        <div className={ROW}>
          <RowLabel
            label={`Update Tend on ${machine.label} to choose its limits here.`}
            sub={null}
          />
        </div>
      ) : settings.listing.kind === "refused" ? (
        reached ? (
          <div
            aria-label={machine.label}
            data-machine-waiting={machine.value}
            className={ROW}
          >
            <RowLabel
              label="Its settings appear when it answers."
              sub={settings.listing.why}
            />
            <Status tone="off" words="waiting" />
          </div>
        ) : null
      ) : (
        <>
          <SettingRows
            unlisted={SAID_HERE}
            divided={owned.topic ? "plain" : "by toolkit"}
            settings={settings}
            name={owned.at.name}
            row={machineRow(settings, owned)}
          />
          {!owned.topic || owned.topic === "roles" ? (
            <HandedFolder place={owned.asked.yourFolder} />
          ) : null}
        </>
      )}
    </MachineBlock>
  );
}

export function MachinesSection({
  topic,
  sections,
  here,
  machines,
  daemons,
  secrets,
  satAt,
  gardenNamed,
  now,
  viewer,
  onHealth,
}: {
  readonly sections: SectionCalls;
  readonly here: string | null;
  readonly topic?: string;
  readonly machines: readonly Choice<string>[];
  readonly daemons: ReadonlyMap<string, DaemonFacts>;
  readonly secrets: string;
  readonly satAt: string;
  readonly gardenNamed: (at: TendyId) => string;
  readonly now: number;
  readonly viewer: ViewerClock;
  readonly onHealth: (() => void) | null;
}) {
  const { stashes } = useWindowPorts();
  const places = useMemo(() => sections.places(here), [sections, here]);
  const entries = [...daemons.values()].flatMap((facts) =>
    facts.entry === null ? [] : [facts.entry],
  );
  const links = useMachineLinks(
    sections.links,
    useEvery(),
    JSON.stringify(entries),
    ALWAYS,
  );
  const ours = useBuildOn(sections.daemon, here);
  const askedOn = useMemo(() => {
    const made = new Map<string, AskedOn>();
    return (machine: string | null): AskedOn => {
      if (machine === null) return ASKED_NOWHERE;
      const asked = made.get(machine) ?? {
        mcpProxy: { kind: "here", calls: sections.mcpProxy(machine) },
        yourFolder: sections.yourFolder(machine),
        folders: sections.folders(
          machine,
          machine === here ? "this machine" : machine,
        ),
      };
      made.set(machine, asked);
      return asked;
    };
  }, [sections, here]);
  const ownedOf = (
    name: string,
    asked: AskedOn,
    words: string,
    linking: LinkingPlace,
    away: string | null,
  ): Owned => ({
    topic,
    at: {
      here: { kind: "machine" },
      name,
      marks: "machine",
      nameOf: gardenNamed,
      facts: {
        machines,
        roles: [],
        mapRoles: [],
        gardens: [],
        known: [],
        secrets: words,
        satAt,
        now,
        viewer,
      },
      calls: {
        stashes,
        picker: places.picker,
        hosts: places.hosts,
        folders: asked.folders,
        programsOn: places.programsOn,
      },
    },
    asked,
    linking,
    away,
  });
  const linkedOwned = (machine: Choice<string>): Owned =>
    ownedOf(
      machine.label,
      askedOn(machine.value),
      `kept on ${machine.label}`,
      { kind: "away", machine: machine.label },
      machine.label,
    );
  const nameOf = machineWordsAt(here);
  const linked = machines.filter((machine) => machine.value !== here);
  const local = only(
    useKeptHere(sections),
    (one) => !isSafetys(one) && onTopic(one, topic),
  );
  const showHere =
    !topic ||
    topic === "machines" ||
    topic === "roles" ||
    local.listing.kind !== "read" ||
    local.listing.listed.length > 0;
  return (
    <SettingsCard>
      {showHere && (
        <MachineBlock
          machine={here ?? THIS_MACHINE}
          name={THIS_MACHINE}
          row={
            topic && topic !== "machines" ? (
              <div className="py-3 text-row-title font-semibold row-inset">
                {THIS_MACHINE}
              </div>
            ) : here === null ? null : (
              <HereRow
                moves={sections.homeMoves}
                machine={here}
                nameOf={nameOf}
                facts={daemons.get(here) ?? UNHEARD}
                ours={ours}
                onHealth={onHealth}
              />
            )
          }
        >
          <MachineSettings
            declared={local}
            owned={ownedOf(
              THIS_MACHINE,
              askedOn(here),
              secrets,
              { kind: "here", links: links.links, entries },
              null,
            )}
          />
        </MachineBlock>
      )}
      {linked.map((machine) => (
        <LinkedMachine
          key={machine.value}
          sections={sections}
          links={links}
          ours={ours}
          machine={machine}
          nameOf={nameOf}
          owned={linkedOwned(machine)}
          facts={daemons.get(machine.value) ?? UNHEARD}
        />
      ))}
    </SettingsCard>
  );
}
