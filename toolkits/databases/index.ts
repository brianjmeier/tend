import { NEEDS, NO_RECIPE, recipeRefuses } from "leasehold/checkout";
import { resourcePools, shellLine, text, type Refuses } from "tend";
import { envNamesOf, recipeDecoder, seedLineOf } from "./checkout";
const CLI = "databases.cli";
const LEASED = [
  "DATABASE_URL",
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
];
const POSTGRES = /^PG[A-Z]+$/;
const CHECKOUT = "databases.checkout";
const cliRefuses: Refuses = (value) =>
  typeof value === "string" && value.trim() !== ""
    ? null
    : "the Supabase program is a name found on the PATH, such as supabase, or a path to it; it cannot be empty";

const pool = resourcePools.clientPool({
  id: "databases",
  name: "Databases",
  singular: "database",
  variants: NEEDS,
  limit: 8,
  slots: 100,
  buildsWithin: 30 * 60_000,
  idleMs: 7200000,
  requiresWorkspace: true,
  needs:
    "Carried by a role that works in a worktree of a repository holding a supabase/config.toml; builds nothing until Automations is on in the garden.",
  settings: [
    {
      shownOn: "page",
      job: "machines",
      id: CLI,
      label: "The Supabase program that builds each database",
      default: "supabase",
      control: { kind: "text", trims: true },
      refuses: cliRefuses,
      critical: {
        why: "it names the program run to build each database",
        runs: "reviewed",
      },
    },
    {
      shownOn: "agent",
      job: "machines",
      id: CHECKOUT,
      label:
        "How a checkout is pointed at its database and seeded: the env files and their lines, and the seed command with what it needs",
      default: NO_RECIPE,
      control: { kind: "json" },
      refuses: recipeRefuses,
      critical: {
        why: "it names the command run to seed each database",
        runs: "reviewed",
      },
    },
  ],
  says: "Asks Tend for a database of your own, built from the supabase/config.toml of your worktree on the machine you run on: db is the database alone, auth adds the API and sign-in, full adds realtime. It answers at once with the lease as it stands, builds the database in the background and mails you when it is ready. Where your worktree holds a supabase/config.toml, this is the only way you get a database: never start, stop or reconfigure a database stack any other way, and never connect to one you did not lease, the repository's shared one included, since other Tendies and the person work on them. You hold one database: run suites against it with databases.run, which runs them one at a time, and for a clean one between them give it back with databases.release and ask again, which builds it fresh and seeds it again. If it fails because the machine lacks something, ask the person with messages.ask, and never install or start that thing yourself. Once you have rested for long it stops by itself with its data kept, and asking again gives you back the one you hold as it was, so there is nothing to free before you wait: databases.release removes its data. When your migrations, seeds or functions changed since, the answer says so: apply them to it, or give it back and ask again. While you hold one, asking for other needs is refused, since it would delete that one's data. Where your worktree holds no supabase/config.toml, Tend builds no database and you never add one: follow the repository's own test instructions, and ask the person with messages.ask before you start, stop or change anything another Tendy on this machine would share, such as a fixed port or a named stack.",
  input: { needs: { type: "string", enum: NEEDS } },

  variant: (input) => input.needs,
  madeFrom: "checkout",
  commands: [
    {
      setting: CLI,
      launched: "executable",
      line: (value) => shellLine([String(value)]),
      adds: "the words that build, start, read or stop a database, such as start",
      cwd: "/",
      atEachUse: true,
    },
    {
      setting: CHECKOUT,
      launched: "checkout",
      line: seedLineOf,
      cwd: "workspace",
    },
  ],
  settingsFor: (tend) => ({
    executable: resourcePools.settingOf(tend, CLI, text),
    checkout: resourcePools.settingOf(tend, CHECKOUT, recipeDecoder),
  }),
  run: {
    unsets: (tend, name) =>
      LEASED.includes(name) ||
      POSTGRES.test(name) ||
      envNamesOf(
        resourcePools.settingOf(tend, CHECKOUT, recipeDecoder),
      ).includes(name),
    says: "Runs a command in your worktree, where the lease's env files point it at the database you hold, once any other run on that database has finished, and answers with its exit and the end of its output. Say in passed what happens to the database when the command passes: released gives it back in this call, so a quick check needs no databases.release after it, and kept keeps it for the next run. A failed command always keeps the database, so you can look into it. A command still running after a minute is stopped: run a longer suite in your own shell.",
  },
  ready: (one) => {
    const values = one.outputs!;
    const connect = {
      needs: one.variant,
      dbUrl: values.DATABASE_URL!,
      ...(one.variant === "db"
        ? {}
        : {
            apiUrl: values.SUPABASE_URL!,
            anonKey: values.SUPABASE_ANON_KEY!,
            serviceRoleKey: values.SUPABASE_SERVICE_ROLE_KEY!,
          }),
    };
    return {
      kind: "ready",
      needs: one.variant,
      connect,
      checkout: one.checkout ?? {
        envFile: null,
        otherEnvFiles: [],
        seeded: null,
      },
    };
  },
  skills: [
    {
      name: "databases",
      description:
        "Read this before a test, a seed or a run that needs a database.",
      body: "When a test, a seed or a run needs a database, read what `databases.lease` says first, and do as it says.",
    },
  ],
});
export const guests = pool.guests;
export default pool.toolkit;
