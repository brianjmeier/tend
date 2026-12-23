import {
  buildCalled,
  candidateIdOf,
  newerVersion,
  type BuildId,
} from "../../../../packages/protocol/src/index";
import type { IconName } from "../kit/icons";
import type { StatusTone } from "../kit/status";

export const UPDATE_STATE_EVENT = "tend://update-state";

export const UPDATE_PHASES = [
  "unavailable",
  "idle",
  "checking",
  "available",
  "downloaded",
  "downloading",
  "staging",
  "ready",
  "staged",
  "waiting",
  "installing",
  "failed",
  "incomplete",
] as const;
export type StagedBuild = {
  readonly buildId: string;
  readonly untested: boolean;
};

export type UpdateWaiting = {
  readonly conversations: number;
  readonly remote: number;
  readonly deploy: string | null;
};

export type Standing = "released" | "candidate";

export type RunningStanding = Standing | "unknown";

export type Offers = "released" | "candidates";

type Basis = {
  readonly revision: number;
  readonly currentVersion: string;
  readonly downloaded: number | null;
  readonly total: number | null;
  readonly notes: string | null;
  readonly staged: StagedBuild | null;
  readonly kept: string | null;
  readonly build: string;
  readonly running: RunningStanding;
  readonly offered: Standing | null;
  readonly page: string | null;
  readonly offers: Offers;
};

type Offered = { readonly version: string; readonly token: string };

export type UpdateSnapshot = Basis &
  (
    | {
        readonly phase: "unavailable" | "idle" | "checking" | "incomplete";
        readonly version: string | null;
        readonly token: string | null;
        readonly message: string | null;
        readonly waiting: null;
      }
    | ({
        readonly phase: "available" | "downloaded" | "downloading" | "staging";
        readonly message: string | null;
        readonly waiting: null;
      } & Offered)
    | ({
        readonly phase: "staged";
        readonly staged: StagedBuild;
        readonly message: string | null;
        readonly waiting: null;
      } & Offered)
    | ({
        readonly phase: "waiting";
        readonly waiting: UpdateWaiting | null;
        readonly message: string | null;
      } & Offered)
    | ({
        readonly phase: "ready";
        readonly message: string;
        readonly waiting: null;
      } & Offered)
    | {
        readonly phase: "installing";
        readonly version: string;
        readonly token: null;
        readonly message: string | null;
        readonly waiting: null;
      }
    | {
        readonly phase: "failed";
        readonly message: string;
        readonly version: string | null;
        readonly token: null;
        readonly waiting: null;
      }
  );

export type Builds =
  | { readonly kind: "same"; readonly build: string }
  | {
      readonly kind: "differ";
      readonly window: string;
      readonly daemon: string;
    }
  | {
      readonly kind: "behind";
      readonly window: string;
      readonly data: string;
    }
  | { readonly kind: "unknown"; readonly why: string };

export type UpdatesPort = {
  readonly state: () => Promise<UpdateSnapshot>;
  readonly prepare: (
    token: string,
    step: "download" | "stage",
  ) => Promise<UpdateSnapshot>;
  readonly cancel: () => Promise<UpdateSnapshot>;
  readonly install: (token: string) => Promise<UpdateSnapshot>;
  readonly switchNow: () => Promise<UpdateSnapshot>;
  readonly retry: () => Promise<UpdateSnapshot>;
  readonly choose: (offers: Offers) => Promise<UpdateSnapshot>;
  readonly subscribe: (
    listener: (snapshot: UpdateSnapshot) => void,
  ) => Promise<() => void>;
  readonly builds: () => Promise<Builds>;
  readonly restart: () => Promise<void>;
};

const PHASES = new Set<string>(UPDATE_PHASES);
const FIELDS = [
  "revision",
  "phase",
  "currentVersion",
  "version",
  "token",
  "downloaded",
  "total",
  "message",
  "notes",
  "staged",
  "waiting",
  "kept",
  "build",
  "running",
  "offered",
  "page",
  "offers",
];
const STAGED_FIELDS = ["buildId", "untested"];
const WAITING_FIELDS = ["conversations", "remote", "deploy"];
const OFFERED = new Set([
  "available",
  "downloaded",
  "downloading",
  "staging",
  "ready",
  "staged",
  "waiting",
]);

const text = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const count = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;
const exactly = (
  value: unknown,
  fields: readonly string[],
): value is Record<string, unknown> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).length === fields.length &&
  fields.every((field) => field in value);
const textOrNull = (value: unknown): boolean => value === null || text(value);
const countOrNull = (value: unknown): boolean => value === null || count(value);

const isStagedBuild = (value: unknown): boolean =>
  exactly(value, STAGED_FIELDS) &&
  text(value.buildId) &&
  typeof value.untested === "boolean";

const isWaiting = (value: unknown): boolean =>
  exactly(value, WAITING_FIELDS) &&
  count(value.conversations) &&
  count(value.remote) &&
  textOrNull(value.deploy);

const UNREAD =
  "Tend received an invalid update status. Check for updates again.";

export const decodeUpdateSnapshot = (value: unknown): UpdateSnapshot => {
  const refused = (): Error => new Error(UNREAD);
  if (!exactly(value, FIELDS)) throw refused();
  const row = value;
  if (
    !count(row.revision) ||
    typeof row.phase !== "string" ||
    !PHASES.has(row.phase) ||
    !text(row.currentVersion)
  )
    throw refused();
  if (
    !["version", "token", "message", "notes", "kept"].every((key) =>
      textOrNull(row[key]),
    )
  )
    throw refused();
  const isStanding = (value: unknown): boolean =>
    value === "released" || value === "candidate";
  if (
    typeof row.build !== "string" ||
    (!isStanding(row.running) && row.running !== "unknown") ||
    !textOrNull(row.page) ||
    (row.offered !== null && !isStanding(row.offered)) ||
    (row.offers !== "released" && row.offers !== "candidates")
  )
    throw refused();
  if (!countOrNull(row.downloaded) || !countOrNull(row.total)) throw refused();
  if (count(row.downloaded) && count(row.total) && row.downloaded > row.total)
    throw refused();
  if (OFFERED.has(row.phase) && (!text(row.version) || !text(row.token)))
    throw refused();
  if (
    row.phase === "downloaded" &&
    (!count(row.downloaded) ||
      row.downloaded === 0 ||
      row.total !== row.downloaded)
  )
    throw refused();
  if (row.phase === "ready" && !text(row.message)) throw refused();
  if (row.phase === "installing" && !text(row.version)) throw refused();
  if (row.phase === "failed" && (!text(row.message) || row.token !== null))
    throw refused();
  if (row.staged !== null && !isStagedBuild(row.staged)) throw refused();
  if (row.phase === "staged" && row.staged === null) throw refused();
  if (
    row.waiting !== null &&
    (row.phase !== "waiting" || !isWaiting(row.waiting))
  )
    throw refused();
  return { ...row } as unknown as UpdateSnapshot;
};

export const decodeBuilds = (value: unknown): Builds => {
  const refused = (): Error =>
    new Error(
      "Tend received an invalid answer comparing its build with the daemon's.",
    );
  if (typeof value !== "object" || value === null) throw refused();
  const kind = (value as Record<string, unknown>)["kind"];
  if (kind === "same" && exactly(value, ["kind", "build"]) && text(value.build))
    return { kind, build: value.build };
  if (
    kind === "differ" &&
    exactly(value, ["kind", "window", "daemon"]) &&
    text(value.window) &&
    text(value.daemon)
  )
    return { kind, window: value.window, daemon: value.daemon };
  if (
    kind === "behind" &&
    exactly(value, ["kind", "window", "data"]) &&
    text(value.window) &&
    text(value.data)
  )
    return { kind, window: value.window, data: value.data };
  if (kind === "unknown" && exactly(value, ["kind", "why"]) && text(value.why))
    return { kind, why: value.why };
  throw refused();
};

export type ShellCommands = {
  readonly invoke: (
    command: string,
    args: Readonly<Record<string, unknown>>,
  ) => Promise<unknown>;
  readonly listen: (
    event: string,
    heard: (payload: unknown) => void,
  ) => Promise<() => void>;
};

export const updatesPortOf = (shell: ShellCommands): UpdatesPort => {
  let latest: UpdateSnapshot | null = null;
  const accept = (value: unknown): UpdateSnapshot => {
    const next = decodeUpdateSnapshot(value);
    if (latest === null || next.revision > latest.revision) latest = next;
    return latest;
  };
  const command = async (
    name: string,
    args: Readonly<Record<string, unknown>>,
  ): Promise<UpdateSnapshot> => accept(await shell.invoke(name, args));
  return {
    state: () => command("native_update_state", {}),
    prepare: (token, step) => command("native_update_prepare", { token, step }),
    cancel: () => command("native_update_cancel", {}),
    install: (token) => command("native_update_install", { token }),
    switchNow: () => command("native_update_switch_now", {}),
    retry: () => command("native_update_check", {}),
    choose: (offers) => command("native_update_choose", { offers }),
    builds: async () => decodeBuilds(await shell.invoke("native_builds", {})),
    restart: async () => {
      await shell.invoke("native_restart", {});
    },
    subscribe: async (listener) => {
      let active = true;
      let delivered = -1;
      const release = await shell.listen(UPDATE_STATE_EVENT, (payload) => {
        if (!active) return;
        let next: UpdateSnapshot;
        try {
          next = accept(payload);
        } catch (error) {
          console.error("[tend] update status refused:", error);
          return;
        }
        if (next.revision > delivered) {
          delivered = next.revision;
          listener(next);
        }
      });
      return () => {
        if (!active) return;
        active = false;
        release();
      };
    },
  };
};

export type UpdatePress =
  | {
      readonly label: "Download";
      readonly icon: IconName;
      readonly act: "download";
      readonly token: string;
    }
  | {
      readonly label: "Install";
      readonly icon: IconName;
      readonly act: "stage";
      readonly token: string;
    }
  | {
      readonly label: "Refresh";
      readonly icon: IconName;
      readonly act: "install";
      readonly token: string;
    }
  | {
      readonly label: "Switch now";
      readonly icon: IconName;
      readonly act: "switchNow";
    }
  | {
      readonly label: "Cancel";
      readonly icon: IconName;
      readonly act: "cancel";
    }
  | {
      readonly label: "Retry" | "Check for updates";
      readonly icon: IconName;
      readonly act: "retry";
    };

export type UpdateLine =
  | {
      readonly kind: "news";
      readonly words: string;
      readonly press: UpdatePress | null;
    }
  | { readonly kind: "running"; readonly words: string };

const refresh = (token: string): UpdatePress => ({
  label: "Refresh",
  icon: "retry",
  act: "install",
  token,
});
const SWITCH_NOW: UpdatePress = {
  label: "Switch now",
  icon: "play",
  act: "switchNow",
};
const RETRY: UpdatePress = { label: "Retry", icon: "retry", act: "retry" };

export const releaseName = (version: string): string => {
  const dash = version.indexOf("-");
  return dash === -1 ? version : version.slice(dash + 1);
};

const calledAs = (
  version: string,
  build: string | null,
  standing: RunningStanding | null,
): string => {
  const cut = build === null ? null : candidateIdOf(build);
  if (cut === null || standing === "released")
    return `Tend ${releaseName(version)}`;
  return standing === "candidate"
    ? `Candidate ${cut.commit}`
    : `Tend ${releaseName(version)} (${cut.commit})`;
};

const offeredBuild = (snapshot: UpdateSnapshot): string | null =>
  snapshot.notes?.split(" ")[0] ?? snapshot.staged?.buildId ?? null;

export const runningName = (snapshot: UpdateSnapshot): string =>
  calledAs(snapshot.currentVersion, snapshot.build, snapshot.running);

export const offeredName = (
  snapshot: UpdateSnapshot & { readonly version: string },
): string =>
  calledAs(snapshot.version, offeredBuild(snapshot), snapshot.offered);

const shortName = (
  snapshot: UpdateSnapshot & { readonly version: string },
): string => offeredName(snapshot).replace(/^Tend /, "");

export const isNewer = (
  snapshot: UpdateSnapshot & { readonly version: string },
): boolean => {
  const build = offeredBuild(snapshot);
  return build !== null && candidateIdOf(build) !== null
    ? newerVersion(build, snapshot.build)
    : newerVersion(snapshot.version, snapshot.currentVersion);
};

/** The 8 characters a person releases a candidate by. */
export const candidateId = (snapshot: UpdateSnapshot): string | null =>
  snapshot.running === "candidate"
    ? (candidateIdOf(snapshot.build)?.commit ?? null)
    : null;

export const staysWords = (snapshot: UpdateSnapshot): string | null =>
  snapshot.running === "candidate" &&
  snapshot.offers === "released" &&
  snapshot.version === null
    ? `You keep ${runningName(snapshot)} until a newer version is released.`
    : null;

export const PHONES_FOLLOW =
  "Your phone needs the same candidate: take it from TestFlight, or the APK on the candidate’s page.";

const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

const waitedFor = (waiting: UpdateWaiting): string[] => [
  ...(waiting.conversations === 0
    ? []
    : [counted(waiting.conversations, "Tendy at work", "Tendies at work")]),
  ...(waiting.remote === 0
    ? []
    : [
        counted(
          waiting.remote,
          "request from a linked machine",
          "requests from linked machines",
        ),
      ]),
  ...(waiting.deploy === null
    ? []
    : [`a build being placed on ${waiting.deploy}`]),
];

const runningLineOf = (snapshot: UpdateSnapshot): UpdateLine => ({
  kind: "running",
  words: `${runningName(snapshot).replace(/^Tend /, "")} is running`,
});

const news = (words: string, press: UpdatePress | null): UpdateLine => ({
  kind: "news",
  words,
  press,
});

export const updateLineOf = (snapshot: UpdateSnapshot): UpdateLine => {
  switch (snapshot.phase) {
    case "available":
      return news(`${offeredName(snapshot)} is available`, {
        label: "Download",
        icon: "download",
        act: "download",
        token: snapshot.token,
      });
    case "downloaded":
      return news(snapshot.message ?? `${offeredName(snapshot)} downloaded`, {
        label: "Install",
        icon: "package",
        act: "stage",
        token: snapshot.token,
      });
    case "staged": {
      const name = shortName(snapshot);
      const ready = snapshot.staged.untested
        ? `${name} ready, untested`
        : `${name} ready`;
      return news(
        snapshot.message === null ? ready : `${ready}: ${snapshot.message}`,
        refresh(snapshot.token),
      );
    }
    case "waiting": {
      const name = shortName(snapshot);
      if (snapshot.waiting === null) return news(`${name} waits`, null);
      const reasons = waitedFor(snapshot.waiting);
      return news(
        reasons.length === 0
          ? `${name} waits`
          : `${name} waits: ${reasons.join(", ")}`,
        SWITCH_NOW,
      );
    }
    case "installing":
      return news(`Switching to ${shortName(snapshot)}`, null);
    case "ready":
    case "failed":
      return news(snapshot.message, RETRY);
    case "incomplete":
      return snapshot.message === null
        ? runningLineOf(snapshot)
        : news(snapshot.message, null);
    case "unavailable":
    case "idle":
    case "checking":
    case "downloading":
    case "staging":
      return runningLineOf(snapshot);
  }
};

export const versionWordsOf = (snapshot: UpdateSnapshot): string =>
  runningName(snapshot);

export type MachineRunning = {
  readonly name: string;
  readonly build: BuildId | null;
};

export const machinesRunningOf = (
  ours: BuildId | null,
  machines: readonly MachineRunning[],
): string | null => {
  if (ours === null) return null;
  const others = machines.flatMap((one) =>
    one.build === null || one.build === ours
      ? []
      : [`${one.name} runs ${releaseName(buildCalled(one.build))}`],
  );
  if (others.length > 0) return others.join(" · ");
  return machines.every((one) => one.build !== null)
    ? "On every machine"
    : null;
};

export type UpdateStatus = {
  readonly tone: StatusTone;
  readonly words: string;
};

export const updateStatusOf = (snapshot: UpdateSnapshot): UpdateStatus => {
  switch (snapshot.phase) {
    case "idle":
      return { tone: "fine", words: "up to date" };
    case "available":
      return { tone: "needs", words: "available" };
    case "downloaded":
      return { tone: "fine", words: "downloaded" };
    case "staged":
      return { tone: "needs", words: "update ready" };
    case "waiting":
      return { tone: "needs", words: "update waits" };
    case "ready":
    case "failed":
      return { tone: "needs", words: "update failed" };
    case "checking":
    case "downloading":
    case "staging":
    case "installing":
      return { tone: "off", words: "updating" };
    case "unavailable":
    case "incomplete":
      return { tone: "off", words: "not checked" };
  }
};

const MEGABYTE = 1_048_576;

const megabytes = (bytes: number): string => (bytes / MEGABYTE).toFixed(1);

export const downloadedOf = (
  downloaded: number,
  total: number | null,
): string =>
  total === null
    ? `${megabytes(downloaded)} MB`
    : `${megabytes(downloaded)} of ${megabytes(total)} MB`;

export const progressOf = (snapshot: UpdateSnapshot): string | null => {
  switch (snapshot.phase) {
    case "checking":
      return "Looking for a new build";
    case "downloading":
      return snapshot.downloaded === null
        ? `${shortName(snapshot)} offered`
        : `Downloading ${shortName(snapshot)}: ${downloadedOf(snapshot.downloaded, snapshot.total)}`;
    case "staging":
      return `Preparing ${shortName(snapshot)}`;
    case "unavailable":
    case "idle":
    case "incomplete":
    case "available":
    case "downloaded":
    case "staged":
    case "waiting":
    case "ready":
    case "installing":
    case "failed":
      return null;
  }
};

export const keptLineOf = (snapshot: UpdateSnapshot): UpdateLine | null =>
  snapshot.kept === null
    ? null
    : news(
        `${releaseName(buildCalled(snapshot.kept))} is kept: bun run rollback:local`,
        null,
      );

export const STARTUP_GRACE_MS = 3_000;

export type BuildStanding =
  | { readonly kind: "same" }
  | { readonly kind: "settling" }
  | {
      readonly kind: "behind";
      readonly window: string;
      readonly data: string;
    }
  | {
      readonly kind: "differ";
      readonly window: string;
      readonly daemon: string;
    };

export const buildStandingOf = (
  builds: Builds,
  sinceStartMs: number,
): BuildStanding => {
  if (builds.kind === "same") return { kind: "same" };
  if (builds.kind === "behind") return builds;
  if (builds.kind === "unknown" || sinceStartMs < STARTUP_GRACE_MS)
    return { kind: "settling" };
  return { kind: "differ", window: builds.window, daemon: builds.daemon };
};

const REMEDY = {
  daemonNewer: "Restart this app to open the build that is installed.",
  daemonOlder: "Update Tend there, then open this app again.",
  neither: "Install the same Tend build on both, then open this app again.",
} as const;

const remedyOf = (ours: string, theirs: string): keyof typeof REMEDY => {
  if (newerVersion(theirs, ours)) return "daemonNewer";
  return newerVersion(ours, theirs) ? "daemonOlder" : "neither";
};

export type BehindShown = { readonly title: string; readonly words: string };

export const behindShown = (
  ours: string,
  data: string,
  snapshot: UpdateSnapshot | null,
): BehindShown => {
  const title = `Your gardens were last used with Tend ${releaseName(data)}`;
  const copy = `This copy is ${releaseName(ours)}, which is older.`;
  if (snapshot?.phase === "idle")
    return {
      title,
      words: `${copy} No published Tend is new enough to update it to. Open the copy you used last.`,
    };
  if (snapshot?.phase === "unavailable")
    return { title, words: `${copy} Open the copy you used last.` };
  return { title, words: `${copy} Update it to open them again.` };
};

export type BuildsShown = {
  readonly words: string;
  readonly restarts: boolean;
};

export const buildsShown = (window: string, daemon: string): BuildsShown => {
  const ours = buildCalled(window);
  const theirs = buildCalled(daemon);
  const remedy = remedyOf(window, daemon);
  const runs =
    ours === theirs
      ? `${theirs}, the same version as this app but another build`
      : theirs;
  return {
    words: `This app runs Tend ${ours}; the daemon it reached runs ${runs}. ${REMEDY[remedy]}`,
    restarts: remedy === "daemonNewer",
  };
};
