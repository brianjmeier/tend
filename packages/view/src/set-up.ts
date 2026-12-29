import {
  DIALING_MACHINE,
  NEW_HOME_UNSAID,
  isRecord,
  placeWordsOf,
  type AwayTo,
  type NewHome,
  LadderName,
  linkRuns,
  machineStartWords,
  OWN_SIGN_IN,
  poolOfChain,
  ProgramName,
  type Json,
  type MachineEntry,
  type MachineLink,
  type ProgramFound,
  type SshHosts,
  type Unreached,
  roleNameOf,
  type TendyId,
} from "../../protocol/src/index";
import { isHiddenBackyard } from "./backyards";
import { homeOf, type Data, type Tendy } from "./index";
import { heardSince } from "./machines";
import { ladderMaps } from "./safety-setup";

export type HomeKnown =
  | { readonly kind: "home"; readonly home: Tendy }
  | { readonly kind: "place" }
  | { readonly kind: "unheard" }
  | { readonly kind: "away"; readonly to: AwayTo; readonly newHome: NewHome }
  | ({ readonly kind: "unreached" } & Unreached);

const newHomeOf = (data: Data): NewHome =>
  data.machines.flatMap((one) =>
    one.kind === "here" ? [one.newHome] : [],
  )[0] ?? NEW_HOME_UNSAID;

const unreachedOf = (data: Data): Unreached | null =>
  data.machines.flatMap((one) =>
    one.kind === "here" && one.unreached !== null ? [one.unreached] : [],
  )[0] ?? null;

export const readsHomeCopy = (data: Data, tendy: TendyId): boolean =>
  unreachedOf(data)?.movable === true && homeOf(data)?.id === tendy;

export const homeKnownOf = (data: Data): HomeKnown => {
  const unreached = unreachedOf(data);
  if (unreached !== null) return { kind: "unreached", ...unreached };
  const home = homeOf(data);
  if (home !== null) return { kind: "home", home };
  const away = data.homesAway[0];
  if (away !== undefined)
    return { kind: "away", to: away.to, newHome: newHomeOf(data) };
  const dialing = data.machines.some(
    (one) => one.kind === "here" && one.machine === DIALING_MACHINE,
  );
  return dialing ? { kind: "place" } : { kind: "unheard" };
};

export type HomeOut = Extract<
  HomeKnown,
  { readonly kind: "away" | "unheard" | "unreached" }
>;

export type HomeStage = LinkStage | { readonly kind: "holdsNoHome" };

export type OutRow = {
  readonly machine: string;
  readonly stage: HomeStage;
  readonly words: string;
  readonly retry: string | null;
  readonly signsIn: boolean;
};

export type OutGarden = {
  readonly id: TendyId;
  readonly name: string;
  readonly role: string;
  readonly stands: "here" | "faint";
};

export type HomeOutShown = {
  readonly title: string;
  readonly rows: readonly OutRow[];
  readonly none: string | null;
  readonly settings: string;
  readonly again: string | null;
  readonly gardens: readonly OutGarden[];
  readonly move: string | null;
};

const START_ANEW = "Start a new, empty Home";

const MOVE_HERE = "Move Home here";

const NONE_LINKED_HERE = "No machine is linked to this one.";

const TRY_AGAIN = "Try again";

const opening = (words: string): string =>
  `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`;

const outTitle = (out: HomeOut): string => {
  if (out.kind === "unheard")
    return "This machine has not heard from Home yet.";
  if (out.kind === "unreached")
    return `Home runs on ${placeWordsOf(out.on)}, which cannot be reached.`;
  return out.to.kind === "machine"
    ? `Home was moved from this machine to ${placeWordsOf(out.to.machine)}.`
    : "Home was moved from this machine.";
};

const namedOf = (out: HomeOut): readonly string[] => {
  if (out.kind === "unreached") return [out.on];
  return out.kind === "away" && out.to.kind === "machine"
    ? [out.to.machine]
    : [];
};

const outCandidates = (
  out: HomeOut,
  data: Data,
  links: readonly MachineLink[],
): readonly string[] => {
  const linked = [
    ...data.machines
      .filter((one) => one.kind !== "here")
      .map((one) => one.machine),
    ...links.map((one) => one.machine),
  ];
  const named = namedOf(out);
  return [...new Set([...named, ...linked])];
};

const holdsNone = (newHome: NewHome, machine: string): boolean =>
  newHome.kind === "offered" ||
  (newHome.kind === "waiting" && !newHome.machines.includes(machine));

const answeredAway = (out: HomeOut, machine: string): boolean =>
  out.kind === "away" && holdsNone(out.newHome, machine);

const homeStageOf = (
  out: HomeOut,
  machine: string,
  stage: LinkStage,
): HomeStage =>
  stage.kind === "connected" && answeredAway(out, machine)
    ? { kind: "holdsNoHome" }
    : stage;

const outWords = (
  named: string,
  entry: MachineEntry | null,
  stage: HomeStage,
): string => {
  if (stage.kind === "holdsNoHome")
    return `${named} is connected and holds no Home.`;
  if (stage.kind === "connected")
    return `${named} is connected and has not yet said whether it holds Home.`;
  if (stage.kind === "connecting" || stage.kind === "failed")
    return `${opening(stage.words)}.`;
  return entry?.kind === "notConnected" && entry.lastConnected !== null
    ? `${named} is not connected, ${stage.heard}.`
    : `${named} has not been heard from yet.`;
};

const outRowOf = (
  out: HomeOut,
  machine: string,
  data: Data,
  links: readonly MachineLink[],
  now: number,
): OutRow => {
  const entry = data.machines.find((one) => one.machine === machine) ?? null;
  const link = links.find((one) => one.machine === machine) ?? null;
  const stage = homeStageOf(out, machine, stageOf(machine, entry, link, now));
  const retries =
    (entry !== null || link !== null) &&
    (stage.kind === "failed" || stage.kind === "notConnected");
  const signedOut =
    link?.link.kind === "signedOut" ||
    (entry?.kind === "notConnected" && entry.reach.kind === "signedOut");
  return {
    machine,
    stage,
    words: outWords(opening(placeWordsOf(machine)), entry, stage),
    retry: retries ? TRY_AGAIN : null,
    signsIn: retries && signedOut,
  };
};

export type LinksRead =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly links: readonly MachineLink[] };

const linksIn = (read: LinksRead): readonly MachineLink[] =>
  read.kind === "read" ? read.links : [];

export const homeOutOf = (
  out: HomeOut,
  data: Data,
  read: LinksRead,
  now: number,
): HomeOutShown => {
  const links = linksIn(read);
  const rows = outCandidates(out, data, links).map((machine) =>
    outRowOf(out, machine, data, links, now),
  );
  const none =
    read.kind === "read" && rows.length === 0 ? NONE_LINKED_HERE : null;
  const offered = out.kind === "away" && out.newHome.kind === "offered";
  const gardens =
    out.kind === "unreached"
      ? out.gardens
          .filter((one) => !isHiddenBackyard(data, one.id))
          .map((one) => ({
            id: one.id,
            name: one.name,
            role: roleNameOf(one.role),
            stands: one.stands,
          }))
      : [];
  const move = out.kind === "unreached" && out.movable ? MOVE_HERE : null;
  return {
    title: outTitle(out),
    rows,
    none,
    settings: "Machine settings",
    again: offered ? START_ANEW : null,
    gardens,
    move,
  };
};

export const outSettling = (
  out: HomeOut,
  data: Data,
  links: readonly MachineLink[],
  now: number,
): boolean =>
  homeOutOf(out, data, { kind: "read", links }, now).rows.some(
    (row) => row.stage.kind === "connecting" || row.stage.kind === "failed",
  );

export type HomeElsewhere = { readonly title: string; readonly words: string };

export const homeElsewhereShown = (
  data: Data,
  elsewhere: HomeElsewhere,
): HomeElsewhere | null => (homeOf(data) === null ? elsewhere : null);

export type HostsRead =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly hosts: SshHosts }
  | { readonly kind: "refused"; readonly why: string };

export type ProgramsRead =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly found: readonly ProgramFound[] }
  | { readonly kind: "refused"; readonly why: string };

export type SetUpReads = {
  readonly hosts: HostsRead;
  readonly links: readonly MachineLink[];
  readonly chosen: string | null;
  readonly programs: ReadonlyMap<string, ProgramsRead>;
  readonly listed: Json;
  readonly ladders: Json;
};

export type LinkStage =
  | { readonly kind: "connected" }
  | { readonly kind: "connecting"; readonly words: string }
  | { readonly kind: "failed"; readonly words: string }
  | { readonly kind: "notConnected"; readonly heard: string };

export type PlaceRow =
  | { readonly kind: "here"; readonly machine: string; readonly label: string }
  | {
      readonly kind: "linked";
      readonly machine: string;
      readonly label: string;
      readonly stage: LinkStage;
    }
  | { readonly kind: "host"; readonly machine: string; readonly label: string };

export type PlacePress =
  | { readonly kind: "start"; readonly machine: string; readonly words: string }
  | { readonly kind: "connect"; readonly host: string; readonly words: string }
  | { readonly kind: "wait"; readonly machine: string; readonly words: string };

export type ProgramLine = {
  readonly key: string;
  readonly name: string;
  readonly adapter: string;
  readonly machine: string;
  readonly where: string;
  readonly path: string;
  readonly added: boolean;
  readonly programs: Json | null;
  readonly ladders: Json | null;
};

export type SetUp =
  | {
      readonly kind: "place";
      readonly question: string;
      readonly rows: readonly PlaceRow[];
      readonly chosen: string;
      readonly press: PlacePress;
      readonly hostsNotes: readonly string[];
    }
  | {
      readonly kind: "programs";
      readonly question: string;
      readonly home: Tendy;
      readonly lines: readonly ProgramLine[];
      readonly reading: boolean;
      readonly notes: readonly string[];
      readonly later: string;
    };

export const PLACE_QUESTION = "Where should Home run?";
export const PROGRAMS_QUESTION = "Which programs should Tendies use?";
export const PROGRAMS_LATER = "Programs can be added later in settings.";
export const THIS_MACHINE = "This machine";
export const NO_SSH_HOSTS =
  "~/.ssh/config names no ssh host Tend can connect to.";

const stageOf = (
  machine: string,
  entry: MachineEntry | null,
  link: MachineLink | null,
  now: number,
): LinkStage => {
  const words = link === null ? null : machineStartWords(machine, link.start);
  if (
    link !== null &&
    (link.start.kind === "failed" || link.start.kind === "nothingToPlace")
  )
    return { kind: "failed", words: words! };
  if (words !== null) return { kind: "connecting", words };
  const runs =
    link === null ? entry?.kind === "connected" : linkRuns(link.link);
  if (runs) return { kind: "connected" };
  return {
    kind: "notConnected",
    heard:
      entry?.kind === "notConnected"
        ? heardSince(entry.lastConnected, now)
        : heardSince(null, now),
  };
};

export type HostOffer = {
  readonly host: string;
  readonly name: string;
  readonly taken: string | null;
};

export type LinkedRow = {
  readonly machine: string;
  readonly host: string;
  readonly stage: LinkStage | null;
  readonly handOff: string | null;
};

export type LinkedSeen =
  | {
      readonly kind: "here";
      readonly links: readonly MachineLink[];
      readonly entries: readonly MachineEntry[];
    }
  | { readonly kind: "away"; readonly machine: string };

export type LinkedMachines = {
  readonly rows: readonly LinkedRow[];
  readonly none: string | null;
  readonly refused: string | null;
  readonly changes: boolean;
  readonly offers: readonly HostOffer[];
  readonly notes: readonly string[];
};

export const NONE_LINKED = "No machine is linked yet.";
export const READING_HOSTS = "Reading the ssh hosts in ~/.ssh/config.";
export const ALL_LINKED = "Every ssh host in ~/.ssh/config is linked.";

export const hostsAwayWords = (machine: string): string =>
  `Machines are linked from the machine you sit at, and ${machine} is a machine it links.`;

export const keptRefusal = (linked: Json): string =>
  `What is kept for the linked machines is not each machine's name and the ssh host that reaches it, so Tend follows none of them: ${JSON.stringify(linked)}`;

type Named = readonly (readonly [string, string])[];

const entriesOf = (linked: Json): readonly (readonly [string, Json])[] =>
  isRecord(linked)
    ? Object.entries(linked as { readonly [name: string]: Json })
    : [];

const keptIn = (linked: Json): Named =>
  entriesOf(linked).flatMap(([name, host]) =>
    typeof host === "string" ? [[name, host] as const] : [],
  );

const readable = (linked: Json): boolean =>
  isRecord(linked) &&
  entriesOf(linked).every(([, host]) => typeof host === "string");

export const nameTaken = (linked: Json, name: string): string | null =>
  takenWords(name, keptIn(linked));

const takenWords = (name: string, named: Named): string | null => {
  const holder = named.find(([one]) => one === name);
  return holder === undefined
    ? null
    : `${name} already names the machine reached by ${holder[1]}: give this one a name of its own`;
};

const hostOffersOf = (hosts: HostsRead, named: Named): readonly HostOffer[] =>
  hosts.kind === "read"
    ? hosts.hosts.hosts
        .filter((host) => !named.some(([, reached]) => reached === host))
        .map((host) => ({ host, name: host, taken: takenWords(host, named) }))
    : [];

const addingNotesOf = (
  hosts: HostsRead,
  offers: readonly HostOffer[],
): readonly string[] => {
  if (hosts.kind === "reading") return [READING_HOSTS];
  if (
    hosts.kind === "read" &&
    hosts.hosts.hosts.length > 0 &&
    offers.length === 0 &&
    hosts.hosts.notes.length === 0
  )
    return [ALL_LINKED];
  return hostsNotesOf(hosts);
};

const linkedRowOf = (
  machine: string,
  host: string,
  seen: LinkedSeen,
  now: number,
): LinkedRow => {
  if (seen.kind === "away")
    return { machine, host, stage: null, handOff: null };
  const link = seen.links.find((one) => one.machine === machine) ?? null;
  const entry = seen.entries.find((one) => one.machine === machine) ?? null;
  return {
    machine,
    host,
    stage: stageOf(machine, entry, link, now),
    handOff: link?.ownHandOff.kind === "failed" ? link.ownHandOff.why : null,
  };
};

export const unlinkLines = (row: LinkedRow): readonly string[] => [
  `Tend stops linking to ${row.machine} through the ssh host ${row.host}.`,
  `Tendies on ${row.machine} are no longer reached from here.`,
  `Tend keeps running on ${row.machine} itself: stop its daemon in ${row.machine}'s section first to end it there.`,
];

export const linkedMachinesOf = (
  linked: Json,
  seen: LinkedSeen,
  hosts: HostsRead,
  now: number,
): LinkedMachines => {
  const named = keptIn(linked);
  const rows = named.map(([machine, host]) =>
    linkedRowOf(machine, host, seen, now),
  );
  const refused = readable(linked) ? null : keptRefusal(linked);
  const none = rows.length === 0 && refused === null ? NONE_LINKED : null;
  if (seen.kind === "away")
    return {
      rows,
      none,
      refused,
      changes: false,
      offers: [],
      notes: [hostsAwayWords(seen.machine)],
    };
  const offers = hostOffersOf(hosts, named);
  return {
    rows,
    none,
    refused,
    changes: true,
    offers,
    notes: addingNotesOf(hosts, offers),
  };
};

const rowOf = (
  entry: MachineEntry,
  links: readonly MachineLink[],
  now: number,
): PlaceRow => {
  if (entry.kind === "here")
    return { kind: "here", machine: entry.machine, label: THIS_MACHINE };
  return {
    kind: "linked",
    machine: entry.machine,
    label: entry.machine,
    stage: stageOf(
      entry.machine,
      entry,
      links.find((one) => one.machine === entry.machine) ?? null,
      now,
    ),
  };
};

export const linksSettling = (
  data: Data,
  now: number,
  links: readonly MachineLink[],
): boolean =>
  homeOf(data) === null &&
  data.machines.some((entry) => {
    const row = rowOf(entry, links, now);
    return row.kind === "linked" && row.stage.kind !== "connected";
  });

const startWords = (
  row: Exclude<PlaceRow, { readonly kind: "host" }>,
): string =>
  row.kind === "here" ? "Start Home here" : `Start Home on ${row.machine}`;

const OLDER_DAEMON =
  "The daemon here runs an older Tend, which does not say whether a new Home may start";

const waitWords = (
  row: Exclude<PlaceRow, { readonly kind: "host" }>,
  newHome: NewHome,
): string => {
  if (newHome.kind !== "waiting") return startWords(row);
  return newHome.machines.length === 0
    ? OLDER_DAEMON
    : `Waiting for ${newHome.machines.map(placeWordsOf).join(", ")} to say whether it holds Home`;
};

const pressOf = (row: PlaceRow, newHome: NewHome): PlacePress => {
  if (row.kind === "host")
    return {
      kind: "connect",
      host: row.machine,
      words: `Connect to ${row.machine}`,
    };
  const ready =
    newHome.kind === "offered" &&
    (row.kind === "here" || row.stage.kind === "connected");
  return ready
    ? { kind: "start", machine: row.machine, words: startWords(row) }
    : { kind: "wait", machine: row.machine, words: waitWords(row, newHome) };
};

const hostsNotesOf = (hosts: HostsRead): readonly string[] => {
  if (hosts.kind === "reading") return [];
  if (hosts.kind === "refused") return [hosts.why];
  return hosts.hosts.notes.length === 0 && hosts.hosts.hosts.length === 0
    ? [NO_SSH_HOSTS]
    : hosts.hosts.notes;
};

const placeOf = (data: Data, now: number, reads: SetUpReads): SetUp => {
  const known: Named = data.machines.map((one) => [
    one.machine,
    reads.links.find((link) => link.machine === one.machine)?.host ??
      one.machine,
  ]);
  const offered = hostOffersOf(reads.hosts, known).filter(
    (offer) => offer.taken === null,
  );
  const rows: readonly PlaceRow[] = [
    ...data.machines.map((one) => rowOf(one, reads.links, now)),
    ...offered.map((offer): PlaceRow => ({
      kind: "host",
      machine: offer.host,
      label: offer.host,
    })),
  ];
  const chosen = rows.find((row) => row.machine === reads.chosen) ?? rows[0]!;
  return {
    kind: "place",
    question: PLACE_QUESTION,
    rows,
    chosen: chosen.machine,
    press: pressOf(chosen, newHomeOf(data)),
    hostsNotes: hostsNotesOf(reads.hosts),
  };
};

const listOf = (value: Json | undefined): readonly Json[] =>
  Array.isArray(value) ? value : [];

const listedEntries = (
  listed: Json,
): readonly { readonly [key: string]: Json }[] =>
  Array.isArray(listed)
    ? listed
        .filter(isRecord)
        .map((one) => one as { readonly [key: string]: Json })
    : [];

type Kept = { readonly name: string; readonly on: boolean };

const keptOf = (
  listed: Json,
  adapter: string,
  machine: string,
  path: string,
): Kept | null => {
  const entry = listedEntries(listed).find(
    (one) =>
      one["kind"] === adapter &&
      one["machine"] === machine &&
      one["executable"] === path,
  );
  const name = entry?.["name"];
  return entry === undefined || typeof name !== "string"
    ? null
    : { name, on: entry["on"] === true };
};

const turnedOn = (listed: Json, name: string): Json =>
  listOf(listed).map((one) =>
    isRecord(one) && (one as { readonly [key: string]: Json })["name"] === name
      ? { ...one, on: true }
      : one,
  );

const nameFor = (listed: Json, adapter: string, machine: string): string => {
  const taken = listedEntries(listed).map((one) => one["name"]);
  const onMachine = `${adapter}-${machine}`;
  const numbered = taken.map((_, at) => `${onMachine}-${at + 2}`);
  return (
    [adapter, onMachine, ...numbered].find((name) => !taken.includes(name)) ??
    `${onMachine}-${taken.length + 2}`
  );
};

export const programEntryOf = (
  listed: Json,
  adapter: string,
  machine: string,
  path: string,
): Json => {
  return {
    name: nameFor(listed, adapter, machine),
    kind: adapter,
    machine,
    executable: path,
    on: true,
  };
};

export const programsWith = (listed: Json, entry: Json): Json => [
  ...(Array.isArray(listed) ? listed : []),
  entry,
];

export type ProgramOffer =
  | {
      readonly kind: "add";
      readonly key: string;
      readonly adapter: string;
      readonly called: string;
      readonly where: string;
      readonly path: string;
      readonly entry: Json;
    }
  | {
      readonly kind: "added";
      readonly key: string;
      readonly adapter: string;
      readonly called: string;
      readonly where: string;
      readonly path: string;
      readonly on: boolean;
    }
  | {
      readonly kind: "missing";
      readonly key: string;
      readonly adapter: string;
      readonly called: string;
      readonly where: string;
    };

export type ProgramOffers = {
  readonly offers: readonly ProgramOffer[];
  readonly notes: readonly string[];
};

type MachineChoice = { readonly value: string; readonly label: string };

const unreadWords = (named: string, why: string): string =>
  `The programs on ${named} could not be read: ${why}`;

const offerOf = (
  listed: Json,
  machine: MachineChoice,
  one: ProgramFound,
): ProgramOffer => {
  const said = {
    key: `${machine.value}:${one.adapter}`,
    adapter: one.adapter,
    called: one.called,
    where: machine.label,
  };
  if (one.kind === "missing") return { kind: "missing", ...said };
  const kept = keptOf(listed, one.adapter, machine.value, one.path);
  if (kept !== null)
    return { kind: "added", ...said, path: one.path, on: kept.on };
  return {
    kind: "add",
    ...said,
    path: one.path,
    entry: programEntryOf(listed, one.adapter, machine.value, one.path),
  };
};

const unreadNote = (
  machine: MachineChoice,
  read: ProgramsRead | undefined,
): readonly string[] => {
  if (read === undefined || read.kind === "reading")
    return [`Looking for programs on ${machine.label}.`];
  return read.kind === "refused" ? [unreadWords(machine.label, read.why)] : [];
};

export const programOffersOf = (
  machines: readonly MachineChoice[],
  reads: ReadonlyMap<string, ProgramsRead>,
  listed: Json,
): ProgramOffers => ({
  offers: machines.flatMap((machine) => {
    const read = reads.get(machine.value);
    return read?.kind === "read"
      ? read.found.map((one) => offerOf(listed, machine, one))
      : [];
  }),
  notes: machines.flatMap((machine) =>
    unreadNote(machine, reads.get(machine.value)),
  ),
});

const hasRung = (ladder: { readonly [key: string]: Json }): boolean =>
  listOf(ladder["rungs"]).length > 0 ||
  listOf(ladder["cards"]).length > 0 ||
  listOf(ladder["accounts"]).length > 0;

export const homeRuns = (programs: Json): boolean =>
  listedEntries(programs).some((one) => one["on"] === true);

const MAIN = LadderName.spelled("main");

const STANDARD = LadderName.spelled("Standard");

export const laddersFor = (ladders: Json, program: string): Json | null => {
  if (listedEntries(ladders).some(hasRung)) return null;
  const others = listOf(ladders).filter(
    (one) =>
      !isRecord(one) ||
      ![MAIN, STANDARD].includes(
        (one as { readonly [key: string]: Json })["name"] as LadderName,
      ),
  );
  const main = poolOfChain(
    STANDARD,
    [{ program: ProgramName.spelled(program), credential: OWN_SIGN_IN }],
    [],
    { kind: "everything" },
  );
  return [...others.flatMap(ladderMaps), main as unknown as Json];
};

const lineOf = (
  reads: SetUpReads,
  adapter: string,
  machine: string,
  path: string,
): Pick<ProgramLine, "added" | "programs" | "ladders"> => {
  const kept = keptOf(reads.listed, adapter, machine, path);
  const ladders = laddersFor(
    reads.ladders,
    kept?.name ?? nameFor(reads.listed, adapter, machine),
  );
  if (kept === null)
    return {
      added: false,
      programs: programsWith(
        reads.listed,
        programEntryOf(reads.listed, adapter, machine, path),
      ),
      ladders,
    };
  return {
    added: kept.on && ladders === null,
    programs: kept.on ? null : turnedOn(reads.listed, kept.name),
    ladders,
  };
};

export const linkedNamed = (
  linked: Json,
  name: string,
  host: string,
): Json => ({
  ...(isRecord(linked) ? (linked as { readonly [key: string]: Json }) : {}),
  [name]: host,
});

export const linkedWith = (linked: Json, host: string): Json =>
  linkedNamed(linked, host, host);

export const linkedWithout = (linked: Json, machine: string): Json =>
  Object.fromEntries(
    Object.entries(
      isRecord(linked) ? (linked as { readonly [key: string]: Json }) : {},
    ).filter(([name]) => name !== machine),
  );

export const setUpMachinesOf = (data: Data, home: Tendy): readonly string[] => {
  const here =
    data.machines.find((one) => one.kind === "here")?.machine ?? null;
  return here === null || here === home.machine
    ? [home.machine]
    : [home.machine, here];
};

const programsOfStep = (data: Data, home: Tendy, reads: SetUpReads): SetUp => {
  const here =
    data.machines.find((one) => one.kind === "here")?.machine ?? null;
  const machines = setUpMachinesOf(data, home);
  const readOf = (machine: string): ProgramsRead =>
    reads.programs.get(machine) ?? { kind: "reading" };
  const lines = machines.flatMap((machine) => {
    const read = readOf(machine);
    if (read.kind !== "read") return [];
    return read.found.flatMap((one): readonly ProgramLine[] =>
      one.kind === "found"
        ? [
            {
              key: `${machine}:${one.adapter}`,
              name: one.called,
              adapter: one.adapter,
              machine,
              where: machine === here ? "this machine" : machine,
              path: one.path,
              ...lineOf(reads, one.adapter, machine, one.path),
            },
          ]
        : [],
    );
  });
  const notes = machines.flatMap((machine) => {
    const read = readOf(machine);
    const named = machine === here ? "this machine" : machine;
    if (read.kind === "refused") return [unreadWords(named, read.why)];
    if (
      read.kind === "read" &&
      read.found.every((one) => one.kind === "missing")
    )
      return [`No program Tend has an adapter for was found on ${named}.`];
    return [];
  });
  return {
    kind: "programs",
    question: PROGRAMS_QUESTION,
    home,
    lines,
    reading: machines.some((machine) => readOf(machine).kind === "reading"),
    notes,
    later: PROGRAMS_LATER,
  };
};

export const setUpOf = (data: Data, now: number, reads: SetUpReads): SetUp => {
  const home = homeOf(data);
  return home === null
    ? placeOf(data, now, reads)
    : programsOfStep(data, home, reads);
};
