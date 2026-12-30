import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  retryableQuota,
  type AccountSpent,
  type KeysTaken,
  type ProgramName,
  type ProgramAccounts,
  type ProgramProvider,
  type ProgramProviders,
  type RetryOffer,
} from "../../../../../../packages/protocol/src/index";
import { useTimers } from "../../../kit/timers";
import { outcomeOf } from "../../../outcome";
import type { AccountCalls } from "./accounts";

type Listed = ProgramAccounts & {
  readonly retries: readonly RetryOffer[];
  readonly providers: readonly ProgramProvider[];
  readonly takesKeys: KeysTaken | null;
  readonly named: ProgramProviders["named"];
};

const NO_PROVIDERS: ProgramProviders = {
  keys: null,
  providers: [],
  named: [],
};

export type Listing =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly programs: readonly Listed[] }
  | { readonly kind: "refused"; readonly why: string };

const RECHECK_MS = 60_000;

const still =
  (now: number) =>
  <R extends { readonly spent: AccountSpent | null }>(row: R): R =>
    row.spent?.until && Date.parse(row.spent.until) <= now
      ? { ...row, spent: null }
      : row;

const current = (programs: readonly Listed[], now: number): Listing => ({
  kind: "read",
  programs: programs.map((program) => ({
    ...program,
    accounts: program.accounts.map(still(now)),
    providers: program.providers.map(still(now)),
    named: program.named.map(still(now)),
  })),
});

export const useAccounts = (
  calls: AccountCalls,
): { readonly listing: Listing; readonly read: () => Promise<void> } => {
  const timers = useTimers();
  const latest = useRef(0);
  const known = useMemo(
    () => (void calls, new Map<ProgramName, ProgramProviders>()),
    [calls],
  );
  const [listing, setListing] = useState<Listing>({ kind: "reading" });
  const read = useCallback(async (): Promise<void> => {
    const request = ++latest.current;
    const outcome = outcomeOf(await calls.list());
    if (request !== latest.current) return;
    if (outcome.kind !== "answer") {
      setListing({ kind: "refused", why: outcome.why });
      return;
    }
    const programs = outcome.answer;
    const canRetry = programs.some((p) =>
      p.accounts.some(
        (row) =>
          row.kind !== "tag" &&
          row.spent !== null &&
          (retryableQuota(row.spent) || p.signsIn === "none"),
      ),
    );
    const offers = canRetry ? outcomeOf(await calls.retryable()) : null;
    if (request !== latest.current) return;
    if (
      offers !== null &&
      offers.kind !== "answer" &&
      !(offers.kind === "refused" && offers.cause === "unknown")
    ) {
      setListing({ kind: "refused", why: offers.why });
      return;
    }
    const found = await Promise.all(
      programs.map(async ({ program }) => {
        const outcome = outcomeOf(await calls.providers(program));
        if (outcome.kind === "answer") known.set(program, outcome.answer);
        return known.get(program) ?? NO_PROVIDERS;
      }),
    );
    if (request !== latest.current) return;
    const retries = offers?.kind === "answer" ? offers.answer : [];
    setListing(
      current(
        programs.map((program, index) => ({
          ...program,
          providers: found[index]?.providers ?? [],
          takesKeys: found[index]?.keys ?? null,
          named: found[index]?.named ?? [],
          retries: retries.filter((one) => one.program === program.program),
        })),
        timers.now(),
      ),
    );
  }, [calls, known, timers]);
  useEffect(() => void read(), [read]);
  useEffect(() => {
    if (listing.kind !== "read") return;
    const now = timers.now();
    const next = Math.min(
      ...listing.programs.flatMap((program) =>
        [...program.accounts, ...program.providers].flatMap(({ spent }) =>
          spent?.until ? [Date.parse(spent.until) - now] : [],
        ),
      ),
    );
    const timer = timers.setTimeout(
      () => {
        if (next <= RECHECK_MS)
          setListing(current(listing.programs, timers.now()));
        void read();
      },
      Math.min(RECHECK_MS, next),
    );
    return () => timers.clearTimeout(timer);
  }, [listing, read, timers]);
  return { listing, read };
};
