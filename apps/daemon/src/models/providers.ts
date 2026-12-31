import {
  type ModelFamily,
  signInName,
  providerOf,
  runsOnKey,
  providerRoutes,
  providerSelection,
  providerDefaults,
  answersTo,
  modelIdentity,
  providerId,
  namesProgramDefault,
  reportedIdentity,
  type ModelId,
  type At,
  type ModelProvider,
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
  freeAt,
  isFree,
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
  readonly billing: ModelProvider["billing"];
  readonly lockable: boolean;
  readonly catalog: readonly ModelOffer[] | null;
  readonly serves: (provider: string | null) => boolean;
};

export type Providing =
  | { readonly kind: "one"; readonly billing: "subscription" | "managed" }
  | {
      readonly kind: "many";
      readonly how: (provider: string) => SignedInHow;
    };

const everything = (): boolean => true;

const BILLED: Readonly<Record<SignedInHow, ModelProvider["billing"]>> = {
  signIn: "subscription",
  key: "key",
  unknown: "managed",
};

export const signInOf = (
  program: ProgramName,
  provider: string,
): Account | null => {
  const name = CredentialName.parse(signInName(provider));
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
  if (providing.kind === "one") {
    const standalone = saved.every((setup) => !!setup.api);
    return [own, ...saved].map((setup) => {
      const entry = base(setup);
      return {
        ...entry,
        serves: everything,
        lockable:
          !!setup.api ||
          providing.billing === "subscription" ||
          (standalone && !!entry.catalog?.length),
      };
    });
  }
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
      serves: (named) => named === null || !signedIn.has(named),
    },
    ...[...signedIn].map(([provider, account]): ProviderEntry => ({
      account,
      instance: null,
      catalog: listed,
      billing: BILLED[providing.how(provider)],
      lockable: true,
      serves: (named) => named === provider,
    })),
    ...saved.map((setup): ProviderEntry => ({
      ...base(setup),
      ...(setup.api ? {} : { catalog: listed }),
      serves: setup.api
        ? (named) => named !== null && named === setup.api?.provider
        : everything,
      lockable: true,
    })),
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
  readonly families?: readonly ModelFamily[];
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
    "model" in choice && choice.model !== null && isDefault(choice.model)
      ? { ...choice, model: null, effort: null }
      : choice;
  const {
    inherited,
    source,
    personal: chosen,
  } = providerDefaults(defaults.map(plain), role);
  const personal = chosen(input.personal && plain(input.personal));
  const pick = providerSelection(personal, inherited);

  const providers = entries.map((entry) => {
    const { account, instance, billing, lockable, catalog } = entry;
    const listed = catalog ?? [];
    const id = providerId(machine, entry);
    const blocked = (route: Route) =>
      !!fencedBy(fence, route) || !!ban({ ...route, provider: id }, listed);
    const why =
      restriction(account) ??
      (catalog === null ? "Model catalog unavailable" : null);
    const offers = why
      ? []
      : listed.filter(
          (m) =>
            entry.serves(providerOf(m.id)) &&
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
      entry.serves(preferred ? providerOf(preferred.id) : null) &&
      (!preferred || offers.includes(preferred)) &&
      !blocked({ ...account, model: null, effort: null });
    return {
      id,
      ...account,
      instance,
      billing,
      lockable,
      offers,
      why,
      defaultAllowed,
    };
  });
  const families = input.families ?? [];
  const routes: Route[] = providerRoutes(providers, pick, matches, families);
  return {
    pick,
    families,
    personal,
    inherited,
    providers,
    routes,
    source,
  };
}

export type ProviderPlan = ReturnType<typeof resolveProviders>;
export function providerRecovery(
  plan: ProviderPlan,
  on: Route,
  ledger: Ledger,
): { at: At | null } | null {
  const current = plan.routes.findIndex((route) => sameRoute(route, on));
  if (current === 0) return null;
  const higher = current < 0 ? plan.routes : plan.routes.slice(0, current);
  return { at: earliestReset(higher, ledger)?.at ?? null };
}

export const firstFree = (
  plan: ProviderPlan,
  ledger: Ledger,
): ReturnType<typeof freeAt> => earliestReset(plan.routes, ledger);

const earliestReset = (routes: readonly Route[], ledger: Ledger) =>
  routes
    .flatMap((route) => freeAt(ledger, route) ?? [])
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
    (r) =>
      event.kind !== "refused" ||
      (event.refusal.kind === "overloaded" ||
      event.refusal.kind === "server-error"
        ? !sameRoute(r, current)
        : !sameProvider(r, current)),
  );
  const best = candidates.find((r) => isFree(ledger, r));
  if (!best) {
    if (event.kind === "refused" && isFree(ledger, current))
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
