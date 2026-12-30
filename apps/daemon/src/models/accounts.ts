import {
  isRecord,
  RESET_WINDOW,
  type AccountRow,
  retryableQuota,
  type QuotaSnapshot,
  type RetryOffer,
  type Answer,
  type DailyReset,
  type HomeState,
  type ProgramAccounts,
  type ProgramName,
  type SignInAccount,
  type SignInStanding,
  type SignInStarted,
  type SignsIn,
  type PickedCredential,
  type ProgramProvider,
  type ProgramProviders,
  heldBy,
} from "../../../../packages/protocol/src/index";
import {
  shownNamesOf,
  type Adapters,
} from "../../../../packages/programs/src/adapters";
import type { ProgramEntry } from "../../../../packages/programs/src/entries";
import { onDaemon } from "../../../../packages/programs/src/environment";
import {
  accountHome,
  prepareHome,
} from "../../../../packages/programs/src/home";
import {
  CredentialName,
  keyNameOf,
  type Credential,
  type HomeKind,
  type Takes,
} from "../../../../packages/programs/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import type { World } from "../../../../packages/world/src/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import type { Report } from "../scope/task";
import { parseReset, sameAccount, SIGNED_OUT, type Account } from "./ledger";
import type { Added, Models } from "./index";
import { signIns, type Signing } from "./sign-in";
import { publicKeys, signInOf } from "./providers";

export type AccountsOptions = {
  readonly world: Pick<World, "files" | "env" | "clock" | "processes">;
  readonly homes: string;
  readonly programs: () => readonly ProgramEntry[];
  readonly adapters: Adapters;
  readonly models: Pick<
    Models,
    | "accounts"
    | "addAccount"
    | "retryQuota"
    | "removeAccount"
    | "schedule"
    | "spent"
    | "signedIn"
    | "mark"
  >;
  readonly signIns: (
    program: ProgramName,
  ) => readonly Omit<ProgramProvider, "spent">[];
  readonly scope: DaemonScope;
  readonly report: Report;
  readonly key: () => string;
};

export type Accounts = {
  list(): Promise<readonly ProgramAccounts[]>;
  providers(program: ProgramName): ProgramProviders;
  retryable(): readonly RetryOffer[];
  add(program: ProgramName, name: string): Promise<Answer>;
  remove(program: ProgramName, name: string): Promise<Answer>;
  retry(
    program: ProgramName,
    account: PickedCredential,
    spent: QuotaSnapshot,
  ): Promise<Answer>;
  schedule(
    program: ProgramName,
    name: string,
    reset: DailyReset | null,
  ): Promise<Answer>;
  signIn(
    program: ProgramName,
    account: SignInAccount,
  ): Promise<Signing<SignInStarted>>;
  finishSignIn(key: string, code: string): Promise<Signing<SignInStanding>>;
  signInStatus(key: string): Signing<SignInStanding>;
  cancelSignIn(key: string): Promise<Signing<SignInStanding>>;
  noSignIn(account: Account): Promise<string | null>;
};

const ACCOUNT_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/;

const OWN = "own";

const nameRefusal = (name: string): string | null => {
  if (name === OWN)
    return `"${OWN}" is the machine's own sign-in; it is always there and cannot be added.`;
  return ACCOUNT_NAME.test(name)
    ? null
    : `The account name ${JSON.stringify(name)} must be letters, digits, hyphens or underscores.`;
};

export const accounts = (options: AccountsOptions): Accounts => {
  const { world, homes, programs, adapters, models } = options;
  const signing = signIns({
    processes: world.processes,
    clock: world.clock,
    scope: options.scope,
    report: options.report,
    key: options.key,
    home: world.env.var("HOME"),
  });

  const entryOf = (program: ProgramName): ProgramEntry | null =>
    programs().find((entry) => entry.name === program) ?? null;
  const takesOf = (entry: ProgramEntry): Takes =>
    adapters[entry.kind].auth.takes;

  const exists = async (path: string): Promise<boolean> =>
    (await world.files.kind(path)).kind !== "missing";

  const heldElsewhere = async (
    home: string,
    kind: HomeKind,
  ): Promise<boolean> => {
    const elsewhere = kind.signedIn.elsewhere;
    if (elsewhere === null || !(await exists(`${home}/${elsewhere.file}`)))
      return false;
    const parsed: unknown = JSON.parse(
      new TextDecoder().decode(
        await world.files.read(`${home}/${elsewhere.file}`),
      ),
    );
    return isRecord(parsed) && isRecord(parsed[elsewhere.key]);
  };

  const stateOf = async (home: string, kind: HomeKind): Promise<HomeState> => {
    try {
      if (await exists(`${home}/${kind.signedIn.file}`)) return "signedIn";
      return (await heldElsewhere(home, kind)) ? "unknown" : "signedOut";
    } catch {
      return "unknown";
    }
  };

  const resetOf = (account: Account): DailyReset | null => {
    const rule =
      models
        .accounts()
        .find((setup) => sameAccount(setup.account, account))
        ?.resets.find((one) => one.window === RESET_WINDOW) ?? null;
    return rule === null ? null : { at: rule.at, zone: rule.zone };
  };

  const rowOf = async (account: Account, takes: Takes): Promise<AccountRow> => {
    const snapshot = models.spent(account);
    const spent =
      snapshot === null
        ? null
        : {
            window: snapshot.window,
            until: snapshot.until,
            reason: snapshot.reason,
          };
    const credential = account.credential;
    const key = keyNameOf(credential);
    if (key !== null)
      return { kind: "tag", name: key, reset: resetOf(account), spent };
    if (credential.kind !== "home") return { kind: "own", spent };
    const home = accountHome(homes, account.program, credential.name);
    if (takes.kind !== "home")
      return {
        kind: "home",
        name: credential.name,
        home,
        state: "unknown",
        spent,
      };
    const state = await stateOf(home, takes.home);
    return { kind: "home", name: credential.name, home, state, spent };
  };

  const accountsOf = (entry: ProgramEntry): readonly Account[] => {
    const added = models
      .accounts()
      .filter((setup) => setup.account.program === entry.name)
      .map((setup) => setup.account);
    return [{ program: entry.name, credential: { kind: "own" } }, ...added];
  };
  const providers: Accounts["providers"] = (program) => {
    const entry = entryOf(program);
    const keys = entry === null ? null : adapters[entry.kind].auth.keys;
    return {
      keys: keys?.taken ?? null,
      named: models.accounts().flatMap(({ account, api }) => {
        const tag = keyNameOf(account.credential);
        return account.program === program && tag !== null
          ? [
              {
                tag,
                provider: api?.provider ?? null,
                spent: models.spent(account),
              },
            ]
          : [];
      }),
      providers: options.signIns(program).flatMap((one) => {
        const account = signInOf(program, one.id);
        return account === null
          ? []
          : [{ ...one, spent: models.spent(account) }];
      }),
    };
  };
  const startsSignIn = (program: ProgramName): boolean => {
    const entry = entryOf(program);
    const takes = entry === null ? null : takesOf(entry);
    return takes?.kind === "home" && takes.home.signIn !== null;
  };
  const signsBackIn = ({ program, credential }: Account): boolean => {
    const { kind } = heldBy(credential);
    return (kind === "program" || kind === "folder") && startsSignIn(program);
  };
  const retryable = (): readonly RetryOffer[] =>
    programs()
      .flatMap(accountsOf)
      .flatMap(({ program, credential }) => {
        const spent = models.spent({ program, credential });
        return (credential.kind === "own" || credential.kind === "home") &&
          spent !== null &&
          (retryableQuota(spent) || !signsBackIn({ program, credential }))
          ? [{ program, account: credential, spent }]
          : [];
      });
  const listOne = async (entry: ProgramEntry): Promise<ProgramAccounts> => {
    const takes = takesOf(entry);
    const rows = await Promise.all(
      accountsOf(entry).map((account) => rowOf(account, takes)),
    );
    const signsIn: SignsIn = startsSignIn(entry.name) ? "here" : "none";
    const keys = publicKeys(models.accounts()).filter(
      (k) => k.program === entry.name,
    );
    return {
      program: entry.name,
      ...(keys.length ? { keys } : {}),
      shown: shownNamesOf(adapters, programs())(entry.name),
      adapter: entry.kind,
      takes: takes.kind,
      signsIn,
      underWay: signing.underWay({ kind: "program", program: entry.name }),
      accounts: rows,
    };
  };

  const named = (
    program: ProgramName,
    name: string,
  ):
    | { readonly kind: "found"; readonly account: Account }
    | { readonly kind: "refused"; readonly why: string } => {
    const found =
      models
        .accounts()
        .find(
          (setup) =>
            setup.account.program === program &&
            setup.account.credential.kind !== "own" &&
            setup.account.credential.name === name,
        ) ?? null;
    return found === null
      ? {
          kind: "refused",
          why: `${program} has no account named ${name} that Tend added.`,
        }
      : { kind: "found", account: found.account };
  };

  const add = async (program: ProgramName, name: string): Promise<Answer> => {
    const entry = entryOf(program);
    if (entry === null)
      return refused(
        "invalid",
        `This machine lists no program named ${program}.`,
      );
    const takes = takesOf(entry);
    if (takes.kind === "none")
      return refused(
        "invalid",
        adapters[entry.kind].auth.keys === null
          ? `${program} takes no accounts: it runs on its own sign-in.`
          : `${program} takes no accounts. Add an API key instead.`,
      );
    const wrong = nameRefusal(name);
    if (wrong !== null) return refused("invalid", wrong);
    const credential: Added = {
      kind: "home",
      name: CredentialName.spelled(name),
    };
    const answer = await models.addAccount(program, credential);
    if (answer.kind !== "done") return answer;
    const prepared = await prepareHome(
      takes.home,
      program,
      credential,
      homes,
      world,
    );
    if (prepared.kind === "home" || prepared.kind === "none") return answer;
    await models.removeAccount({ program, credential });
    return refused(
      "invalid",
      `The account ${name} was not added: ${prepared.why}.`,
    );
  };

  const remove = async (
    program: ProgramName,
    name: string,
  ): Promise<Answer> => {
    const found = named(program, name);
    if (found.kind === "refused") return refused("invalid", found.why);
    const answer = await models.removeAccount(found.account);
    const credential: Credential = found.account.credential;
    if (answer.kind === "done" && credential.kind === "home")
      await world.files.remove(accountHome(homes, program, credential.name));
    return answer;
  };

  const retry: Accounts["retry"] = async (program, target, spent) => {
    if (entryOf(program) === null)
      return refused(
        "invalid",
        `This machine lists no program named ${program}.`,
      );
    const held = heldBy(target);
    const itsOwn =
      held.kind === "signIn"
        ? signInOf(program, held.provider)
        : target.kind === "own"
          ? { program, credential: target }
          : null;
    const found = itsOwn
      ? ({ kind: "found", account: itsOwn } as const)
      : named(program, target.kind === "own" ? "" : target.name);
    if (found.kind === "refused") return refused("invalid", found.why);
    if (spent.window === SIGNED_OUT && !signsBackIn(found.account)) {
      await models.signedIn(found.account);
      return done("retrying", spent.window);
    }
    if (
      found.account.credential.kind !== target.kind ||
      !(await models.retryQuota(found.account, spent))
    )
      return refused(
        "invalid",
        "This account no longer has that quota to retry.",
      );
    return done("retrying", spent.window);
  };

  const schedule = async (
    program: ProgramName,
    name: string,
    reset: DailyReset | null,
  ): Promise<Answer> => {
    const found = named(program, name);
    if (found.kind === "refused") return refused("invalid", found.why);
    if (reset === null) return models.schedule(found.account, []);
    const parsed = parseReset(RESET_WINDOW, reset.at, reset.zone);
    if (parsed.kind === "refused") return refused("invalid", parsed.why);
    return models.schedule(found.account, [parsed.reset]);
  };

  const homeVars = (
    program: ProgramName,
    account: SignInAccount,
    kind: HomeKind,
  ):
    | {
        readonly kind: "vars";
        readonly vars: readonly (readonly [string, string])[];
      }
    | { readonly kind: "refused"; readonly why: string } => {
    if (account.kind === "own") return { kind: "vars", vars: [] };
    const found = named(program, account.name);
    if (found.kind === "refused") return found;
    return {
      kind: "vars",
      vars: [
        [
          kind.variable,
          accountHome(homes, program, CredentialName.spelled(account.name)),
        ],
      ],
    };
  };

  const signIn = async (
    program: ProgramName,
    account: SignInAccount,
  ): Promise<Signing<SignInStarted>> => {
    const entry = entryOf(program);
    if (entry === null)
      return {
        kind: "refused",
        why: `This machine lists no program named ${program}.`,
      };
    const takes = takesOf(entry);
    const shown = shownNamesOf(adapters, programs())(program);
    if (takes.kind !== "home" || takes.home.signIn === null)
      return {
        kind: "refused",
        why: `${shown} has no sign-in that Tend can start from here.`,
      };
    const home = homeVars(program, account, takes.home);
    if (home.kind === "refused") return home;
    if (!(await world.files.isProgram(entry.executable).catch(() => false)))
      return {
        kind: "refused",
        why: `${shown} is not installed where this machine's list of programs says.`,
      };
    const credential: Credential =
      account.kind === "own"
        ? { kind: "own" }
        : { kind: "home", name: CredentialName.spelled(account.name) };
    const slot =
      account.kind === "own"
        ? `${program}/own`
        : `${program}/home/${account.name}`;
    return signing.begin({
      program,
      shown,
      account,
      executable: entry.executable,
      signIn: takes.home.signIn,
      env: onDaemon(world.env.vars(), home.vars),
      slot,
      pages: { kind: "any" },
      signedIn: () => models.signedIn({ program, credential }),
    });
  };

  const noSignIn = async (account: Account): Promise<string | null> => {
    const entry = entryOf(account.program);
    const credential = account.credential;
    if (entry === null || credential.kind !== "home") return null;
    const takes = takesOf(entry);
    if (
      takes.kind !== "home" ||
      (await stateOf(
        accountHome(homes, account.program, credential.name),
        takes.home,
      )) !== "signedOut"
    )
      return null;
    await models.mark(account, { kind: "signed-out" });
    return `the account ${credential.name} holds no sign-in, so sign in to it again`;
  };

  return {
    list: () => Promise.all(programs().map(listOne)),
    providers,
    retryable,
    add,
    remove,
    retry,
    schedule,
    signIn,
    finishSignIn: signing.complete,
    signInStatus: signing.status,
    cancelSignIn: signing.cancel,
    noSignIn,
  };
};
