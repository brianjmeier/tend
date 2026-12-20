import {
  defineToolkit,
  resourcePools,
  refusesNothing,
  whole,
  type Refuses,
} from "tend";

import { NO_RECIPE, recipeRefuses } from "./checkout";
import { MINUTE, type Lease } from "./lease";
import {
  readSweeps,
  writeSweeps,
  SWEEP_GRACE_MS,
  SWEEP_LOOK_MS,
} from "./sweep";
import {
  BLOCKS,
  ourStacks,
  NEEDS,
  projectOf,
  takeDown,
  type Needs,
} from "./supabase";

import {
  DATABASES,
  CLI,
  MOST,
  IDLE,
  CHECKOUT,
  SETTLED,
  leasesIn,
  change,
  settingOf,
  driverOf,
  callerTendy,
  withProject,
} from "./pool/context";
import { toWatch, watch } from "./pool/watch";
import {
  heldAnswer,
  lease,
  request,
  releaseFor,
  using,
  release,
  keep,
} from "./pool/commands";
import { removed, ended } from "./pool/remove";
import { build, toBuild, work } from "./pool/build";
import { toFree, askForRoom, toOffer, offerRoom } from "./pool/contention";
import { published } from "./pool/board";

export const BUILD_LOOK_MS = 5_000;
export const IDLE_LOOK_MS = MINUTE;

export { SWEEP_GRACE_MS, SWEEP_LOOK_MS };

const { toSweep, sweep } = resourcePools.orphanSweep({
  graceMs: SWEEP_GRACE_MS,
  read: readSweeps,
  write: writeSweeps,
  lock: withProject,
  list: (tend) => ourStacks(driverOf(tend)),
  owners: async (tend) =>
    Object.values(await leasesIn(tend)).map((one) => projectOf(one.tendy)),
  remove: (tend, project) => takeDown(driverOf(tend), project),
  listFailed: (place, error) =>
    "the stacks on " +
    place +
    " could not be listed to sweep those no lease names: " +
    error,
  removeFailed: (project, error) =>
    project + " could not be taken down: " + error,
});

const cliRefuses: Refuses = (value) =>
  typeof value === "string" && value.trim() !== ""
    ? null
    : "the Supabase program is a name found on the PATH, such as supabase, or a path to it; it cannot be empty";

// An external client supplies its Supabase checkout, never a Tendy's seed command.
export const guests = resourcePools.guestPool<Lease>({
  variants: NEEDS,
  read: leasesIn,
  inspect: (tend, owner) => heldAnswer(tend, owner, "read"),
  needs: (one) => one.needs,
  request: (tend, guest, needs) =>
    request(tend, guest.owner, needs as Needs, guest.workspace),
  idle: (tend) => settingOf(tend, IDLE, whole),
  change,
  build: (tend, one, workspace) =>
    withProject(tend, projectOf(one.tendy), SETTLED, () =>
      build(tend, one, workspace),
    ),
  watch,
  remove: removed,
});

export default defineToolkit({
  id: "databases",
  name: DATABASES,
  needs:
    "Carried by a role that works in a worktree of a repository holding a supabase/config.toml; builds nothing until Automations is on in the garden.",
  settings: [
    {
      shownOn: "page",
      id: CLI,
      label: "The Supabase program that builds each database",
      default: "supabase",
      control: { kind: "text", trims: true },
      refuses: cliRefuses,
      critical: { why: "it names the program run to build each database" },
    },
    {
      shownOn: "page",
      id: MOST,
      label:
        "The most databases running or being built at once on this machine",
      default: 8,
      control: { kind: "count", least: 1, most: BLOCKS },
      refuses: refusesNothing,
      critical: null,
    },
    {
      shownOn: "page",
      id: IDLE,
      label:
        "Stop a database, keeping its data, once it and its Tendy sit unused this long",
      default: 7_200_000,
      control: { kind: "duration", least: MINUTE },
      refuses: refusesNothing,
      critical: null,
    },
    {
      shownOn: "agent",
      id: CHECKOUT,
      label:
        "How a checkout is pointed at its database and seeded: the env file and its lines, and the seed command with what it needs",
      default: NO_RECIPE,
      control: { kind: "json" },
      refuses: recipeRefuses,
      critical: { why: "it names the command run to seed each database" },
    },
  ],
  secrets: [],
  tools: {
    lease: {
      says: "Asks Tend for a database of your own, built from the supabase/config.toml of your worktree on the machine you run on: db is the database alone, auth adds the API and sign-in, full adds realtime. It answers at once with the lease as it stands, builds the database in the background and mails you when it is ready. Where your worktree holds a supabase/config.toml, this is the only way you get a database: never start, stop or reconfigure a database stack any other way, and never connect to one you did not lease, the repository's shared one included, since other Tendies and the person work on them. You hold one database: run suites against it one at a time, and for a clean one between them give it back with databases.release and ask again, which builds it fresh and seeds it again. If it fails because the machine lacks something, ask the person with messages.ask, and never install or start that thing yourself. Asking again after your migrations, seeds or functions changed builds it again; asking again for a stopped one starts it with its data kept. Where your worktree holds no supabase/config.toml, Tend builds no database and you never add one: follow the repository's own test instructions, and ask the person with messages.ask before you start, stop or change anything another Tendy on this machine would share, such as a fixed port or a named stack.",
      input: { needs: { type: "string", enum: NEEDS } },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => lease(tend, input.needs),
    },
    held: {
      says: "Your database as it stands: none, being built (and whether it waits for room), ready with what connects to it, stopped after sitting unused, or failed with why.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: (tend) => heldAnswer(tend, callerTendy(tend), "read"),
    },
    release: {
      says: "Gives your database back: it is stopped and removed with its data, and nothing of it is left.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: release,
    },
    keep: {
      says: "Keeps your own database from the idle stop, naming yourself as the tendy: with kept true it is not stopped however long it sits unused, and with kept false it is stopped again once it sits unused for the idle limit. It is also the person's Keep and Stop keeping on any database's row.",
      input: { tendy: "string", kept: "boolean" },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => keep(tend, input.tendy, input.kept),
    },
    using: {
      says: "Says a database is still in use when you are asked whether it can be given back, naming the Tendy that holds it: yourself, or a Tendy in your garden when you are its Gardener. It is not asked again for a while, longer each time it is asked. Say it only when the work still needs that database; when the work is done, give it back instead.",
      input: { tendy: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => using(tend, input.tendy),
    },
    releaseFor: {
      says: "Gives back the database of the Tendy it names, as that Tendy's own release would, and tells it nothing: the person's Release press on a database's row, and the Gardener's answer when it is asked whether a Tendy in its garden still needs its database. Refused to anyone else.",
      input: { tendy: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: (tend, input) => releaseFor(tend, input.tendy),
    },
  },
  listens: [
    { id: "build", every: BUILD_LOOK_MS, when: toBuild, then: work },
    { id: "take-back", every: IDLE_LOOK_MS, when: toWatch, then: watch },
    { id: "ask-for-room", every: IDLE_LOOK_MS, when: toFree, then: askForRoom },
    { id: "offer-room", every: IDLE_LOOK_MS, when: toOffer, then: offerRoom },
    { id: "sweep", every: SWEEP_LOOK_MS, when: toSweep, then: sweep },
  ],
  words: {},
  publishes: {
    leases: { shape: "list", every: MINUTE, params: [], read: published },
  },
  base: false,
  supervises: null,
  skills: [
    {
      name: "databases",
      description:
        "Read this before a test, a seed or a run that needs a database.",
      body: "When a test, a seed or a run needs a database, read what `databases.lease` says first, and do as it says.",
    },
  ],
  components: {},
  results: [],
  ended,
});
