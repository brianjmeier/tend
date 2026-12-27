import {
  offersChoice,
  type MapCard,
  type ModelAccount,
  type ModelPreference,
  type PickEntry,
} from "../../../../packages/protocol/src/index";

export const accountKey = ({ program, credential }: MapCard): string =>
  program +
  "/" +
  (credential.kind === "own" ? "own" : credential.kind + ":" + credential.name);

type Detail = "all" | "summary";

export function accountSummary<T>(accounts: readonly T[], show: Detail) {
  const first = show === "all" ? accounts : accounts.slice(0, 3);
  const rest = accounts.length - first.length;
  return { first, more: rest ? ` and ${rest} more` : "" };
}

export function accountPreview(
  entries: readonly PickEntry[],
  available: readonly ModelAccount[],
  accounts: readonly MapCard[],
) {
  const program = (a: MapCard) => entries.find((e) => e.name === a.program);
  const title = (a: MapCard) => program(a)?.shown ?? a.program;
  const accountText = (a: MapCard) =>
    a.credential.kind === "own"
      ? title(a)
      : title(a) + " · " + a.credential.name;
  // Settings can list a program on several machines. Keep the first match.
  const byAccount = new Map<string, ModelAccount>();
  for (const one of accounts.length ? available : []) {
    const key = accountKey(one.account);
    if (!byAccount.has(key)) byAccount.set(key, one);
  }
  const live = (a: MapCard) => byAccount.get(accountKey(a));

  // Accounts on a program often have identical offers. Match each distinct
  // set once per model, then read the result in the user's account order.
  const groups = new Map<string, number>();
  const checks: ((model: ModelPreference) => boolean)[] = [];
  const paths = accounts.map((a) => {
    const status = live(a);
    const key = JSON.stringify([a.program, status?.reason, status?.models]);
    let group = groups.get(key);
    if (group === undefined) {
      group = checks.length;
      groups.set(key, group);
      const entry = program(a);
      checks.push((model) => offersChoice(entry, status, model));
    }
    return { group, label: accountText(a) };
  });
  const through = (model: ModelPreference, show: Detail = "all") => {
    const eligible = checks.map((check) => check(model));
    const matches = paths.filter((p) => eligible[p.group]);
    const { first, more } = accountSummary(matches, show);
    return first.map((p) => p.label).join(" → ") + more;
  };
  return { program, title, accountText, live, through };
}
