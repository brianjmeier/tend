import {
  heldBy,
  credentialOf,
  providerOf,
  runsOnKey,
  connectionOffer,
  providerSelection,
  providerDefaults,
  answersTo,
  modelIdentity,
  providerId,
  namesProgramDefault,
  reportedIdentity,
  type ModelId,
  type At,
  type ProviderConnection,
  type KeyInfo,
  type ModelDefault,
  type ModelMatch,
  type ModelOffer,
  type ProgramName,
  type ProviderChoice,
  type RoleId,
  type SignedInHow,
} from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  keepsConversation,
  sameProvider,
  sameRoute,
  type Route,
} from "../../../../packages/programs/src/index";
import {
  accountOf,
  freeAt,
  isFree,
  sameAccount,
  type Account,
  type CredentialSetup,
  type Ledger,
} from "./ledger";
import {
  fencedBy,
  type BanOn,
  type Decision,
  type Fence,
  type RoutingEvent,
} from "./routing";

export type ProviderEntry = {
  readonly account: Account;
  readonly instance: string | null;
  readonly billing: ProviderConnection["billing"];
  readonly lockable: boolean;
  readonly catalog: readonly ModelOffer[] | null;
  readonly serves: (offer: ModelOffer) => boolean;
  readonly servesUnnamedDefault: boolean;
};

export type Providing =
  | { readonly kind: "one"; readonly billing: "subscription" | "managed" }
  | {
      readonly kind: "many";
      readonly how: (provider: string) => SignedInHow;
    };

const EVERYTHING = {
  serves: () => true,
  servesUnnamedDefault: true,
};

const BILLED: Readonly<Record<SignedInHow, ProviderConnection["billing"]>> = {
  signIn: "subscription",
  key: "key",
  unknown: "managed",
};

export const signInOf = (
  program: ProgramName,
  provider: string,
): Account | null => {
  const written = credentialOf({ kind: "signIn", provider });
  if (written.kind !== "tag") return null;
  const name = CredentialName.parse(written.name);
  return name.kind === "id"
    ? { program, credential: { kind: "tag", name: name.id } }
    : null;
};

export const signInsListed = (
  offers: readonly ModelOffer[],
): readonly (readonly [provider: string, models: number])[] => {
  const counts = new Map<string, number>();
  for (const { id } of offers) {
    const provider = providerOf(id);
    if (provider !== null)
      counts.set(provider, (counts.get(provider) ?? 0) + 1);
  }
  return [...counts];
};

export const programConnections = (
  program: ProgramName,
  providing: Providing,
  accounts: readonly CredentialSetup[],
  catalog: (account: Account) => readonly ModelOffer[] | null,
): readonly ProviderEntry[] => {
  const own: CredentialSetup = {
    account: { program, credential: { kind: "own" } },
    resets: [],
  };
  const saved = accounts.filter((s) => s.account.program === program);
  const billingOf = ({ credential }: Account) =>
    runsOnKey(credential)
      ? "key"
      : providing.kind === "one"
        ? providing.billing
        : "managed";
  const base = ({
    account,
    instance,
  }: CredentialSetup): Pick<
    ProviderEntry,
    "account" | "instance" | "catalog" | "billing"
  > => ({
    account,
    instance: instance ?? null,
    catalog: catalog(account),
    billing: billingOf(account),
  });
  if (providing.kind === "one")
    return [own, ...saved].map((setup) => ({
      ...base(setup),
      ...EVERYTHING,
      lockable: !!setup.api || providing.billing === "subscription",
    }));
  const listed = catalog(own.account);
  const signedIn = new Map(
    signInsListed(listed ?? []).flatMap(([provider]) => {
      const account = signInOf(program, provider);
      return account === null ? [] : [[provider, account] as const];
    }),
  );
  return [
    {
      ...base(own),
      lockable: false,
      serves: ({ id }) => !signedIn.has(providerOf(id) ?? ""),
      servesUnnamedDefault: true,
    },
    ...[...signedIn].map(([provider, account]): ProviderEntry => ({
      account,
      instance: null,
      catalog: listed,
      billing: BILLED[providing.how(provider)],
      lockable: true,
      serves: ({ id }) => providerOf(id) === provider,
      servesUnnamedDefault: false,
    })),
    ...saved.map((setup) =>
      setup.api
        ? {
            ...base(setup),
            lockable: true,
            serves: ({ id }: ModelOffer) =>
              providerOf(id) === setup.api?.provider,
            servesUnnamedDefault: false,
          }
        : {
            ...base(setup),
            ...EVERYTHING,
            catalog: listed,
            lockable: false,
          },
    ),
  ];
};
export const namesADefault =
  (machine: string, entries: readonly ProviderEntry[]) =>
  (model: ModelId): boolean =>
    namesProgramDefault(
      entries.map(({ account, instance, catalog }) => ({
        program: account.program,
        provider: providerId(machine, { account, instance }),
        models: catalog ?? [],
      })),
      model,
    );

export type ProviderInputs = {
  readonly machine: string;
  readonly role: RoleId | null;
  readonly defaults: readonly ModelDefault[];
  readonly personal: ProviderChoice | null;
  readonly matches: readonly ModelMatch[];
  readonly entries: readonly ProviderEntry[];
  readonly restriction: (account: Account) => string | null;
  readonly ban: BanOn;
  readonly fence: Fence;
};

export const publicKeys = (
  setups: readonly CredentialSetup[],
): readonly KeyInfo[] =>
  setups.flatMap(({ account, api }) =>
    api && account.credential.kind !== "own"
      ? [
          {
            program: account.program,
            tag: account.credential.name,
            label: api.label,
            endpoint: api.endpoint,
          },
        ]
      : [],
  );

export function resolveProviders(input: ProviderInputs) {
  const { entries, role, defaults, matches, restriction, ban, fence, machine } =
    input;
  const isDefault = namesADefault(machine, entries);
  const plain = <C extends ProviderChoice>(choice: C): C =>
    choice.model !== null && isDefault(choice.model)
      ? { ...choice, model: null, effort: null }
      : choice;
  const {
    inherited,
    source,
    personal: chosen,
  } = providerDefaults(defaults.map(plain), role);
  const personal = chosen(input.personal && plain(input.personal));
  const pick = providerSelection(personal, inherited);

  const providers = entries
    .map((entry) => {
      const { account, instance, billing, lockable, catalog } = entry;
      const listed = catalog ?? [];
      const blocked = (route: Route) =>
        !!fencedBy(fence, route) || !!ban(route, listed);
      const why =
        restriction(account) ??
        (catalog === null ? "Model catalog unavailable" : null);
      const id = providerId(machine, { account, instance });
      const offers = why
        ? []
        : listed.filter((m) =>
            [
              m.id,
              reportedIdentity(m),
              modelIdentity(account.program, m, matches, id),
              ...answersTo(account.program, m, matches, id),
            ].every((model) => !blocked({ ...account, model, effort: null })),
          );
      const preferred = listed.find((m) => m.preferred);
      const defaultAllowed =
        !why &&
        (preferred ? entry.serves(preferred) : entry.servesUnnamedDefault) &&
        (!preferred || offers.includes(preferred)) &&
        !blocked({ ...account, model: null, effort: null });
      return {
        account,
        instance,
        billing,
        lockable,
        offers: offers.filter(entry.serves),
        why,
        defaultAllowed,
      };
    })
    .sort((a, b) => rankOf(a) - rankOf(b));
  const routes = providers.flatMap((connection): Route[] => {
    const offered = connectionOffer(connection, machine, pick, matches);
    return offered
      ? [
          {
            ...connection.account,
            ...offered,
            ...(connection.instance ? { instance: connection.instance } : {}),
          },
        ]
      : [];
  });
  return {
    connections: providers.map(
      ({ account, instance, billing, lockable, offers, defaultAllowed }) => ({
        instance,
        account,
        billing,
        lockable,
        offers,
        defaultAllowed,
      }),
    ),
    pick,
    personal,
    inherited,
    providers,
    routes,
    source,
  };
}

export type ProviderPlan = ReturnType<typeof resolveProviders>;
const RANK = { subscription: 0, managed: 2, key: 3 };
const rankOf = ({
  account,
  billing,
}: Pick<ProviderEntry, "account" | "billing">): number =>
  RANK[billing] +
  (billing === "subscription" && heldBy(account.credential).kind === "signIn"
    ? 1
    : 0);

export function providerRecovery(
  plan: ProviderPlan,
  on: Route,
  ledger: Ledger,
): { at: At | null } | null {
  const current = plan.providers.findIndex(
    (c) => sameAccount(c.account, on) && c.instance === (on.instance ?? null),
  );
  if (current === 0) return null;
  const higher =
    current < 0 ? plan.providers : plan.providers.slice(0, current);
  if (plan.pick.lock) return { at: null };
  let at: At | null = null;
  for (const candidate of plan.routes) {
    if (!higher.some((c) => sameAccount(c.account, candidate))) continue;
    const free = freeAt(ledger, accountOf(candidate));
    if (free && (!at || Date.parse(free.at) < Date.parse(at))) at = free.at;
  }
  return { at };
}

export const firstFree = (
  plan: ProviderPlan,
  ledger: Ledger,
): ReturnType<typeof freeAt> =>
  plan.routes
    .flatMap((route) => freeAt(ledger, accountOf(route)) ?? [])
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0] ?? null;

export function providerDecision(
  plan: ProviderPlan,
  current: Route,
  event: RoutingEvent,
  ledger: Ledger,
): Decision {
  if (event.kind === "warned") return { kind: "stay" };
  if (event.kind === "refused" && event.refusal.kind === "content-refused")
    return { kind: "stay" };
  const candidates = plan.routes.filter(
    (r) => event.kind !== "refused" || !sameProvider(r, current),
  );
  const best = candidates.find((r) => isFree(ledger, accountOf(r)));
  if (!best) {
    if (event.kind === "refused" && isFree(ledger, accountOf(current)))
      return { kind: "stay" };
    return { kind: "hold", until: firstFree(plan, ledger) };
  }
  if (sameRoute(current, best)) return { kind: "stay" };
  return {
    kind: "move",
    freshSession: !keepsConversation(current, best),
    to: best,

    why:
      event.kind === "refused"
        ? { kind: "left", refusal: event.refusal }
        : { kind: event.kind === "pinned" ? "pinned" : "freed" },
  };
}
